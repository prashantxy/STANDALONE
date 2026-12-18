import * as THREE from 'three';
import { G, Res } from '../state';
import { Humanoid, Act, Look, WeaponKind } from './humanoid';
import { phaseP } from './player';
import { floorAt, moveXZ, lineClear, astar, cellX, cellZ, unstick } from '../nav';
import { Structure } from '../fortress/structures';
import { dampAngle, yawTo, rand } from '../core/util';
import type { Unit } from './projectiles';
import type { Enemy } from './enemy';
import { M, clanLook } from '../world/materials';

export type SoldierKind = 'infantry' | 'archer' | 'shield' | 'spear' | 'heavy';
export type Order = 'gate' | 'keep' | 'follow' | 'walls' | 'camp' | 'post';

export interface SoldierDef { name: string; hp: number; dmg: number; range: number; windup: number; cd: number; speed: number; cost: Partial<Res>; weapon: WeaponKind; anims: Act[]; look: Look; block: number; desc: string }
const BLUE = 0x26344a;
export const SOLDIERS: Record<SoldierKind, SoldierDef> = {
  infantry: { name: 'Ashigaru', desc: 'Steady swordsman.', hp: 90, dmg: 14, range: 2.3, windup: 0.4, cd: 1.1, speed: 4.8, cost: { food: 10, gold: 10 }, weapon: 'sword', anims: ['slashR', 'slashL'], block: 0, look: { armor: 0x1f2433, cloth: BLUE, trim: 0x8a6c38, helm: 'jingasa', samurai: true } },
  archer: { name: 'Yumi Archer', desc: 'Stations on watchtowers.', hp: 60, dmg: 13, range: 26, windup: 0.8, cd: 1.7, speed: 4.8, cost: { wood: 10, gold: 15 }, weapon: 'bow', anims: ['bow'], block: 0, look: { armor: 0x232838, cloth: 0x2b3550, helm: 'jingasa', samurai: true } },
  shield: { name: 'Tate Guard', desc: 'Holds a line behind a wooden shield.', hp: 150, dmg: 10, range: 2.2, windup: 0.5, cd: 1.4, speed: 4.2, cost: { iron: 10, gold: 15, food: 5 }, weapon: 'sword', anims: ['thrust'], block: 0.65, look: { armor: 0x1f2433, cloth: BLUE, helm: 'kabuto', samurai: true, shield: true, bulk: 1.1, crest: 0xb8b8b8, mask: false } },
  spear: { name: 'Yari Spearman', desc: 'Long reach. Good at gates.', hp: 100, dmg: 18, range: 3.6, windup: 0.45, cd: 1.2, speed: 4.6, cost: { wood: 10, iron: 5, gold: 15 }, weapon: 'spear', anims: ['thrust'], block: 0, look: { armor: 0x1f2433, cloth: BLUE, helm: 'jingasa', samurai: true } },
  heavy: { name: 'Samurai', desc: 'Naginata. Slow, devastating.', hp: 190, dmg: 32, range: 2.8, windup: 0.75, cd: 1.8, speed: 3.9, cost: { iron: 20, gold: 30, food: 10 }, weapon: 'axe', anims: ['overhead'], block: 0.2, look: { armor: 0x1c2030, cloth: BLUE, helm: 'kabuto', samurai: true, bulk: 1.2, scale: 1.1 } },
};

let nextId = 1;

export class Soldier implements Unit {
  id = nextId++;
  def: SoldierDef;
  h: Humanoid;
  pos = new THREE.Vector3();
  prev = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  vy = 0;
  hp: number;
  maxHp: number;
  team = 'player' as const;
  radius = 0.45;
  height = 1.9;
  order: Order = 'gate';
  slot = 0;
  station: Structure | null = null;
  target: Enemy | null = null;
  attackT = -1;
  struck = false;
  cd = 0;
  senseT = Math.random() * 0.3;
  path: number[] | null = null;
  pathI = 0;
  pathT = 0;
  pathGoal = new THREE.Vector3();
  kv = new THREE.Vector3();
  dead = false;
  deadT = 0;
  removed = false;
  animIdx = 0;
  postX = 0; postZ = 0;
  /** Title-screen extra: never saved, cleared when play starts. */
  intro = false;

  constructor(public kind: SoldierKind, x: number, z: number, hpMul = 1) {
    this.def = SOLDIERS[kind];
    this.maxHp = this.hp = this.def.hp * hpMul;
    this.h = new Humanoid({ ...this.def.look, ...clanLook('player', kind === 'heavy' || kind === 'shield'), sashimono: M.clanBanner.player });
    this.h.setWeapon(this.def.weapon);
    this.pos.set(x, floorAt(x, z, 'player'), z);
    unstick(this.pos, 'player');
    G.scene.add(this.h.root);
  }
  get alive() { return !this.dead; }

  /** Where this soldier should stand when idle. */
  anchor(): [number, number] {
    const i = this.slot;
    const row = Math.floor(i / 5), col = (i % 5) - 2;
    switch (this.order) {
      case 'gate': return [col * 1.8, 21 - row * 1.8];
      case 'keep': return [col * 1.8, -5 + row * 1.8];
      case 'walls': return [col * 2.2 - 6, 18 - row * 2];
      case 'camp': return [G.world.campX + col * 1.6, G.world.campZ + 4 + row * 1.6];
      case 'post': return [this.postX + col * 1.8, this.postZ + row * 1.8];
      case 'follow': {
        const p = G.player.pos, y = G.player.yaw;
        const back = 2.5 + row * 1.6, side = col * 1.5;
        return [p.x - Math.sin(y) * back + Math.cos(y) * side, p.z - Math.cos(y) * back - Math.sin(y) * side];
      }
    }
  }

  stationOn(t: Structure) {
    this.station = t; t.stationed = this.id;
    this.pos.set(t.x + 0.4, t.top, t.z + 0.4);
  }
  unstation() {
    if (this.station) { this.station.stationed = -1; this.station = null; }
    this.vy = 0;
  }

  private sense(range: number, from: THREE.Vector3): Enemy | null {
    let best: Enemy | null = null, bd = range;
    for (const e of G.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.pos.x - from.x, e.pos.z - from.z);
      if (d >= bd) continue;
      if (!this.station && this.kind !== 'archer' && Math.abs(e.pos.y - this.pos.y) > 2.2) continue;
      if (!this.station && !lineClear(this.pos.x, this.pos.z, e.pos.x, e.pos.z, 'player')) continue;
      bd = d; best = e;
    }
    return best;
  }

  update(dt: number) {
    if (this.dead) {
      this.deadT += dt;
      this.h.update(dt, 'dead', Math.min(1, this.deadT), 0);
      if (this.deadT > 6) this.h.root.position.y -= dt * 0.5;
      if (this.deadT > 9) this.removed = true;
      return;
    }
    this.prev.copy(this.pos);
    this.cd -= dt;
    let speed = 0;
    let anim: Act = 'idle', p = 0;

    if (this.station && (!this.station.built || this.station.enemyHeld)) this.unstation();

    if (this.kv.lengthSq() > 0.01) { moveXZ(this.pos, this.kv.x * dt, this.kv.z * dt, 'player', this.radius); this.kv.multiplyScalar(Math.max(0, 1 - dt * 7)); }

    this.senseT -= dt;
    if (this.senseT <= 0) {
      this.senseT = 0.35;
      if (this.station) {
        const rng = 26 + (this.station.level - 1) * 6;
        this.target = this.sense(rng, this.pos);
      } else {
        const [ax, az] = this.anchor();
        const r = this.kind === 'archer' ? 24 : 13;
        const foe = this.sense(r, this.pos);
        // only chase within a leash of the post
        if (foe && (this.order === 'follow' || Math.hypot(foe.pos.x - ax, foe.pos.z - az) < 22)) this.target = foe;
        else if (this.target && (!this.target.alive || Math.hypot(this.target.pos.x - ax, this.target.pos.z - az) > 26)) this.target = null;
      }
    }
    if (this.target && !this.target.alive) this.target = null;

    if (this.attackT >= 0) {
      ({ anim, p } = this.updateAttack(dt));
    } else if (this.station) {
      this.pos.set(this.station.x + 0.4, this.station.top, this.station.z + 0.4);
      if (this.target) {
        this.yaw = dampAngle(this.yaw, yawTo(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z), 8, dt);
        if (this.cd <= 0) this.begin();
      } else this.yaw += dt * 0.15;
    } else if (this.target) {
      const t = this.target;
      const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      if (this.kind === 'archer') {
        this.yaw = dampAngle(this.yaw, yawTo(dx, dz), 8, dt);
        if (d < 5) speed = this.moveTo(this.pos.x - dx, this.pos.z - dz, this.def.speed, dt);
        else if (this.cd <= 0) this.begin();
      } else if (d <= this.def.range) {
        this.yaw = dampAngle(this.yaw, yawTo(dx, dz), 12, dt);
        if (this.cd <= 0) this.begin();
      } else speed = this.pathTo(t.pos.x, t.pos.z, this.def.speed * 1.1, dt);
    } else {
      const [ax, az] = this.anchor();
      const d = Math.hypot(ax - this.pos.x, az - this.pos.z);
      if (d > 1.2) speed = this.pathTo(ax, az, this.def.speed * (d > 8 ? 1.3 : 0.8), dt);
      else if (this.order === 'follow') this.yaw = dampAngle(this.yaw, G.player.yaw, 4, dt);
      else this.yaw = dampAngle(this.yaw, this.order === 'gate' ? 0 : this.yaw, 3, dt);
    }
    if (speed > 0 && this.attackT < 0) anim = 'move';

    // separation from other soldiers
    for (const o of G.soldiers) {
      if (o === this || o.dead || o.station || this.station) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
      if (d2 < 0.8 && d2 > 1e-4) { const d = Math.sqrt(d2); moveXZ(this.pos, dx / d * (0.9 - d) * 0.5, dz / d * (0.9 - d) * 0.5, 'player', 0.35); }
    }
    if (!this.station) {
      const fl = floorAt(this.pos.x, this.pos.z, 'player');
      if (this.pos.y > fl + 0.05) { this.vy -= 22 * dt; this.pos.y = Math.max(fl, this.pos.y + this.vy * dt); }
      else { this.pos.y = fl; this.vy = 0; }
    }
    this.vel.set((this.pos.x - this.prev.x) / Math.max(dt, 1e-4), 0, (this.pos.z - this.prev.z) / Math.max(dt, 1e-4));
    this.h.update(dt, anim, p, anim === 'move' ? speed : 0);
    this.h.root.position.copy(this.pos);
    this.h.root.rotation.y = this.yaw;
  }

  private moveTo(x: number, z: number, speed: number, dt: number) {
    const dx = x - this.pos.x, dz = z - this.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return 0;
    this.yaw = dampAngle(this.yaw, yawTo(dx, dz), 10, dt);
    const step = Math.min(d, speed * dt);
    moveXZ(this.pos, dx / d * step, dz / d * step, 'player', this.radius);
    return speed;
  }
  private pathTo(x: number, z: number, speed: number, dt: number) {
    const d = Math.hypot(x - this.pos.x, z - this.pos.z);
    if (d < 5 && lineClear(this.pos.x, this.pos.z, x, z, 'player')) return this.moveTo(x, z, speed, dt);
    this.pathT -= dt;
    if (!this.path || this.pathT <= 0 || Math.hypot(this.pathGoal.x - x, this.pathGoal.z - z) > 3) {
      this.path = astar(this.pos.x, this.pos.z, x, z, 'player', 3000);
      this.pathI = 0; this.pathT = 1 + Math.random() * 0.5; this.pathGoal.set(x, 0, z);
    }
    if (!this.path || this.pathI >= this.path.length) return this.moveTo(x, z, speed, dt);
    const k = this.path[this.pathI];
    if (Math.hypot(cellX(k) - this.pos.x, cellZ(k) - this.pos.z) < 0.9) this.pathI++;
    if (this.pathI >= this.path.length) return this.moveTo(x, z, speed, dt);
    return this.moveTo(cellX(this.path[this.pathI]), cellZ(this.path[this.pathI]), speed, dt);
  }

  private begin() { this.attackT = 0; this.struck = false; this.animIdx++; }

  private updateAttack(dt: number): { anim: Act; p: number } {
    this.attackT += dt;
    const def = this.def;
    const wu = def.windup, dur = wu + 0.15 + 0.35;
    const t = this.target;
    if (this.kind === 'archer') {
      if (t) this.yaw = dampAngle(this.yaw, yawTo(t.pos.x - this.pos.x, t.pos.z - this.pos.z), 10, dt);
      if (!this.struck && this.attackT >= wu) {
        this.struck = true;
        if (t && t.alive) {
          const from = new THREE.Vector3(this.pos.x, this.pos.y + 1.55, this.pos.z);
          const bonus = this.station ? 1 + (this.station.level - 1) * 0.25 : 1;
          G.proj.fireAt(from, new THREE.Vector3(t.pos.x, t.pos.y + 1.1, t.pos.z), t.vel, 'player', def.dmg * bonus, 32, 0.035);
        }
      }
      if (this.attackT >= dur) { this.attackT = -1; this.cd = def.cd * rand(0.85, 1.2); }
      return { anim: 'bow', p: Math.min(1, this.attackT / wu) };
    }
    if (!this.struck && this.attackT >= wu) {
      this.struck = true;
      G.audio.swing(this.pos.x, this.pos.z);
      if (t && t.alive) {
        const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z, d = Math.hypot(dx, dz);
        if (d <= def.range + 0.6) t.takeDamage(def.dmg, this.pos.x, this.pos.z, this.kind === 'heavy' ? 6 : 2);
      }
    }
    if (this.attackT >= dur) { this.attackT = -1; this.cd = def.cd * rand(0.85, 1.2); }
    return { anim: def.anims[this.animIdx % def.anims.length], p: phaseP(Math.max(0, this.attackT), wu, wu + 0.15, dur) };
  }

  takeDamage(dmg: number, fx: number, fz: number, knock: number) {
    if (this.dead) return;
    const dx = fx - this.pos.x, dz = fz - this.pos.z, d = Math.hypot(dx, dz) || 1;
    const facing = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / d;
    if (this.def.block > 0 && facing > 0.2 && this.attackT < 0) {
      dmg *= 1 - this.def.block;
      G.audio.clang(this.pos.x, this.pos.z);
      G.fx.sparks(this.pos.x + dx / d * 0.5, this.pos.y + 1.2, this.pos.z + dz / d * 0.5, 6);
    } else { G.fx.blood(this.pos.x, this.pos.y + 1.2, this.pos.z, 6); G.audio.hit(this.pos.x, this.pos.z); }
    this.hp -= dmg;
    if (!this.station) this.kv.set(-dx / d * knock, 0, -dz / d * knock);
    if (this.hp <= 0) this.die();
  }

  die() {
    this.dead = true; this.hp = 0;
    this.unstation();
    G.audio.groan(this.pos.x, this.pos.z);
    G.ui.alert(`${this.def.name} has fallen`);
  }
  dispose() { G.scene.remove(this.h.root); }
}

export function soldierCap() {
  return 4 + G.structures.levelSum('barracks') * 4 + G.flags.survivors.length + G.forts.held() * 2;
}

export function recruit(kind: SoldierKind, x: number, z: number, order?: Order) {
  const hpMul = 1 + 0.25 * G.structures.best('training');
  const s = new Soldier(kind, x, z, hpMul);
  s.order = order ?? (G.flags.owner === 'player' ? (kind === 'archer' ? 'walls' : 'gate') : 'camp');
  G.soldiers.push(s);
  assignSlots();
  if (kind === 'archer') assignTowers();
  return s;
}

export function assignSlots() {
  const counts: Record<string, number> = {};
  for (const s of G.soldiers) {
    if (s.dead || s.station) continue;
    const key = s.order === 'post' ? `post${s.postX | 0},${s.postZ | 0}` : s.order;
    counts[key] = counts[key] ?? 0;
    s.slot = counts[key]++;
  }
}

/** Put idle archers on free, intact, player-held towers. */
export function assignTowers() {
  const towers = G.structures.list.filter((t) => t.def.key === 'tower' && t.built && !t.enemyHeld && t.stationed < 0);
  for (const s of G.soldiers) {
    if (s.dead || s.kind !== 'archer' || s.station || s.order === 'follow' || s.order === 'camp' || s.order === 'post') continue;
    const t = towers.shift();
    if (!t) break;
    s.stationOn(t);
  }
  assignSlots();
}

export function orderAll(order: Order, kinds?: SoldierKind[]) {
  for (const s of G.soldiers) {
    if (s.dead || (kinds && !kinds.includes(s.kind)) || s.order === 'post') continue;
    if (s.station && order !== 'walls') s.unstation();
    s.order = order; s.path = null; s.target = null;
  }
  if (order === 'walls') assignTowers();
  assignSlots();
}
