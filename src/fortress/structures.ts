import * as THREE from 'three';
import { G, Res, canAfford, spend, costText } from '../state';
import { M } from '../world/materials';
import { MB, box, prism, disposeTree } from '../world/builder';
import { CELL, ORIGIN, N, cellOf, inGrid, Faction, unstick } from '../nav';
import { heightAt } from '../world/terrain';
import { clamp, hash2, rand } from '../core/util';

export type SKey = 'wall' | 'palisade' | 'gate' | 'tower' | 'barracks' | 'blacksmith' | 'storehouse' | 'healing' | 'training' | 'stairs';

export interface SDef {
  key: SKey; name: string; desc: string; w: number; d: number; cost: Partial<Res>; up: Partial<Res>[]; hp: number[];
  height: number; build: number; solid: boolean; defensive: boolean; inside: boolean; wood: boolean;
}

export const DEFS: Record<SKey, SDef> = {
  wall: { key: 'wall', name: 'Stone Wall', desc: 'Walkable rampart. Slows every assault.', w: 3, d: 1, cost: { stone: 30 }, up: [{ stone: 40, iron: 5 }, { stone: 60, iron: 12 }], hp: [600, 950, 1400], height: 6, build: 10, solid: true, defensive: true, inside: false, wood: false },
  palisade: { key: 'palisade', name: 'Wooden Palisade', desc: 'Cheap and quick. Burns and breaks easily.', w: 3, d: 1, cost: { wood: 20 }, up: [{ wood: 25 }, { wood: 30, iron: 6 }], hp: [260, 420, 600], height: 3.6, build: 5, solid: true, defensive: true, inside: false, wood: true },
  gate: { key: 'gate', name: 'Main Gate', desc: 'Opens for your people. Enemies must break it.', w: 3, d: 1, cost: { wood: 40, iron: 10 }, up: [{ wood: 40, iron: 15 }, { stone: 40, iron: 25 }], hp: [800, 1200, 1700], height: 6, build: 14, solid: true, defensive: true, inside: false, wood: false },
  tower: { key: 'tower', name: 'Watchtower', desc: 'Station an archer on top. Range grows with level.', w: 2, d: 2, cost: { stone: 45, wood: 25 }, up: [{ stone: 40, wood: 20 }, { stone: 60, iron: 20 }], hp: [700, 1000, 1400], height: 6.5, build: 16, solid: true, defensive: true, inside: false, wood: false },
  barracks: { key: 'barracks', name: 'Barracks', desc: '+4 soldier capacity per level.', w: 4, d: 3, cost: { wood: 50, stone: 20 }, up: [{ wood: 40, stone: 30 }, { wood: 50, stone: 40, iron: 10 }], hp: [500, 700, 900], height: 5, build: 18, solid: true, defensive: false, inside: true, wood: true },
  blacksmith: { key: 'blacksmith', name: 'Blacksmith', desc: 'Forge better weapons and armour. Level caps the tier.', w: 3, d: 3, cost: { stone: 30, wood: 20, iron: 10 }, up: [{ stone: 30, iron: 20 }, { stone: 40, iron: 30, aether: 1 }], hp: [450, 650, 850], height: 4.5, build: 16, solid: true, defensive: false, inside: true, wood: false },
  storehouse: { key: 'storehouse', name: 'Storehouse', desc: 'Hides 30/45/60% of your stores if the Stronghold falls.', w: 3, d: 3, cost: { wood: 40, stone: 10 }, up: [{ wood: 40, stone: 20 }, { wood: 50, stone: 40 }], hp: [400, 600, 800], height: 4.5, build: 12, solid: true, defensive: false, inside: true, wood: true },
  healing: { key: 'healing', name: 'Healing Chamber', desc: 'Restores health to anyone of yours nearby.', w: 3, d: 3, cost: { stone: 30, food: 20 }, up: [{ stone: 30, food: 30 }, { stone: 40, food: 40, aether: 1 }], hp: [400, 600, 800], height: 5, build: 14, solid: true, defensive: false, inside: true, wood: false },
  training: { key: 'training', name: 'Training Grounds', desc: 'New recruits arrive with +25% health per level.', w: 4, d: 4, cost: { wood: 30, gold: 20 }, up: [{ wood: 30, gold: 30 }, { wood: 40, gold: 50 }], hp: [300, 450, 600], height: 2, build: 10, solid: false, defensive: false, inside: true, wood: true },
  stairs: { key: 'stairs', name: 'Wall Stairs', desc: 'A ramp up to the wall-walk.', w: 1, d: 3, cost: { wood: 15, stone: 10 }, up: [], hp: [300], height: 6, build: 6, solid: true, defensive: false, inside: false, wood: false },
};
export const BUILD_ORDER: SKey[] = ['wall', 'palisade', 'gate', 'tower', 'stairs', 'barracks', 'blacksmith', 'storehouse', 'healing', 'training'];

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export class Structure {
  id: number;
  def: SDef;
  rot: number;
  i0 = 0; j0 = 0; wc = 1; dc = 1;
  x = 0; z = 0; baseY = 0;
  level = 1;
  hp: number;
  progress = 1;
  destroyed = false;
  enemyHeld = false;
  group = new THREE.Group();
  body: THREE.Object3D | null = null;
  scaffold: THREE.Object3D | null = null;
  banner: THREE.Mesh | null = null;
  doors: THREE.Object3D[] = [];
  doorOpen = 0;
  tier = -1;
  emitters: { x: number; y: number; z: number; kind: 'smoke' | 'forge' | 'fire' }[] = [];
  lastHit = -99;
  stationed = -1; // soldier id on a tower

  constructor(id: number, key: SKey, rot: number) {
    this.id = id; this.def = DEFS[key]; this.rot = rot; this.hp = this.def.hp[0];
  }
  get maxHp() { return this.def.hp[this.level - 1]; }
  get built() { return this.progress >= 1 && !this.destroyed; }
  get top() { return this.baseY + this.def.height; }
  get label() { return `${this.def.name}${this.def.up.length ? ` (Lv ${this.level})` : ''}`; }

  solidFor(f: Faction) {
    if (this.destroyed || !this.def.solid) return false;
    // a held gate opens for its own side; the occupiers keep it thrown open
    if (this.def.key === 'gate' && this.progress >= 1 && (this.enemyHeld || f === 'player')) return false;
    return true;
  }
  floorAt(x: number, z: number) {
    if (this.def.key === 'stairs') {
      const [dx, dz] = DIRS[this.rot];
      const s = (x - this.x) * dx + (z - this.z) * dz;
      const t = clamp(s / (this.def.d * CELL) + 0.5, 0, 1);
      return this.baseY + t * this.def.height * this.progress;
    }
    return this.baseY + this.def.height * (this.progress < 1 ? Math.max(0.2, this.progress) : 1);
  }
  /** Ground point an attacker should stand near: closest point on the footprint. */
  closest(px: number, pz: number) {
    const hw = (this.wc * CELL) / 2, hd = (this.dc * CELL) / 2;
    return { x: clamp(px, this.x - hw, this.x + hw), z: clamp(pz, this.z - hd, this.z + hd) };
  }
  distTo(px: number, pz: number) {
    const c = this.closest(px, pz);
    return Math.hypot(px - c.x, pz - c.z);
  }
}

function compass(x: number, z: number) {
  const a = Math.atan2(x, -z) * 180 / Math.PI;
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return names[((Math.round(a / 45) % 8) + 8) % 8];
}

export class Structures {
  list: Structure[] = [];
  map = new Map<number, Structure>();
  nextId = 1;
  root = new THREE.Group();
  constructor(scene: THREE.Scene) { scene.add(this.root); }

  get(id: number) { return this.map.get(id); }

  footprint(key: SKey, rot: number) {
    const d = DEFS[key];
    return rot % 2 === 0 ? [d.w, d.d] : [d.d, d.w];
  }
  snap(key: SKey, x: number, z: number, rot: number) {
    const [wc, dc] = this.footprint(key, rot);
    const i0 = Math.round((x - ORIGIN) / CELL - wc / 2), j0 = Math.round((z - ORIGIN) / CELL - dc / 2);
    return { i0, j0, wc, dc, x: ORIGIN + CELL * (i0 + wc / 2), z: ORIGIN + CELL * (j0 + dc / 2) };
  }

  canPlace(key: SKey, x: number, z: number, rot: number): { ok: boolean; reason: string } {
    const def = DEFS[key];
    const s = this.snap(key, x, z, rot);
    if (G.flags.owner !== 'player') return { ok: false, reason: 'The Stronghold is held by the enemy' };
    if (Math.max(Math.abs(s.x), Math.abs(s.z)) > (def.inside ? 25 : 80)) return { ok: false, reason: def.inside ? 'Must be inside the walls' : 'Too far from the Stronghold' };
    let lo = 1e9, hi = -1e9;
    for (let j = s.j0; j < s.j0 + s.dc; j++) for (let i = s.i0; i < s.i0 + s.wc; i++) {
      if (!inGrid(i, j)) return { ok: false, reason: 'Out of bounds' };
      const k = j * N + i;
      if (G.nav.block[k] || G.nav.noBuild[k]) return { ok: false, reason: 'Ground is blocked' };
      const o = G.nav.sid[k];
      if (o >= 0) { const st = this.get(o); if (st && !st.destroyed) return { ok: false, reason: 'Overlaps a structure' }; }
      for (const [cx, cz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const h = heightAt(ORIGIN + CELL * (i + cx), ORIGIN + CELL * (j + cz));
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
    }
    if (hi - lo > (def.defensive ? 3.5 : 2)) return { ok: false, reason: 'Ground too uneven' };
    const p = G.player.pos;
    const hw = s.wc + 0.6, hd = s.dc + 0.6;
    if (Math.abs(p.x - s.x) < hw && Math.abs(p.z - s.z) < hd) return { ok: false, reason: 'You are standing there' };
    if (!canAfford(def.cost)) return { ok: false, reason: `Needs ${costText(def.cost)}` };
    return { ok: true, reason: '' };
  }

  add(key: SKey, x: number, z: number, rot = 0, o: { level?: number; hpFrac?: number; progress?: number; destroyed?: boolean; id?: number } = {}) {
    const st = new Structure(o.id ?? this.nextId++, key, rot);
    this.nextId = Math.max(this.nextId, st.id + 1);
    const s = this.snap(key, x, z, rot);
    Object.assign(st, { i0: s.i0, j0: s.j0, wc: s.wc, dc: s.dc, x: s.x, z: s.z });
    let lo = 1e9;
    for (let j = s.j0; j <= s.j0 + s.dc; j++) for (let i = s.i0; i <= s.i0 + s.wc; i++) lo = Math.min(lo, heightAt(ORIGIN + CELL * i, ORIGIN + CELL * j));
    st.baseY = key === 'stairs' ? lo : lo - 0.05;
    st.level = o.level ?? 1;
    st.progress = o.progress ?? 1;
    st.destroyed = !!o.destroyed;
    st.hp = st.destroyed ? 0 : Math.max(1, st.maxHp * (o.hpFrac ?? 1) * (st.progress < 1 ? Math.max(0.1, st.progress) : 1));
    // replace rubble that sat on this footprint
    for (let j = s.j0; j < s.j0 + s.dc; j++) for (let i = s.i0; i < s.i0 + s.wc; i++) {
      const prev = G.nav.sid[j * N + i];
      if (prev >= 0 && prev !== st.id) { const p = this.get(prev); if (p) this.remove(p); }
      G.nav.sid[j * N + i] = st.id;
    }
    st.group.position.set(st.x, st.baseY, st.z);
    st.group.rotation.y = -st.rot * Math.PI / 2;
    this.root.add(st.group);
    this.list.push(st);
    this.map.set(st.id, st);
    this.refresh(st, true);
    this.navChanged();
    return st;
  }

  remove(st: Structure) {
    for (let j = st.j0; j < st.j0 + st.dc; j++) for (let i = st.i0; i < st.i0 + st.wc; i++) {
      const k = j * N + i;
      if (G.nav.sid[k] === st.id) G.nav.sid[k] = -1;
    }
    this.root.remove(st.group);
    disposeTree(st.group);
    this.list = this.list.filter((s) => s !== st);
    this.map.delete(st.id);
    this.navChanged();
  }

  navChanged() {
    if (G.flowGround) { G.flowGround.dirty = true; G.flowClimb.dirty = true; }
  }

  place(key: SKey, x: number, z: number, rot: number) {
    const chk = this.canPlace(key, x, z, rot);
    if (!chk.ok) return null;
    if (!spend(DEFS[key].cost)) return null;
    const st = this.add(key, x, z, rot, { progress: 0.02 });
    G.audio.build(st.x, st.z);
    G.fx.dust(st.x, st.baseY + 0.5, st.z, 16, 2);
    for (const s of G.soldiers) unstick(s.pos, 'player');
    return st;
  }

  rebuildCost(st: Structure): Partial<Res> {
    const c: Partial<Res> = {};
    for (const [k, v] of Object.entries(st.def.cost)) c[k as keyof Res] = Math.ceil((v as number) * 0.6);
    return c;
  }
  rebuild(st: Structure) {
    if (!st.destroyed || !spend(this.rebuildCost(st))) return false;
    st.destroyed = false; st.progress = 0.02; st.hp = st.maxHp * 0.05;
    this.refresh(st, true);
    this.navChanged();
    G.audio.build(st.x, st.z);
    for (const s of G.soldiers) unstick(s.pos, 'player');
    return true;
  }
  repairCost(st: Structure): Partial<Res> {
    const miss = 1 - st.hp / st.maxHp;
    const c: Partial<Res> = {};
    for (const [k, v] of Object.entries(st.def.cost)) if (k !== 'gold' && k !== 'aether') c[k as keyof Res] = Math.max(1, Math.ceil((v as number) * 0.5 * miss));
    return c;
  }
  repair(st: Structure) {
    if (!st.built || st.hp >= st.maxHp || !spend(this.repairCost(st))) return false;
    st.hp = st.maxHp;
    this.refresh(st);
    this.navChanged();
    G.audio.build(st.x, st.z);
    G.fx.dust(st.x, st.baseY + 2, st.z, 10, 2);
    return true;
  }
  upgradeCost(st: Structure) { return st.def.up[st.level - 1]; }
  upgrade(st: Structure) {
    const c = this.upgradeCost(st);
    if (!c || !st.built || !spend(c)) return false;
    const frac = st.hp / st.maxHp;
    st.level++;
    st.hp = st.maxHp * Math.max(frac, 0.5);
    this.refresh(st, true);
    this.navChanged();
    G.audio.build(st.x, st.z); G.audio.chime();
    G.fx.burst(st.x, st.top, st.z, 30, 1, 0.8, 0.4);
    return true;
  }

  damage(st: Structure, amt: number) {
    if (st.destroyed) return;
    st.hp -= amt;
    st.lastHit = G.time.elapsed;
    if (st.hp <= 0) { this.destroy(st); return; }
    this.refresh(st);
    G.flowGround.dirty = true; G.flowClimb.dirty = true;
  }

  destroy(st: Structure) {
    st.hp = 0; st.destroyed = true; st.progress = 1;
    if (st.stationed >= 0) { const s = G.soldiers.find((x) => x.id === st.stationed); s?.unstation(); st.stationed = -1; }
    this.refresh(st, true);
    this.navChanged();
    G.audio.collapse(st.x, st.z);
    G.fx.rubble(st.x, st.baseY + st.def.height * 0.6, st.z, 14, Math.max(st.wc, st.dc));
    const d = Math.hypot(G.player.pos.x - st.x, G.player.pos.z - st.z);
    G.fx.shake = Math.max(G.fx.shake, clamp(1.2 - d / 60, 0, 1));
    if (st.def.defensive && Math.max(Math.abs(st.x), Math.abs(st.z)) < 40) {
      const where = compass(st.x, st.z);
      G.ui.alert(st.def.key === 'gate' ? 'The main gate has fallen' : `${st.def.name} breached: ${where}`, true);
      G.ui.cinematic(st.def.key === 'gate' ? 'The gate is broken' : 'The wall is breached', `The ${where} defences have fallen`, 2.6);
    }
  }

  integrity() {
    let hp = 0, max = 0;
    for (const s of this.list) if (s.def.defensive && Math.max(Math.abs(s.x), Math.abs(s.z)) < 40) { hp += Math.max(0, s.hp); max += s.maxHp; }
    return max ? hp / max : 1;
  }
  count(key: SKey, built = true) { return this.list.filter((s) => s.def.key === key && (!built || s.built)).length; }
  levelSum(key: SKey) { return this.list.filter((s) => s.def.key === key && s.built).reduce((a, s) => a + s.level, 0); }
  best(key: SKey) { return this.list.filter((s) => s.def.key === key && s.built).reduce((a, s) => Math.max(a, s.level), 0); }

  /** Rebuild meshes when the visible state changes. */
  refresh(st: Structure, force = false) {
    const frac = st.hp / st.maxHp;
    const tier = st.destroyed ? 3 : frac < 0.33 ? 2 : frac < 0.66 ? 1 : 0;
    if (!force && tier === st.tier) return;
    st.tier = tier;
    if (st.body) { st.group.remove(st.body); disposeTree(st.body); st.body = null; }
    if (st.scaffold) { st.group.remove(st.scaffold); disposeTree(st.scaffold); st.scaffold = null; }
    st.banner = null; st.doors = []; st.emitters = [];
    st.body = tier === 3 ? buildRubble(st) : buildBody(st, tier);
    st.group.add(st.body);
    if (!st.destroyed && st.progress < 1) { st.scaffold = buildScaffold(st); st.group.add(st.scaffold); }
    this.applyProgress(st);
    this.applyBanner(st);
  }
  applyProgress(st: Structure) {
    if (st.body && !st.destroyed) st.body.scale.y = st.progress < 1 ? 0.08 + 0.92 * st.progress : 1;
  }
  applyBanner(st: Structure) {
    if (st.banner) st.banner.material = st.enemyHeld ? M.bannerEnemy : M.banner;
  }

  update(dt: number) {
    const p = G.player.pos;
    for (const st of this.list) {
      if (!st.destroyed && st.progress < 1) {
        const near = Math.hypot(p.x - st.x, p.z - st.z) < 10;
        const workers = Math.min(3, G.workers.length) * 0.15;
        st.progress = Math.min(1, st.progress + (dt / st.def.build) * (1 + (near ? 1 : 0) + workers));
        st.hp = Math.min(st.maxHp, Math.max(st.hp, st.maxHp * st.progress));
        this.applyProgress(st);
        if (Math.random() < dt * 2) G.audio.build(st.x, st.z);
        if (st.progress >= 1) {
          if (st.scaffold) { st.group.remove(st.scaffold); disposeTree(st.scaffold); st.scaffold = null; }
          this.navChanged();
          G.ui.alert(`${st.def.name} completed`);
          G.fx.dust(st.x, st.baseY + 1, st.z, 20, 2.5);
          for (const s of G.soldiers) unstick(s.pos, 'player');
          unstick(G.player.pos, 'player');
        }
      }
      if (st.doors.length) {
        let want = st.enemyHeld && st.built ? 1 : 0;
        if (st.built && !st.enemyHeld) {
          const friendNear = Math.hypot(p.x - st.x, p.z - st.z) < 9 || G.soldiers.some((s) => s.alive && Math.hypot(s.pos.x - st.x, s.pos.z - st.z) < 7);
          const foeNear = G.enemies.some((e) => e.alive && Math.hypot(e.pos.x - st.x, e.pos.z - st.z) < 12);
          want = friendNear && !foeNear ? 1 : 0;
        }
        st.doorOpen += (want - st.doorOpen) * Math.min(1, dt * 2.5);
        st.doors[0].rotation.y = st.doorOpen * 1.5;
        st.doors[1].rotation.y = -st.doorOpen * 1.5;
      }
      if (!st.destroyed && st.tier === 2 && Math.random() < dt * 3) G.fx.smoke(st.x + rand(-1, 1), st.top - 0.5, st.z + rand(-1, 1), 1.2);
      for (const e of st.emitters) {
        if (e.kind === 'smoke' && Math.random() < dt * 4) G.fx.smoke(e.x, e.y, e.z, 0.7);
        if (e.kind === 'forge' && Math.random() < dt * 20) G.fx.fire(e.x, e.y, e.z, 0.6);
        if (e.kind === 'fire') G.fx.fire(e.x, e.y, e.z, 0.7);
      }
    }
  }
}

// ---------------- mesh builders ----------------
function localToWorld(st: Structure, lx: number, ly: number, lz: number) {
  const a = -st.rot * Math.PI / 2;
  const c = Math.cos(a), s = Math.sin(a);
  return { x: st.x + lx * c + lz * s, y: st.baseY + ly, z: st.z - lx * s + lz * c };
}

function buildBody(st: Structure, tier: number): THREE.Object3D {
  const mb = new MB();
  const L = st.def.w * CELL, D = st.def.d * CELL;
  const stone = tier > 0 ? M.stoneDark : M.ishigaki;
  const lvl = st.level;
  const H = st.def.height;
  const extraBanner: THREE.Mesh[] = [];
  switch (st.def.key) {
    case 'wall': {
      mb.add(stone, box(L, H + 1, 1.7), 0, (H - 1) / 2, 0);
      mb.add(stone, box(L + 0.1, 1.4, 2.1), 0, -0.1, 0);
      mb.add(M.kuro, box(L, 0.3, 2.0), 0, H - 0.1, 0);
      mb.add(stone, box(L + 0.02, 0.25, 1.9), 0, H * 0.45, 0);
      const n = 5;
      for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
        const r = hash2(st.id * 31 + i, side);
        if (tier >= 1 && r < 0.3 * tier) continue;
        const x = -L / 2 + (i + 0.5) * (L / n);
        // plaster parapet (dobei) with a tile cap and a square loophole
        const ph = 1.0 + 0.15 * lvl, tilt = tier ? (r - 0.5) * 0.15 : 0;
        mb.add(tier ? M.stoneDark : M.plaster, box(L / n + 0.02, ph, 0.3, 3), x, H + ph / 2, side * 0.85, 0, 0, tilt);
        mb.add(M.roof, box(L / n + 0.05, 0.12, 0.62), x, H + ph + 0.06, side * 0.85, side * 0.25, 0, tilt);
        mb.add(M.kuro, box(0.26, 0.26, 0.34), x, H + ph * 0.55, side * 0.85, 0, 0, Math.PI / 4);
        if (lvl >= 3) mb.add(M.iron, new THREE.ConeGeometry(0.06, 0.35, 4), x, H + ph + 0.3, side * 0.85);
      }
      if (lvl >= 2) for (const sx of [-1, 1]) for (const sz of [-1, 1]) mb.add(stone, box(0.7, H * 0.65, 0.7), sx * (L / 2 - 0.4), H * 0.3, sz * 1.1, sz * 0.08, 0, 0);
      if (tier === 2) for (let i = 0; i < 6; i++) mb.add(M.rubble, new THREE.DodecahedronGeometry(0.35 + hash2(st.id, i) * 0.4, 0), (hash2(i, st.id) - 0.5) * L, 0.2, (i % 2 ? 1 : -1) * 1.3);
      break;
    }
    case 'palisade': {
      const n = Math.round(L / 0.44);
      for (let i = 0; i < n; i++) {
        if (tier >= 1 && hash2(st.id * 7 + i, 3) < 0.18 * tier) continue;
        const h = H + (hash2(i, st.id) - 0.5) * 0.6;
        const x = -L / 2 + (i + 0.5) * (L / n);
        const tilt = (hash2(i, 9) - 0.5) * 0.06 + (tier === 2 ? (hash2(i, 4) - 0.5) * 0.3 : 0);
        mb.add(M.wood, new THREE.CylinderGeometry(0.2, 0.23, h, 6), x, h / 2 - 0.3, 0, tilt, 0, tilt);
        mb.add(M.wood, new THREE.ConeGeometry(0.2, 0.55, 6), x, h - 0.03, 0, tilt, 0, tilt);
      }
      mb.add(M.woodDark, box(L, 0.22, 0.16), 0, 1.1, -0.3);
      mb.add(M.woodDark, box(L, 0.22, 0.16), 0, 2.5, -0.3);
      if (lvl >= 2) for (let i = 0; i < 6; i++) mb.add(M.wood, new THREE.CylinderGeometry(0.06, 0.12, 2, 5), -L / 2 + (i + 0.5) * (L / 6), 0.8, 0.9, 0.9, 0, 0);
      if (lvl >= 3) { mb.add(M.iron, box(L, 0.15, 0.5), 0, 0.6, 0); mb.add(M.iron, box(L, 0.15, 0.5), 0, 3, 0); }
      break;
    }
    case 'gate': {
      for (const sx of [-1, 1]) {
        mb.add(stone, box(1.4, H + 1.6, 2.4), sx * 2.3, (H - 1.6) / 2 + 0.8, 0);
        mb.add(stone, box(1.6, 0.6, 2.6), sx * 2.3, H + 0.9, 0);
        mb.add(stone, box(0.8, 1.1, 0.4), sx * 2.3, H + 1.7, 1.0);
        mb.add(stone, box(0.8, 1.1, 0.4), sx * 2.3, H + 1.7, -1.0);
      }
      mb.add(M.kuro, box(3.4, 1.6, 2.2), 0, H - 0.4, 0);
      mb.add(M.plaster, box(6.6, 1.5, 2.4, 3), 0, H + 1.15, 0);
      mb.add(M.roof, prism(3.8, 1.4, 7.6), 0, H + 1.9, 0, 0, Math.PI / 2, 0);
      for (const sx of [-1, 1]) mb.add(M.gold, new THREE.ConeGeometry(0.18, 0.5, 6), sx * 3.5, H + 3.3, 0, 0, 0, sx * -0.5);
      mb.add(M.lacquer, box(3.3, 0.16, 0.16), 0, H - 1.25, 0.9);
      if (lvl >= 2) for (let i = 0; i < 7; i++) mb.add(M.iron, box(0.07, 1.0, 0.07), -1.5 + i * 0.5, H - 1.7, 0.95);
      const ban = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.6), M.banner);
      ban.position.set(0, H - 2.4, 1.25); ban.castShadow = true;
      extraBanner.push(ban);
      st.doors = [];
      const doorH = H - 1.3;
      for (const sx of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * 1.62, 0, -0.2);
        const dm = new MB();
        dm.add(M.kuro, box(1.6, doorH, 0.3, 2), -sx * 0.8, doorH / 2, 0);
        for (const y of [0.8, doorH / 2, doorH - 0.8]) dm.add(M.iron, box(1.62, 0.16, 0.36), -sx * 0.8, y, 0);
        for (let i = 0; i < 4; i++) dm.add(M.iron, new THREE.SphereGeometry(0.06, 5, 4), -sx * (0.25 + i * 0.4), doorH / 2, 0.2);
        const dmesh = dm.build();
        pivot.add(dmesh);
        st.doors.push(pivot);
      }
      if (lvl >= 3) mb.add(M.iron, box(3.4, 0.5, 0.3), 0, H - 1.4, -1.0);
      break;
    }
    case 'tower': {
      const S = 4;
      mb.add(stone, box(S, H + 1, S), 0, (H - 1) / 2, 0);
      mb.add(stone, box(S + 0.4, 1.4, S + 0.4), 0, -0.1, 0);
      mb.add(stone, box(S + 0.3, 0.4, S + 0.3), 0, H - 0.1, 0);
      mb.add(stone, box(S + 0.1, 0.3, S + 0.1), 0, H * 0.5, 0);
      for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) {
        const t = -S / 2 + 0.5 + i * ((S - 1) / 3);
        if (!(tier >= 1 && hash2(st.id + i, sx) < 0.25 * tier)) mb.add(M.plaster, box(1.05, 1.0, 0.3, 3), t, H + 0.5, sx * (S / 2 + 0.05));
        if (!(tier >= 1 && hash2(st.id + i, sx + 5) < 0.25 * tier)) mb.add(M.plaster, box(0.3, 1.0, 1.05, 3), sx * (S / 2 + 0.05), H + 0.5, t);
      }
      for (const f of [0, 1, 2, 3]) {
        const a = f * Math.PI / 2;
        mb.add(M.kuro, box(0.5, 0.5, 0.05), Math.sin(a) * (S / 2 + 0.01), H * 0.62, Math.cos(a) * (S / 2 + 0.01), 0, a, Math.PI / 4);
      }
      const rh = 2.4 + lvl * 0.3;
      if (tier < 2) {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) mb.add(M.kuro, box(0.26, rh, 0.26), sx * 1.6, H + rh / 2, sz * 1.6);
        for (const sx of [-1, 1]) { mb.add(M.plaster, box(3.4, 0.5, 0.12, 3), 0, H + rh - 0.25, sx * 1.6); mb.add(M.plaster, box(0.12, 0.5, 3.4, 3), sx * 1.6, H + rh - 0.25, 0); }
        mb.add(M.roof, new THREE.ConeGeometry(3.9, 1.6 + lvl * 0.25, 4), 0, H + rh + 0.8 + lvl * 0.12, 0, tier ? 0.12 : 0, Math.PI / 4, 0);
        mb.add(M.roof, new THREE.CylinderGeometry(3.8, 4.1, 0.16, 4), 0, H + rh + 0.02, 0, tier ? 0.12 : 0, Math.PI / 4, 0);
        mb.add(M.gold, new THREE.ConeGeometry(0.16, 0.5, 6), 0, H + rh + 1.8 + lvl * 0.25, 0);
        mb.add(M.kuro, new THREE.CylinderGeometry(0.05, 0.05, 2.2, 5), 0, H + rh + 3 + lvl * 0.3, 0);
        const ban = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.7), M.banner);
        ban.position.set(0.62, H + rh + 3.6 + lvl * 0.3, 0); ban.castShadow = true;
        extraBanner.push(ban);
      }
      st.emitters.push({ ...localToWorld(st, 1.3, H + 0.6, 1.3), kind: 'fire' });
      mb.add(M.iron, new THREE.CylinderGeometry(0.25, 0.15, 0.4, 6), 1.3, H + 0.25, 1.3);
      break;
    }
    case 'barracks': {
      mb.add(stone, box(L, 1.6, D), 0, 0.6, 0);
      mb.add(M.wood, box(L - 0.4, 2.6, D - 0.4, 2), 0, 2.7, 0);
      for (const x of [-L / 2 + 0.3, 0, L / 2 - 0.3]) for (const z of [-D / 2 + 0.25, D / 2 - 0.25]) mb.add(M.woodDark, box(0.3, 2.6, 0.3), x, 2.7, z);
      mb.add(M.woodDark, box(L - 0.3, 0.25, D - 0.3), 0, 4.0, 0);
      mb.add(tier ? M.thatch : M.roof, prism(D + 0.8, 2.6, L + 0.6), 0, 4.0, 0, 0, Math.PI / 2, tier === 2 ? 0.06 : 0);
      mb.add(M.woodDark, box(1.4, 2.2, 0.1), 0, 1.4, D / 2 + 0.02);
      for (const x of [-2.5, 2.5]) mb.add(M.iron, box(0.9, 0.6, 0.06), x, 2.8, D / 2 - 0.15);
      if (lvl >= 2) mb.add(stone, box(0.9, 3, 0.9), L / 2 - 1.4, 5.5, -0.6);
      for (let i = 0; i < lvl + 1; i++) mb.add(M.woodDark, box(0.2, 1.4, 0.8), -L / 2 - 0.4, 0.7, -1.2 + i * 0.9, 0, 0, 0.25);
      const ban = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.0), M.banner);
      ban.position.set(-1.6, 2.6, D / 2 + 0.05); extraBanner.push(ban);
      break;
    }
    case 'blacksmith': {
      mb.add(stone, box(L - 1, 3, D - 1), 0, 1.3, -0.4);
      mb.add(M.roof, prism(D, 1.8, L), 0, 2.8, -0.4, 0, Math.PI / 2, 0);
      mb.add(stone, box(1, 3 + lvl * 0.6, 1), L / 2 - 1.2, 3.2, -1.4);
      mb.add(stone, box(1.6, 1, 1.2), -1, 0.5, D / 2 - 1.1);
      mb.add(M.ember, box(1.1, 0.25, 0.8), -1, 1.05, D / 2 - 1.1);
      mb.add(M.iron, box(0.7, 0.5, 0.35), 1.4, 0.75, D / 2 - 0.9);
      mb.add(M.woodDark, new THREE.CylinderGeometry(0.3, 0.35, 0.5, 8), 1.4, 0.25, D / 2 - 0.9);
      mb.add(M.woodDark, box(0.15, 1.8, 1.4), L / 2 - 0.3, 0.9, D / 2 - 1.2);
      st.emitters.push({ ...localToWorld(st, L / 2 - 1.2, 4.8 + lvl * 0.6, -1.4), kind: 'smoke' });
      st.emitters.push({ ...localToWorld(st, -1, 1.2, D / 2 - 1.1), kind: 'forge' });
      break;
    }
    case 'storehouse': {
      mb.add(M.wood, box(L - 0.8, 3.2, D - 0.8, 2), 0, 1.5, 0);
      mb.add(M.woodDark, box(L - 0.6, 0.6, D - 0.6), 0, 0.2, 0);
      mb.add(M.roof, prism(D, 1.8, L), 0, 3.1, 0, 0, Math.PI / 2, 0);
      mb.add(M.woodDark, box(1.6, 2.2, 0.1), 0, 1.1, D / 2 - 0.35);
      for (let i = 0; i < 3 + lvl; i++) {
        const a = i * 1.7;
        mb.add(M.woodDark, new THREE.CylinderGeometry(0.35, 0.35, 0.8, 8), Math.cos(a) * 0.3 + L / 2 - 0.1, 0.4, -1.8 + i * 0.7);
      }
      mb.add(M.wood, box(0.8, 0.8, 0.8, 1), -L / 2 + 0.1, 0.4, 1.5);
      mb.add(M.wood, box(0.8, 0.8, 0.8, 1), -L / 2 + 0.1, 1.2, 1.4, 0, 0.3, 0);
      break;
    }
    case 'healing': {
      mb.add(stone, new THREE.CylinderGeometry(2.4, 2.7, 3.4, 10), 0, 1.5, 0);
      mb.add(M.roof, new THREE.ConeGeometry(3.0, 2.2 + lvl * 0.3, 10), 0, 4.3, 0);
      mb.add(M.woodDark, box(1.2, 2.2, 0.2), 0, 1.1, 2.55);
      for (let i = 0; i < 5; i++) {
        const a = -0.9 + i * 0.45;
        mb.add(M.bone, new THREE.CylinderGeometry(0.05, 0.05, 0.3, 5), Math.sin(a) * 2.9, 0.15, Math.cos(a) * 2.9);
        mb.add(M.flame, new THREE.SphereGeometry(0.05, 4, 3), Math.sin(a) * 2.9, 0.36, Math.cos(a) * 2.9);
      }
      mb.add(M.thatch, box(0.4, 0.8, 0.2), 1.6, 2.2, 1.9, 0, 0.6, 0);
      break;
    }
    case 'training': {
      for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {
        const edge = i === 0 || k === 0 || i === 3 || k === 3;
        if (!edge || (k === 3 && (i === 1 || i === 2))) continue;
        mb.add(M.woodDark, box(0.2, 1.2, 0.2), -L / 2 + 0.4 + i * ((L - 0.8) / 3), 0.6, -D / 2 + 0.4 + k * ((D - 0.8) / 3));
      }
      for (const z of [-D / 2 + 0.4, D / 2 - 0.4]) mb.add(M.wood, box(L - 0.6, 0.12, 0.1), 0, 1.0, z);
      for (const x of [-L / 2 + 0.4, L / 2 - 0.4]) mb.add(M.wood, box(0.1, 0.12, D - 0.6), x, 1.0, 0);
      for (let i = 0; i < 2 + lvl; i++) {
        const x = -2 + i * 1.6, z = -1;
        mb.add(M.woodDark, box(0.15, 1.8, 0.15), x, 0.9, z);
        mb.add(M.woodDark, box(1.0, 0.12, 0.12), x, 1.4, z);
        mb.add(M.thatch, new THREE.CylinderGeometry(0.28, 0.25, 0.8, 7), x, 1.5, z);
        mb.add(M.thatch, new THREE.SphereGeometry(0.2, 6, 5), x, 2.1, z);
      }
      mb.add(M.woodDark, box(2.2, 1.4, 0.15), 1.5, 0.7, 2.2);
      for (let i = 0; i < 4; i++) mb.add(M.wood, new THREE.CylinderGeometry(0.03, 0.03, 1.6, 4), 0.7 + i * 0.5, 0.9, 2.3, 0.15, 0, 0);
      break;
    }
    case 'stairs': {
      const steps = 10;
      const len = D;
      for (let i = 0; i < steps; i++) {
        const h = ((i + 1) / steps) * H;
        mb.add(stone, box(1.9, h, len / steps + 0.02), 0, h / 2 - 0.1, len / 2 - (i + 0.5) * (len / steps));
      }
      break;
    }
  }
  const grp = mb.build();
  for (const b of extraBanner) { grp.add(b); st.banner = b; }
  for (const d of st.doors) grp.add(d);
  return grp;
}

function buildRubble(st: Structure) {
  const mb = new MB();
  const L = st.wc * CELL, D = st.dc * CELL;
  const n = Math.round((L * D) / 2.2) + 4;
  const mat = st.def.wood ? M.woodDark : M.rubble;
  // rubble is built in local (unrotated) space using the rotated footprint, so undo group rotation
  for (let i = 0; i < n; i++) {
    const x = (hash2(st.id * 13 + i, 1) - 0.5) * L, z = (hash2(st.id * 17 + i, 2) - 0.5) * D;
    const sc = 0.4 + hash2(i, st.id) * 0.7;
    if (st.def.wood) mb.add(mat, new THREE.CylinderGeometry(0.18, 0.2, 1.5 + sc * 2, 5), x, 0.2, z, Math.PI / 2, hash2(i, 5) * 6, 0);
    else mb.add(mat, i % 3 ? new THREE.DodecahedronGeometry(sc, 0) : box(sc * 1.6, sc, sc * 1.1, 2), x, sc * 0.35, z, hash2(i, 7) * 3, hash2(i, 8) * 3, 0);
  }
  if (!st.def.wood && st.def.height > 4) {
    // a stump of the old wall still stands
    mb.add(M.rubble, box(L * 0.4, 1.4, Math.min(D, 1.7)), -L * 0.25, 0.7, 0);
  }
  const g = mb.build();
  g.rotation.y = st.rot * Math.PI / 2;
  return g;
}

function buildScaffold(st: Structure) {
  const mb = new MB();
  const L = st.def.w * CELL, D = st.def.d * CELL, H = st.def.height + 0.5;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mb.add(M.scaffold, box(0.14, H, 0.14), sx * (L / 2 + 0.3), H / 2, sz * (D / 2 + 0.3));
  for (let y = 1.2; y < H; y += 1.8) {
    for (const sz of [-1, 1]) mb.add(M.scaffold, box(L + 0.8, 0.1, 0.3), 0, y, sz * (D / 2 + 0.35));
    for (const sx of [-1, 1]) mb.add(M.scaffold, box(0.3, 0.1, D + 0.8), sx * (L / 2 + 0.35), y, 0);
  }
  return mb.build(true, false);
}

export function structureAtCell(i: number, j: number) {
  if (!inGrid(i, j)) return undefined;
  const id = G.nav.sid[j * N + i];
  return id >= 0 ? G.structures.get(id) : undefined;
}
export function structureAt(x: number, z: number) { return structureAtCell(cellOf(x), cellOf(z)); }
