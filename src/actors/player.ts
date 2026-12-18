import * as THREE from 'three';
import { G } from '../state';
import { Input } from '../core/input';
import { clanLook } from '../world/materials';
import { Humanoid, Act, WeaponKind } from './humanoid';
import { floorAt, moveXZ, unstick } from '../nav';
import { clamp, dampAngle, yawTo } from '../core/util';
import type { Unit } from './projectiles';

export interface Swing { dmg: number; range: number; arc: number; dur: number; hit: [number, number]; stam: number; knock: number; anims: Act[] }
export interface WeaponDef { key: WeaponKind; name: string; light: Swing; heavy: Swing; combo: number; ranged?: boolean }

export const WEAPONS: WeaponDef[] = [
  { key: 'sword', name: 'Katana', combo: 3,
    light: { dmg: 22, range: 2.7, arc: 110, dur: 0.5, hit: [0.2, 0.32], stam: 10, knock: 2, anims: ['slashR', 'slashL', 'overhead'] },
    heavy: { dmg: 52, range: 3.0, arc: 150, dur: 0.9, hit: [0.42, 0.56], stam: 24, knock: 6, anims: ['overhead'] } },
  { key: 'axe', name: 'Naginata', combo: 2,
    light: { dmg: 34, range: 2.9, arc: 120, dur: 0.72, hit: [0.32, 0.46], stam: 16, knock: 3.5, anims: ['slashR', 'overhead'] },
    heavy: { dmg: 88, range: 3.2, arc: 170, dur: 1.15, hit: [0.55, 0.7], stam: 32, knock: 9, anims: ['overhead'] } },
  { key: 'spear', name: 'Yari', combo: 2,
    light: { dmg: 20, range: 4.0, arc: 40, dur: 0.48, hit: [0.19, 0.31], stam: 9, knock: 2, anims: ['thrust', 'thrust'] },
    heavy: { dmg: 48, range: 4.7, arc: 60, dur: 0.85, hit: [0.4, 0.55], stam: 22, knock: 7, anims: ['thrust'] } },
  { key: 'bow', name: 'Yumi', combo: 1, ranged: true,
    light: { dmg: 26, range: 60, arc: 0, dur: 0.35, hit: [0, 0], stam: 6, knock: 1, anims: ['bow'] },
    heavy: { dmg: 62, range: 80, arc: 0, dur: 0.35, hit: [0, 0], stam: 12, knock: 3, anims: ['bow'] } },
];

/** Map action time onto the humanoid's wind-up/strike/recover phases. */
export function phaseP(t: number, hs: number, he: number, dur: number) {
  if (t < hs) return 0.45 * (t / hs);
  if (t < he) return 0.45 + 0.2 * ((t - hs) / (he - hs));
  return Math.min(1, 0.65 + 0.35 * ((t - he) / Math.max(0.01, dur - he)));
}

type PAct = 'none' | 'light' | 'heavy' | 'dodge' | 'hit' | 'dead' | 'draw' | 'gather';

export class Player implements Unit {
  h: Humanoid;
  pos = new THREE.Vector3(0, 0, 0);
  vy = 0;
  yaw = Math.PI;
  grounded = true;
  team = 'player' as const;
  radius = 0.45;
  height = 1.9;
  hp = 120; maxHp = 120;
  st = 100; maxSt = 100;
  weapon = 0;
  act: PAct = 'none';
  actT = 0;
  combo = 0;
  comboTimer = 0;
  swing: Swing | null = null;
  hitSet = new Set<number>();
  blocking = false;
  holdT = 0;
  heavyFired = false;
  stDelay = 0;
  kv = new THREE.Vector3();
  dodgeDir = new THREE.Vector3();
  walkToggle = false;
  speed = 0;
  lastStep = 0;
  deathT = 0;
  gatherDone: (() => void) | null = null;
  gatherDur = 1.4;
  fallStartY = 0;

  constructor() {
    this.h = new Humanoid({ ...clanLook('player', true), armor: 0x141b30, trim: 0xc89a48, helm: 'kabuto', samurai: true, cloak: true, cloakColor: 0x7a1a14, shield: false });
    this.h.setWeapon('sword');
  }
  get alive() { return this.act !== 'dead'; }
  get wdef() { return WEAPONS[this.weapon]; }
  get dmgMul() { return 1 + G.flags.weaponTier * 0.25; }

  spawnAt(x: number, z: number) {
    this.pos.set(x, floorAt(x, z, 'player'), z);
    this.vy = 0;
    unstick(this.pos, 'player');
  }

  setWeapon(i: number) {
    if (i === this.weapon || this.act !== 'none') return;
    this.weapon = i;
    this.h.setWeapon(WEAPONS[i].key);
    G.audio.clang(this.pos.x, this.pos.z);
  }

  startGather(dur: number, done: () => void) {
    if (this.act !== 'none') return false;
    this.act = 'gather'; this.actT = 0; this.gatherDur = dur; this.gatherDone = done;
    return true;
  }

  private startSwing(heavy: boolean) {
    const w = this.wdef;
    const sw = heavy ? w.heavy : w.light;
    if (this.st < sw.stam * 0.5) { G.ui.alert('Too exhausted'); return; }
    this.st -= sw.stam; this.stDelay = 0.8;
    this.act = heavy ? 'heavy' : 'light';
    this.actT = 0; this.swing = sw; this.hitSet.clear();
    if (!heavy) { this.combo = this.comboTimer > 0 ? (this.combo + 1) % w.combo : 0; } else this.combo = 0;
    this.yaw = G.cam.forwardYaw();
    G.audio.swing(this.pos.x, this.pos.z, heavy);
  }

  update(dt: number) {
    const h = this.h;
    if (this.act === 'dead') {
      this.deathT += dt;
      h.update(dt, 'dead', Math.min(1, this.deathT), 0);
      this.applyGravity(dt);
      this.syncMesh();
      if (this.deathT > 4) G.siege.onPlayerRespawn();
      return;
    }
    this.actT += dt;
    this.comboTimer -= dt;
    this.stDelay -= dt;

    // ---- input movement ----
    const camYaw = G.cam.yaw;
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    let mx = 0, mz = 0;
    const menu = G.ui.blocking();
    if (!menu) {
      if (Input.key('KeyW') || Input.key('ArrowUp')) { mx += fx; mz += fz; }
      if (Input.key('KeyS') || Input.key('ArrowDown')) { mx -= fx; mz -= fz; }
      if (Input.key('KeyD') || Input.key('ArrowRight')) { mx += rx; mz += rz; }
      if (Input.key('KeyA') || Input.key('ArrowLeft')) { mx -= rx; mz -= rz; }
      if (Input.hit('KeyV')) this.walkToggle = !this.walkToggle;
    }
    const ml = Math.hypot(mx, mz);
    if (ml > 0) { mx /= ml; mz /= ml; }

    const ranged = !!this.wdef.ranged;
    this.blocking = !menu && !ranged && Input.rmb && (this.act === 'none') && this.st > 0;
    const sprint = !menu && Input.key('ShiftLeft') && ml > 0 && this.st > 1 && this.act === 'none' && !this.blocking;

    // ---- actions ----
    if (!menu && !G.build.active) {
      for (let i = 0; i < 4; i++) if (Input.hit(`Digit${i + 1}`)) this.setWeapon(i);
      if ((Input.hit('KeyC') || Input.hit('AltLeft')) && this.act === 'none' && this.grounded && this.st >= 18) {
        this.act = 'dodge'; this.actT = 0; this.st -= 18; this.stDelay = 0.6;
        if (ml > 0) this.dodgeDir.set(mx, 0, mz); else this.dodgeDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(-1);
        this.yaw = yawTo(this.dodgeDir.x, this.dodgeDir.z);
        if (ml === 0) this.yaw += Math.PI;
        G.audio.swing(this.pos.x, this.pos.z);
      }
      if (Input.hit('Space') && this.grounded && (this.act === 'none') && this.st >= 8) {
        this.vy = 7.6; this.grounded = false; this.st -= 8; this.stDelay = 0.4;
      }
      if (ranged) {
        if (Input.lmbP && this.act === 'none' && this.st >= this.wdef.light.stam) { this.act = 'draw'; this.actT = 0; }
        if (this.act === 'draw') {
          this.yaw = G.cam.forwardYaw();
          if (!Input.lmb) {
            if (this.actT > 0.3) this.shoot(); else this.act = 'none';
          }
        }
      } else {
        if (Input.lmbP) { this.holdT = 0; this.heavyFired = false; }
        if (Input.lmb) {
          this.holdT += dt;
          if (this.holdT > 0.32 && !this.heavyFired && this.act === 'none') { this.heavyFired = true; this.startSwing(true); }
        }
        if (Input.lmbR && !this.heavyFired) {
          const canChain = (this.act === 'light') && this.swing && this.actT > this.swing.hit[1];
          if (this.act === 'none' || canChain) this.startSwing(false);
        }
      }
    }

    // ---- per-action logic ----
    let speed = 0;
    let anim: Act = ml > 0 ? 'move' : 'idle';
    let p = 0;
    switch (this.act) {
      case 'none': {
        speed = this.walkToggle ? 2.2 : sprint ? 8.4 : 5.4;
        if (this.blocking) { speed = 2.2; anim = 'block'; }
        if (ml === 0) speed = 0;
        if (sprint) { this.st -= 14 * dt; this.stDelay = 0.4; }
        const targetYaw = this.blocking ? G.cam.forwardYaw() : ml > 0 ? yawTo(mx, mz) : this.yaw;
        this.yaw = dampAngle(this.yaw, targetYaw, 14, dt);
        break;
      }
      case 'light': case 'heavy': {
        const sw = this.swing!;
        p = phaseP(this.actT, sw.hit[0], sw.hit[1], sw.dur);
        anim = sw.anims[this.act === 'light' ? this.combo % sw.anims.length : 0];
        if (this.actT >= sw.hit[0] && this.actT <= sw.hit[1] + 0.02) {
          this.meleeHits(sw);
          // step into the swing
          moveXZ(this.pos, Math.sin(this.yaw) * 2.2 * dt, Math.cos(this.yaw) * 2.2 * dt, 'player', this.radius);
        }
        if (ml > 0 && this.actT < sw.hit[0]) this.yaw = dampAngle(this.yaw, yawTo(mx, mz), 4, dt);
        if (this.actT >= sw.dur) { this.act = 'none'; this.comboTimer = 0.45; }
        break;
      }
      case 'dodge': {
        const d = 0.55;
        p = this.actT / d;
        anim = 'roll';
        const sp = 10 * (1 - p * 0.7);
        moveXZ(this.pos, this.dodgeDir.x * sp * dt, this.dodgeDir.z * sp * dt, 'player', this.radius);
        if (this.actT >= d) this.act = 'none';
        break;
      }
      case 'hit': {
        p = this.actT / 0.4; anim = 'hit';
        if (this.actT > 0.4) this.act = 'none';
        break;
      }
      case 'draw': {
        anim = 'bow'; p = Math.min(1, this.actT / 0.9);
        speed = ml > 0 ? 2.4 : 0;
        break;
      }
      case 'gather': {
        anim = 'gather'; p = this.actT / this.gatherDur;
        if (ml > 0 && this.actT > 0.15) { this.act = 'none'; this.gatherDone = null; G.ui.alert('Interrupted'); break; }
        if (Math.random() < dt * 3) G.audio.chop(this.pos.x, this.pos.z);
        if (this.actT >= this.gatherDur) { this.act = 'none'; const f = this.gatherDone; this.gatherDone = null; f?.(); }
        break;
      }
    }

    // ---- movement + physics ----
    if (speed > 0 && ml > 0) {
      const moved = moveXZ(this.pos, mx * speed * dt, mz * speed * dt, 'player', this.radius);
      this.speed = moved ? speed : 0;
    } else this.speed = 0;
    if (this.kv.lengthSq() > 0.01) {
      moveXZ(this.pos, this.kv.x * dt, this.kv.z * dt, 'player', this.radius);
      this.kv.multiplyScalar(Math.max(0, 1 - dt * 6));
    }
    this.applyGravity(dt);

    // stamina
    if (this.stDelay <= 0 && this.act !== 'draw' && !this.blocking) this.st = Math.min(this.maxSt, this.st + 26 * dt);
    if (this.blocking) this.st = Math.min(this.maxSt, this.st + 4 * dt);
    this.st = Math.max(0, this.st);

    // footsteps
    if (this.grounded && this.speed > 0.5) {
      const ph = Math.floor(h.walk / Math.PI);
      if (ph !== this.lastStep) { this.lastStep = ph; G.audio.step(this.pos.x, this.pos.z, sprint ? 0.1 : 0.06); }
    }
    h.update(dt, anim, p, this.act === 'none' || this.act === 'draw' ? this.speed : 0);
    this.syncMesh();
  }

  private applyGravity(dt: number) {
    const fl = floorAt(this.pos.x, this.pos.z, 'player');
    if (this.grounded && this.pos.y - fl > 0.7) { this.grounded = false; this.fallStartY = this.pos.y; }
    if (!this.grounded) {
      if (this.vy > 0) this.fallStartY = this.pos.y;
      this.vy -= 22 * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= fl) {
        const fall = this.fallStartY - fl;
        this.pos.y = fl; this.grounded = true;
        if (fall > 4.5 && this.alive) this.takeDamage((fall - 4.5) * 9, this.pos.x, this.pos.z, 0, false, true);
        this.vy = 0;
        G.audio.step(this.pos.x, this.pos.z, 0.15);
      }
    } else {
      this.pos.y = fl;
      this.fallStartY = fl;
    }
  }

  private syncMesh() {
    this.h.root.position.copy(this.pos);
    this.h.root.rotation.y = this.yaw;
  }

  private meleeHits(sw: Swing) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const cosArc = Math.cos((sw.arc / 2) * Math.PI / 180);
    let any = false;
    for (const e of G.enemies) {
      if (!e.alive || this.hitSet.has(e.id)) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > sw.range + e.radius) continue;
      if (Math.abs(e.pos.y - this.pos.y) > (e.climbing ? 3.5 : 1.8)) continue;
      if (d > 0.3 && (dx * fx + dz * fz) / d < cosArc) continue;
      this.hitSet.add(e.id);
      e.takeDamage(sw.dmg * this.dmgMul, this.pos.x, this.pos.z, sw.knock);
      any = true;
    }
    if (any) {
      G.hitstop = this.act === 'heavy' ? 0.09 : 0.05;
      G.fx.shake = Math.max(G.fx.shake, this.act === 'heavy' ? 0.35 : 0.15);
    }
  }

  private shoot() {
    const charge = clamp((this.actT - 0.3) / 0.7, 0, 1);
    const sw = charge > 0.95 ? this.wdef.heavy : this.wdef.light;
    const dmg = (this.wdef.light.dmg + (this.wdef.heavy.dmg - this.wdef.light.dmg) * charge) * this.dmgMul;
    this.st -= sw.stam; this.stDelay = 0.5;
    const from = new THREE.Vector3(this.pos.x, this.pos.y + 1.55, this.pos.z);
    const camDir = G.cam.dir();
    const aim = G.camera.position.clone().addScaledVector(camDir, 70);
    const dir = aim.sub(from).normalize();
    from.addScaledVector(dir, 0.6);
    G.proj.fire(from, dir.multiplyScalar(36 + charge * 22), 'player', dmg, sw.knock);
    this.act = 'none';
  }

  takeDamage(dmg: number, fromX: number, fromZ: number, knock: number, ranged = false, env = false) {
    if (!this.alive) return;
    if (this.act === 'dodge' && this.actT > 0.03 && this.actT < 0.4 && !env) { G.ui.floatText('Dodged', this.pos, '#9fb6c8'); return; }
    const dx = fromX - this.pos.x, dz = fromZ - this.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const facing = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / d;
    if (this.blocking && facing > 0.2 && !env) {
      this.st -= dmg * 0.9;
      this.stDelay = 0.6;
      G.audio.clang(this.pos.x, this.pos.z);
      G.fx.sparks(this.pos.x + dx / d * 0.6, this.pos.y + 1.3, this.pos.z + dz / d * 0.6);
      if (this.st <= 0) {
        this.st = 0;
        this.act = 'hit'; this.actT = -0.4;
        G.ui.alert('Guard broken');
        dmg *= 0.5;
      } else {
        dmg *= 0.12; knock *= 0.3;
      }
    }
    dmg *= 1 - 0.12 * G.flags.armorTier;
    this.hp -= dmg;
    if (dmg > 0.5) {
      G.ui.damageFlash(Math.min(1, dmg / 30));
      if (!env) G.fx.blood(this.pos.x, this.pos.y + 1.2, this.pos.z, 8);
      G.audio.hit(this.pos.x, this.pos.z);
    }
    if (knock > 0) { this.kv.set(-dx / d * knock * 1.6, 0, -dz / d * knock * 1.6); }
    if (this.hp <= 0) { this.die(); return; }
    if (dmg > 8 && this.act !== 'heavy' && !this.blocking) { this.act = 'hit'; this.actT = 0; }
    G.fx.shake = Math.max(G.fx.shake, Math.min(0.5, dmg / 40));
  }

  die() {
    this.hp = 0;
    this.act = 'dead'; this.deathT = 0;
    G.audio.groan(this.pos.x, this.pos.z);
    G.ui.cinematic('You have fallen', 'Carried from the field by those who still follow you', 3.5);
  }

  respawn(x: number, z: number) {
    this.hp = this.maxHp; this.st = this.maxSt;
    this.act = 'none'; this.actT = 0; this.kv.set(0, 0, 0);
    this.spawnAt(x, z);
    this.h.pivot.rotation.x = 0;
  }
}
