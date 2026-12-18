import * as THREE from 'three';
import { G } from '../state';
import { Humanoid, Act, Look, WeaponKind } from './humanoid';
import { phaseP } from './player';
import { floorAt, moveXZ, idxOf, cellX, cellZ, lineClear, astar, CELL, unstick } from '../nav';
import { Structure } from '../fortress/structures';
import { dampAngle, rand, yawTo, clamp } from '../core/util';
import type { Unit } from './projectiles';
import { M, CLAN_COLORS, ClanKey } from '../world/materials';

export type EKind = 'raider' | 'shield' | 'brute' | 'archer' | 'climber';
export interface EDef {
  name: string; hp: number; speed: number; dmg: number; range: number; windup: number; recover: number; cd: number;
  structDmg: number; aggro: number; look: Look; weapon: WeaponKind; anims: Act[]; gold: [number, number]; knockRes: number;
}
const RED = 0xff3b1f;
export const ETYPES: Record<EKind, EDef> = {
  raider: { name: 'Ashigaru', hp: 60, speed: 3.7, dmg: 12, range: 2.1, windup: 0.6, recover: 0.4, cd: 1.3, structDmg: 9, aggro: 13, weapon: 'cleaver', anims: ['slashR', 'slashL'], gold: [2, 5], knockRes: 1,
    look: { armor: 0x2f2a28, cloth: 0x3a1512, helm: 'jingasa', samurai: true } },
  shield: { name: 'Yari Guard', hp: 115, speed: 3.0, dmg: 12, range: 3.2, windup: 0.7, recover: 0.4, cd: 1.6, structDmg: 8, aggro: 12, weapon: 'spear', anims: ['thrust'], gold: [4, 7], knockRes: 0.5,
    look: { armor: 0x3b3633, cloth: 0x2a1614, helm: 'kabuto', samurai: true, shield: true, bulk: 1.1, crest: 0x9a9a9a } },
  brute: { name: 'Oni Samurai', hp: 240, speed: 2.6, dmg: 28, range: 2.7, windup: 1.05, recover: 0.6, cd: 2.0, structDmg: 70, aggro: 5, weapon: 'maul', anims: ['overhead'], gold: [10, 18], knockRes: 0.2,
    look: { armor: 0x262321, cloth: 0x4a1a14, helm: 'oni', samurai: true, eyes: RED, scale: 1.38, bulk: 1.3 } },
  archer: { name: 'Yumi Archer', hp: 45, speed: 3.5, dmg: 10, range: 24, windup: 1.0, recover: 0.5, cd: 2.2, structDmg: 4, aggro: 26, weapon: 'bow', anims: ['bow'], gold: [3, 6], knockRes: 1,
    look: { armor: 0x2c2724, cloth: 0x33140f, helm: 'jingasa' } },
  climber: { name: 'Shinobi', hp: 52, speed: 4.5, dmg: 11, range: 2.0, windup: 0.45, recover: 0.35, cd: 1.0, structDmg: 5, aggro: 12, weapon: 'dagger', anims: ['slashR', 'slashL'], gold: [3, 6], knockRes: 1.2,
    look: { armor: 0x141418, cloth: 0x16161c, helm: 'shinobi', bulk: 0.85 } },
};

export type EState = 'march' | 'engage' | 'breach' | 'climb' | 'retreat' | 'guard' | 'patrol' | 'dead';

let nextId = 1;
const tmp = new THREE.Vector3();

export class Enemy implements Unit {
  id = nextId++;
  def: EDef;
  h: Humanoid;
  pos = new THREE.Vector3();
  prev = new THREE.Vector3();
  vel = new THREE.Vector3();
  vy = 0;
  yaw = 0;
  hp: number;
  team = 'enemy' as const;
  radius: number;
  height: number;
  state: EState;
  baseState: EState;
  target: Unit | null = null;
  tStruct: Structure | null = null;
  attackT = -1;
  struck = false;
  cd = 0;
  stagger = 0;
  kv = new THREE.Vector3();
  path: number[] | null = null;
  pathI = 0;
  pathT = 0;
  pathGoal = new THREE.Vector3();
  homeX = 0; homeZ = 0;
  spawnX = 0; spawnZ = 0;
  waypoints: [number, number][] = [];
  wp = 0;
  stuckT = 0;
  stuckRef = new THREE.Vector3();
  sideStep = 0;
  sideDir = 1;
  climbS: Structure | null = null;
  climbT = 0;
  retreatT = 0;
  retreated = false;
  deadT = 0;
  siegeId = -1;
  stationed: Structure | null = null;
  senseT = Math.random() * 0.3;
  anim: Act = 'idle';
  animIdx = 0;
  removed = false;
  tag = '';
  /** Walk speed multiplier when guarding or patrolling. */
  pace = 0.6;
  /** Patrol route is walked once, then the last point is held. */
  patrolOnce = false;

  constructor(public kind: EKind, x: number, z: number, state: EState = 'march', public clan: Exclude<ClanKey, 'player'> = 'kurenai') {
    this.def = ETYPES[kind];
    this.hp = this.def.hp * (1 + Math.max(0, G.flags.sieges - 1) * 0.08);
    const cc = CLAN_COLORS[clan];
    const look = { ...this.def.look, armor: kind === 'climber' ? this.def.look.armor : cc.armor, cloth: kind === 'climber' ? this.def.look.cloth : cc.cloth, sashimono: kind === 'climber' ? undefined : M.clanBanner[clan] };
    this.h = new Humanoid(look);
    this.h.setWeapon(this.def.weapon, true);
    const sc = this.def.look.scale ?? 1;
    this.radius = 0.45 * sc;
    this.height = 1.9 * sc;
    this.pos.set(x, floorAt(x, z, 'enemy'), z);
    this.spawnX = this.homeX = x; this.spawnZ = this.homeZ = z;
    this.state = this.baseState = state;
    G.scene.add(this.h.root);
  }
  get alive() { return this.state !== 'dead'; }
  get climbing() { return this.state === 'climb'; }
  get maxHp() { return this.def.hp * (1 + Math.max(0, G.flags.sieges - 1) * 0.08); }
  get ranged() { return this.kind === 'archer'; }

  // ---------- perception ----------
  private sense(range: number): Unit | null {
    let best: Unit | null = null, bd = range;
    const cands: Unit[] = [];
    if (G.player.alive) cands.push(G.player);
    for (const s of G.soldiers) if (s.alive) cands.push(s);
    for (const u of cands) {
      const d = Math.hypot(u.pos.x - this.pos.x, u.pos.z - this.pos.z);
      if (d >= bd) continue;
      const dy = Math.abs(u.pos.y - this.pos.y);
      if (!this.ranged && dy > 2.2 && !this.stationed) continue;
      if (this.ranged && dy > 14) continue;
      if (!this.ranged && !this.stationed && !lineClear(this.pos.x, this.pos.z, u.pos.x, u.pos.z, 'enemy')) continue;
      bd = d; best = u;
    }
    return best;
  }

  setPatrol(points: [number, number][]) {
    this.waypoints = points; this.wp = 0; this.state = this.baseState = 'patrol';
  }
  setGuard(x: number, z: number) {
    this.homeX = x; this.homeZ = z; this.state = this.baseState = 'guard';
  }

  // ---------- update ----------
  update(dt: number) {
    if (this.state === 'dead') {
      this.deadT += dt;
      this.h.update(dt, 'dead', Math.min(1, this.deadT), 0);
      if (this.deadT > 5) this.h.root.position.y -= dt * 0.6;
      if (this.deadT > 8) this.removed = true;
      this.h.root.position.x = this.pos.x; this.h.root.position.z = this.pos.z;
      return;
    }
    this.prev.copy(this.pos);
    this.cd -= dt;
    this.stagger -= dt;
    let speed = 0;
    let anim: Act = 'idle';
    let p = 0;

    // knockback
    if (this.kv.lengthSq() > 0.01) {
      moveXZ(this.pos, this.kv.x * dt, this.kv.z * dt, 'enemy', this.radius);
      this.kv.multiplyScalar(Math.max(0, 1 - dt * 7));
    }

    // re-evaluate targets a few times a second
    this.senseT -= dt;
    if (this.senseT <= 0 && this.state !== 'climb' && this.state !== 'retreat') {
      this.senseT = 0.3;
      const aggro = this.state === 'breach' ? Math.min(this.def.aggro, 6) : this.def.aggro;
      const foe = this.sense(this.stationed ? 30 : aggro);
      if (foe && this.state !== 'engage') { this.target = foe; this.state = 'engage'; this.path = null; }
      if (this.state === 'engage' && foe && foe !== this.target && this.attackT < 0) this.target = foe;
    }

    if (this.stagger > 0) { anim = 'hit'; p = 1 - this.stagger / 0.35; this.attackT = -1; this.h.setTelegraph(0); }
    else if (this.attackT >= 0) {
      ({ anim, p } = this.updateAttack(dt));
    } else {
      switch (this.state) {
        case 'march': speed = this.doMarch(dt); break;
        case 'breach': speed = this.doBreach(dt); break;
        case 'engage': speed = this.doEngage(dt); break;
        case 'climb': this.doClimb(dt); anim = 'climb'; break;
        case 'retreat': speed = this.doRetreat(dt); break;
        case 'guard': speed = this.doGuard(dt); break;
        case 'patrol': speed = this.doPatrol(dt); break;
      }
      if (speed > 0) anim = 'move';
      if (this.ranged && this.state === 'engage' && speed === 0) anim = 'idle';
    }

    // separation from other enemies
    if (this.state !== 'climb' && !this.stationed) {
      for (const o of G.enemies) {
        if (o === this || !o.alive || o.stationed) continue;
        const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z;
        const d2 = dx * dx + dz * dz;
        const min = this.radius + o.radius;
        if (d2 < min * min && d2 > 0.0001) {
          const d = Math.sqrt(d2), push = (min - d) * 0.5;
          moveXZ(this.pos, (dx / d) * push, (dz / d) * push, 'enemy', this.radius * 0.8);
        }
      }
    }

    // gravity / floor
    if (this.state !== 'climb' && !this.stationed) {
      const fl = floorAt(this.pos.x, this.pos.z, 'enemy');
      if (this.pos.y > fl + 0.05) { this.vy -= 22 * dt; this.pos.y = Math.max(fl, this.pos.y + this.vy * dt); if (this.pos.y === fl) this.vy = 0; }
      else { this.pos.y = fl; this.vy = 0; }
    }

    // stuck detection: never stand idle against an obstacle
    if ((this.state === 'march' || this.state === 'engage' || this.state === 'patrol') && this.attackT < 0 && speed > 0) {
      this.stuckT += dt;
      if (this.stuckT > 1.4) {
        if (this.stuckRef.distanceTo(this.pos) < 0.5) this.unstuck();
        this.stuckT = 0; this.stuckRef.copy(this.pos);
      }
    } else { this.stuckT = 0; this.stuckRef.copy(this.pos); }

    const moved = Math.hypot(this.pos.x - this.prev.x, this.pos.z - this.prev.z) / Math.max(dt, 1e-4);
    this.vel.set((this.pos.x - this.prev.x) / Math.max(dt, 1e-4), 0, (this.pos.z - this.prev.z) / Math.max(dt, 1e-4));
    this.h.update(dt, anim, p, anim === 'move' ? Math.min(moved, 6) : 0);
    this.h.root.position.copy(this.pos);
    this.h.root.rotation.y = this.yaw;
  }

  private unstuck() {
    // first choice: hit whatever structure is in the way
    for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = idxOf(this.pos.x + ox * 1.5, this.pos.z + oz * 1.5);
      if (k < 0) continue;
      const id = G.nav.sid[k];
      const s = id >= 0 ? G.structures.get(id) : undefined;
      if (s && s.solidFor('enemy') && s.def.key !== 'stairs' && Math.max(Math.abs(s.x), Math.abs(s.z)) < 90) {
        this.tStruct = s; this.state = 'breach'; return;
      }
    }
    this.sideStep = 0.8; this.sideDir = Math.random() < 0.5 ? -1 : 1;
    this.path = null;
    unstick(this.pos, 'enemy');
  }

  private moveTo(x: number, z: number, speed: number, dt: number) {
    let dx = x - this.pos.x, dz = z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return 0;
    dx /= d; dz /= d;
    if (this.sideStep > 0) {
      this.sideStep -= dt;
      const sx = -dz * this.sideDir, sz = dx * this.sideDir;
      dx = dx * 0.3 + sx; dz = dz * 0.3 + sz;
    }
    this.yaw = dampAngle(this.yaw, yawTo(dx, dz), 10, dt);
    const step = Math.min(d, speed * dt);
    moveXZ(this.pos, dx * step, dz * step, 'enemy', this.radius);
    return speed;
  }

  /** Follow an A* path to (x,z). Recomputes periodically. */
  private pathTo(x: number, z: number, speed: number, dt: number) {
    this.pathT -= dt;
    if (!this.path || this.pathT <= 0 || this.pathGoal.distanceTo(tmp.set(x, 0, z)) > 3) {
      this.path = astar(this.pos.x, this.pos.z, x, z, 'enemy', 2500);
      this.pathI = 0; this.pathT = 0.8; this.pathGoal.set(x, 0, z);
    }
    if (!this.path || this.pathI >= this.path.length) return this.moveTo(x, z, speed, dt);
    const k = this.path[this.pathI];
    const cx = cellX(k), cz = cellZ(k);
    if (Math.hypot(cx - this.pos.x, cz - this.pos.z) < 0.9) { this.pathI++; }
    if (this.pathI >= this.path.length) return this.moveTo(x, z, speed, dt);
    return this.moveTo(cellX(this.path[this.pathI]), cellZ(this.path[this.pathI]), speed, dt);
  }

  private doMarch(dt: number) {
    const field = this.kind === 'climber' ? G.flowClimb : G.flowGround;
    const k = idxOf(this.pos.x, this.pos.z);
    if (k < 0) return 0;
    if (field.dist[k] === Infinity) {
      // off the field (e.g. pushed into a corner): path toward the Stronghold
      return this.pathTo(0, -16, this.def.speed, dt);
    }
    if (field.dist[k] < 2) {
      // at the heart: hold the ground (this is what captures it)
      const a = (this.id * 2.4 + G.time.elapsed * 0.1) % (Math.PI * 2);
      return this.moveTo(Math.cos(a) * 3, -16 + Math.sin(a) * 3, this.def.speed * 0.4, dt);
    }
    const nk = field.next(k);
    if (nk < 0) return this.pathTo(0, -16, this.def.speed, dt);
    const id = G.nav.sid[nk];
    const s = id >= 0 ? G.structures.get(id) : undefined;
    if (s && s.solidFor('enemy') && s.def.key !== 'stairs' && this.pos.y < s.top - 0.8) {
      if (this.kind === 'climber' && (s.def.key === 'wall' || s.def.key === 'palisade')) {
        const c = s.closest(this.pos.x, this.pos.z);
        if (Math.hypot(c.x - this.pos.x, c.z - this.pos.z) < 1.2) { this.startClimb(s); return 0; }
        return this.moveTo(c.x, c.z, this.def.speed, dt);
      }
      this.tStruct = s; this.state = 'breach';
      return 0;
    }
    // look one cell further for smoother lines
    const nk2 = field.next(nk);
    let tx = cellX(nk), tz = cellZ(nk);
    if (nk2 >= 0 && G.nav.sid[nk2] < 0 && G.nav.sid[nk] < 0) { tx = (tx + cellX(nk2)) / 2; tz = (tz + cellZ(nk2)) / 2; }
    return this.moveTo(tx, tz, this.def.speed, dt);
  }

  private doBreach(dt: number) {
    const s = this.tStruct;
    if (!s || !s.solidFor('enemy')) { this.tStruct = null; this.state = 'march'; return 0; }
    const c = s.closest(this.pos.x, this.pos.z);
    const d = Math.hypot(c.x - this.pos.x, c.z - this.pos.z);
    const reach = this.def.range * 0.8 + 0.3;
    if (d > reach) {
      if (d > 8) { this.state = 'march'; return 0; }
      return this.moveTo(c.x, c.z, this.def.speed, dt);
    }
    this.yaw = dampAngle(this.yaw, yawTo(c.x - this.pos.x, c.z - this.pos.z), 10, dt);
    if (this.cd <= 0) this.beginAttack();
    return 0;
  }

  private doEngage(dt: number) {
    const t = this.target;
    const leash = this.stationed ? 32 : Math.max(this.def.aggro * 1.9, 18);
    if (!t || !t.alive || Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z) > leash) {
      this.target = null; this.state = this.baseState === 'engage' ? 'march' : this.baseState; this.path = null; return 0;
    }
    const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    const dy = Math.abs(t.pos.y - this.pos.y);
    if (this.ranged) {
      const clear = this.stationed || dy > 3 || lineClear(this.pos.x, this.pos.z, t.pos.x, t.pos.z, 'player');
      this.yaw = dampAngle(this.yaw, yawTo(dx, dz), 8, dt);
      if (this.stationed) { if (this.cd <= 0 && d < 30) this.beginAttack(); return 0; }
      if (d < 6) return this.moveTo(this.pos.x - dx, this.pos.z - dz, this.def.speed * 0.8, dt);
      if (d > this.def.range || !clear) return this.pathTo(t.pos.x, t.pos.z, this.def.speed, dt);
      if (this.cd <= 0) this.beginAttack();
      return 0;
    }
    if (dy > 2.2) {
      // target is up on the walls: keep pressing the siege instead
      this.target = null; this.state = this.baseState === 'guard' ? 'guard' : this.baseState === 'patrol' ? 'patrol' : 'march'; return 0;
    }
    if (d <= this.def.range) {
      this.yaw = dampAngle(this.yaw, yawTo(dx, dz), 12, dt);
      if (this.cd <= 0) this.beginAttack();
      return 0;
    }
    if (d < 7 && lineClear(this.pos.x, this.pos.z, t.pos.x, t.pos.z, 'enemy')) return this.moveTo(t.pos.x, t.pos.z, this.def.speed * 1.1, dt);
    return this.pathTo(t.pos.x, t.pos.z, this.def.speed * 1.1, dt);
  }

  private startClimb(s: Structure) {
    this.climbS = s; this.climbT = 0; this.state = 'climb';
    const c = s.closest(this.pos.x, this.pos.z);
    this.yaw = yawTo(c.x - this.pos.x, c.z - this.pos.z);
  }
  private doClimb(dt: number) {
    const s = this.climbS;
    if (!s || !s.solidFor('enemy')) { this.state = 'march'; return; }
    this.climbT += dt;
    this.pos.y += 2.3 * dt;
    if (this.pos.y >= s.top) {
      // haul up onto the wall-walk
      const c = s.closest(this.pos.x, this.pos.z);
      this.pos.set(c.x + Math.sin(this.yaw) * 0.6, s.top, c.z + Math.cos(this.yaw) * 0.6);
      this.state = 'march';
      G.audio.step(this.pos.x, this.pos.z, 0.2);
    }
  }

  private doRetreat(dt: number) {
    this.retreatT -= dt;
    if (this.retreatT <= 0) { this.state = this.baseState; return 0; }
    return this.pathTo(this.spawnX, this.spawnZ, this.def.speed * 1.15, dt);
  }

  private doGuard(dt: number) {
    if (this.stationed) { this.yaw += dt * 0.2; return 0; }
    const d = Math.hypot(this.homeX - this.pos.x, this.homeZ - this.pos.z);
    if (d > 1.5) return this.pathTo(this.homeX, this.homeZ, this.def.speed * this.pace, dt);
    return 0;
  }

  private doPatrol(dt: number) {
    if (!this.waypoints.length) return 0;
    const [x, z] = this.waypoints[this.wp];
    if (Math.hypot(x - this.pos.x, z - this.pos.z) < 3) {
      if (this.patrolOnce && this.wp === this.waypoints.length - 1) { this.setGuard(x + (Math.random() - 0.5) * 8, z + (Math.random() - 0.5) * 8); return 0; }
      this.wp = (this.wp + 1) % this.waypoints.length; this.path = null;
    }
    return this.pathTo(x, z, this.def.speed * this.pace, dt);
  }

  private beginAttack() {
    this.attackT = 0; this.struck = false;
    this.animIdx = (this.animIdx + 1) % this.def.anims.length;
    if (this.kind === 'brute' && Math.random() < 0.4) G.audio.roar(this.pos.x, this.pos.z);
  }

  private updateAttack(dt: number): { anim: Act; p: number } {
    this.attackT += dt;
    const def = this.def;
    const wu = def.windup, strike = 0.15, dur = wu + strike + def.recover;
    const anim = def.anims[this.animIdx % def.anims.length];
    // telegraph: weapon glows hot during the wind-up
    this.h.setTelegraph(this.attackT < wu ? Math.min(1, this.attackT / wu) : Math.max(0, 1 - (this.attackT - wu) * 6));
    if (this.ranged) {
      const p = Math.min(1, this.attackT / wu);
      if (this.target && this.target.alive) this.yaw = dampAngle(this.yaw, yawTo(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z), 10, dt);
      if (!this.struck && this.attackT >= wu) {
        this.struck = true;
        const t = this.target;
        if (t && t.alive) {
          const from = new THREE.Vector3(this.pos.x, this.pos.y + 1.55 * (this.def.look.scale ?? 1), this.pos.z);
          const aim = new THREE.Vector3(t.pos.x, t.pos.y + 1.2, t.pos.z);
          const tv = (t as unknown as { vel?: THREE.Vector3 }).vel ?? null;
          G.proj.fireAt(from, aim, tv, 'enemy', def.dmg, 30, 0.045);
        } else if (this.tStruct) {
          this.hitStructure(this.tStruct);
        }
      }
      if (this.attackT >= dur) { this.attackT = -1; this.cd = def.cd * rand(0.8, 1.3); }
      return { anim: 'bow', p };
    }
    if (!this.struck && this.attackT >= wu) {
      this.struck = true;
      G.audio.swing(this.pos.x, this.pos.z, this.kind === 'brute');
      if (this.state === 'breach' && this.tStruct) this.hitStructure(this.tStruct);
      else if (this.target && this.target.alive) {
        const t = this.target;
        const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        const facing = d > 0.01 ? (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / d : 1;
        if (d <= def.range + 0.6 && facing > 0.35 && Math.abs(t.pos.y - this.pos.y) < 2) {
          t.takeDamage(def.dmg, this.pos.x, this.pos.z, this.kind === 'brute' ? 7 : 2.5);
        }
      }
    }
    if (this.attackT >= dur) { this.attackT = -1; this.cd = def.cd * rand(0.85, 1.25); this.h.setTelegraph(0); }
    return { anim, p: phaseP(this.attackT < 0 ? dur : this.attackT, wu, wu + strike, dur) };
  }

  private hitStructure(s: Structure) {
    if (!s.solidFor('enemy')) return;
    const dmg = this.def.structDmg * (1 + G.flags.sieges * 0.05);
    G.structures.damage(s, dmg);
    const c = s.closest(this.pos.x, this.pos.z);
    G.audio.thud(c.x, c.z);
    G.fx.dust(c.x, this.pos.y + 1, c.z, this.kind === 'brute' ? 10 : 3, 0.6);
    if (this.kind === 'brute') { G.fx.rubble(c.x, this.pos.y + 1.5, c.z, 2, 0.5); G.fx.shake = Math.max(G.fx.shake, clamp(0.4 - G.player.pos.distanceTo(this.pos) / 60, 0, 0.4)); }
  }

  takeDamage(dmg: number, fx: number, fz: number, knock: number, ranged = false) {
    if (!this.alive) return;
    const dx = fx - this.pos.x, dz = fz - this.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const facing = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / d;
    let blocked = false;
    if (this.kind === 'shield' && this.attackT < 0 && facing > 0.3) { dmg *= 0.3; blocked = true; knock *= 0.3; }
    this.hp -= dmg;
    if (blocked) { G.audio.clang(this.pos.x, this.pos.z); G.fx.sparks(this.pos.x + dx / d * 0.5, this.pos.y + 1.2, this.pos.z + dz / d * 0.5); }
    else { G.audio.hit(this.pos.x, this.pos.z); G.fx.blood(this.pos.x, this.pos.y + 1.2, this.pos.z); }
    G.ui.floatText(String(Math.round(dmg)), this.pos.clone().setY(this.pos.y + this.height + 0.2), blocked ? '#9aa4ae' : '#e8d6b0');
    this.kv.set(-dx / d * knock * this.def.knockRes * 1.5, 0, -dz / d * knock * this.def.knockRes * 1.5);
    if (this.hp <= 0) { this.die(); return; }
    if (!blocked && dmg >= 15 && this.kind !== 'brute' && this.state !== 'climb') { this.stagger = 0.35; }
    if (this.state === 'climb' && dmg >= 20) { this.state = 'march'; this.vy = 0; } // knocked off the wall
    // fight back
    if (!this.target && this.state !== 'climb' && !ranged && this.state !== 'retreat') {
      this.target = G.player; this.state = 'engage';
    }
    // morale
    if (!this.retreated && this.hp < this.maxHp * 0.25 && this.kind !== 'brute' && this.siegeId >= 0 && Math.random() < 0.35) {
      this.retreated = true; this.state = 'retreat'; this.retreatT = 6; this.attackT = -1; this.h.setTelegraph(0);
    }
  }

  die() {
    this.hp = 0; this.state = 'dead'; this.attackT = -1; this.h.setTelegraph(0);
    G.audio.groan(this.pos.x, this.pos.z);
    const g = Math.round(rand(this.def.gold[0], this.def.gold[1]));
    G.res.gold += g;
    G.ui.floatText(`+${g} gold`, this.pos.clone().setY(this.pos.y + 2.4), '#d8b45a');
    if (this.stationed) { this.stationed = null; }
    G.siege.onEnemyDeath(this);
    G.quests.onKill(this);
  }

  dispose() { G.scene.remove(this.h.root); }
}

export function spawnEnemy(kind: EKind, x: number, z: number, state: EState = 'march', clan?: Exclude<ClanKey, 'player'>) {
  // find solid ground
  let px = x, pz = z;
  for (let r = 0; r < 12; r += 1) {
    const a = Math.random() * Math.PI * 2;
    const tx = x + Math.cos(a) * r, tz = z + Math.sin(a) * r;
    const k = idxOf(tx, tz);
    if (k >= 0 && !G.nav.block[k] && G.nav.sid[k] < 0) { px = tx; pz = tz; break; }
  }
  const e = new Enemy(kind, px, pz, state, clan ?? G.siege?.clan ?? 'kurenai');
  G.enemies.push(e);
  return e;
}
export { CELL };
