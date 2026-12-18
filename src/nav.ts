import * as THREE from 'three';
import { G } from './state';
import { heightAt, slopeAt } from './world/terrain';

/** Navigation grid: 2-unit cells covering the world. */
export const CELL = 2;
export const ORIGIN = -221;
export const N = 221;
export const cellOf = (v: number) => Math.floor((v - ORIGIN) / CELL);
export const cellCenter = (i: number) => ORIGIN + CELL * (i + 0.5);
export const inGrid = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N;
export const idxOf = (x: number, z: number) => {
  const i = cellOf(x), j = cellOf(z);
  return inGrid(i, j) ? j * N + i : -1;
};
export type Faction = 'player' | 'enemy';
export const STEP = 0.65;

export class Nav {
  /** 1 = prop/obstacle, 2 = too steep. */
  block = new Uint8Array(N * N);
  /** Height of static obstacles, used for camera collision. */
  blockTop = new Float32Array(N * N);
  /** Ceiling (camera can't go above inside the keep hall). */
  ceil = new Float32Array(N * N);
  noBuild = new Uint8Array(N * N);
  /** Structure id per cell, -1 when empty. */
  sid = new Int32Array(N * N).fill(-1);

  init() {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (slopeAt(cellCenter(i), cellCenter(j)) > 1.05) this.block[j * N + i] = 2;
    }
  }
  blockCircle(x: number, z: number, r: number, top: number) {
    for (let j = cellOf(z - r); j <= cellOf(z + r); j++) for (let i = cellOf(x - r); i <= cellOf(x + r); i++) {
      if (!inGrid(i, j)) continue;
      if (Math.hypot(cellCenter(i) - x, cellCenter(j) - z) <= r + 0.6) this.markBlock(i, j, top);
    }
  }
  blockRect(x0: number, z0: number, x1: number, z1: number, top: number) {
    for (let j = cellOf(z0); j <= cellOf(z1 - 0.01); j++) for (let i = cellOf(x0); i <= cellOf(x1 - 0.01); i++) {
      if (inGrid(i, j)) this.markBlock(i, j, top);
    }
  }
  markBlock(i: number, j: number, top: number) {
    const k = j * N + i;
    this.block[k] = 1;
    this.blockTop[k] = Math.max(this.blockTop[k], top);
  }
}

/** Height of the walkable surface at (x,z) for a faction. */
export function floorAt(x: number, z: number, f: Faction) {
  let h = heightAt(x, z);
  const k = idxOf(x, z);
  if (k < 0) return h;
  const id = G.nav.sid[k];
  if (id >= 0) {
    const s = G.structures.get(id);
    if (s && s.solidFor(f)) h = Math.max(h, s.floorAt(x, z));
  }
  return h;
}

/** Can an entity with feet at y stand at (x,z)? */
export function canStand(x: number, z: number, y: number, f: Faction, edge = false) {
  const k = idxOf(x, z);
  if (k < 0) return false;
  // steep ground only blocks the body's centre, so narrow passes stay walkable
  if (G.nav.block[k] === 1 || (G.nav.block[k] === 2 && !edge)) return false;
  return floorAt(x, z, f) <= y + STEP;
}

const OFFS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
function fits(x: number, z: number, y: number, f: Faction, r: number) {
  for (const [ox, oz] of OFFS) if (!canStand(x + ox * r, z + oz * r, y, f, ox !== 0 || oz !== 0)) return false;
  return true;
}

/** Slide-move on XZ. Returns true if any movement happened. */
export function moveXZ(p: THREE.Vector3, dx: number, dz: number, f: Faction, r = 0.4) {
  if (dx === 0 && dz === 0) return false;
  if (fits(p.x + dx, p.z + dz, p.y, f, r)) { p.x += dx; p.z += dz; return true; }
  if (dx !== 0 && fits(p.x + dx, p.z, p.y, f, r)) { p.x += dx; return true; }
  if (dz !== 0 && fits(p.x, p.z + dz, p.y, f, r)) { p.z += dz; return true; }
  return false;
}

/** If an entity ends up inside something solid (e.g. a wall finished on top of it), push it out. */
export function unstick(p: THREE.Vector3, f: Faction) {
  if (fits(p.x, p.z, p.y, f, 0.3)) return;
  for (let rad = 1; rad < 14; rad += 1) for (let a = 0; a < 12; a++) {
    const x = p.x + Math.cos(a / 12 * Math.PI * 2) * rad, z = p.z + Math.sin(a / 12 * Math.PI * 2) * rad;
    const y = floorAt(x, z, f);
    if (fits(x, z, y, f, 0.3)) { p.set(x, y, z); return; }
  }
}

/** True if no solid structure or obstacle sits on the line between two points (grid walk). */
export function lineClear(ax: number, az: number, bx: number, bz: number, f: Faction) {
  const d = Math.hypot(bx - ax, bz - az);
  const n = Math.ceil(d / 1);
  for (let s = 1; s < n; s++) {
    const t = s / n;
    const k = idxOf(ax + (bx - ax) * t, az + (bz - az) * t);
    if (k < 0) return false;
    if (G.nav.block[k] === 1) return false;
    const id = G.nav.sid[k];
    if (id >= 0) { const st = G.structures.get(id); if (st && st.solidFor(f) && st.def.key !== 'stairs') return false; }
  }
  return true;
}

// ---------- binary heap on (cell, priority) ----------
class Heap {
  ids = new Int32Array(N * N * 2);
  pr = new Float32Array(N * N * 2);
  n = 0;
  clear() { this.n = 0; }
  push(id: number, p: number) {
    let i = this.n++;
    this.ids[i] = id; this.pr[i] = p;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (this.pr[par] <= this.pr[i]) break;
      this.swap(i, par); i = par;
    }
  }
  pop() {
    const top = this.ids[0];
    this.n--;
    if (this.n > 0) {
      this.ids[0] = this.ids[this.n]; this.pr[0] = this.pr[this.n];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.n && this.pr[l] < this.pr[m]) m = l;
        if (r < this.n && this.pr[r] < this.pr[m]) m = r;
        if (m === i) break;
        this.swap(i, m); i = m;
      }
    }
    return top;
  }
  swap(a: number, b: number) {
    const ti = this.ids[a]; this.ids[a] = this.ids[b]; this.ids[b] = ti;
    const tp = this.pr[a]; this.pr[a] = this.pr[b]; this.pr[b] = tp;
  }
}
const heap = new Heap();
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

/**
 * Flow field toward the Heartstone. Structures are not walls to the field: they are expensive cells,
 * costed by their remaining health. Enemies therefore pick the cheapest breach: a damaged wall,
 * an open gap, or a gate, and attack whatever structure lies on their route.
 */
export class Flow {
  dist = new Float32Array(N * N);
  dirty = true;
  lastCompute = -99;
  constructor(public mode: 'ground' | 'climber') {}

  cost(k: number) {
    const b = G.nav.block[k];
    if (b) return Infinity;
    const id = G.nav.sid[k];
    if (id >= 0) {
      const s = G.structures.get(id);
      if (s && s.solidFor('enemy')) {
        if (s.def.key === 'stairs') return 2;
        if (this.mode === 'climber' && (s.def.key === 'wall' || s.def.key === 'palisade')) return 6;
        return 1 + s.hp / 30;
      }
    }
    return 1;
  }

  compute(goalX: number, goalZ: number, r: number) {
    this.dist.fill(Infinity);
    heap.clear();
    for (let j = cellOf(goalZ - r); j <= cellOf(goalZ + r); j++) for (let i = cellOf(goalX - r); i <= cellOf(goalX + r); i++) {
      if (!inGrid(i, j) || Math.hypot(cellCenter(i) - goalX, cellCenter(j) - goalZ) > r) continue;
      const k = j * N + i;
      if (G.nav.block[k]) continue;
      this.dist[k] = 0; heap.push(k, 0);
    }
    while (heap.n > 0) {
      const k = heap.pop();
      const d = this.dist[k];
      const i = k % N, j = (k / N) | 0;
      for (const [di, dj, w] of NB) {
        const ni = i + di, nj = j + dj;
        if (!inGrid(ni, nj)) continue;
        const nk = nj * N + ni;
        if (di && dj && (G.nav.block[j * N + ni] || G.nav.block[nj * N + i])) continue;
        const c = this.cost(nk);
        if (c === Infinity) continue;
        const nd = d + c * w;
        if (nd < this.dist[nk]) { this.dist[nk] = nd; heap.push(nk, nd); }
      }
    }
    this.dirty = false;
  }

  /** Best neighbouring cell index from k, or -1. */
  next(k: number) {
    const i = k % N, j = (k / N) | 0;
    let best = -1, bd = this.dist[k];
    for (const [di, dj] of NB) {
      const ni = i + di, nj = j + dj;
      if (!inGrid(ni, nj)) continue;
      const nk = nj * N + ni;
      if (di && dj) {
        // no diagonal corner cutting past obstacles or structures
        const a = j * N + ni, b = nj * N + i;
        if (G.nav.block[a] || G.nav.block[b] || G.nav.sid[a] >= 0 || G.nav.sid[b] >= 0) continue;
      }
      if (this.dist[nk] < bd) { bd = this.dist[nk]; best = nk; }
    }
    return best;
  }
}

// ---------- A* for chasing, soldiers, patrols ----------
const gScore = new Float32Array(N * N);
const came = new Int32Array(N * N);
const stamp = new Uint32Array(N * N);
const closed = new Uint32Array(N * N);
let gen = 1;

export function passable(k: number, f: Faction) {
  if (G.nav.block[k]) return false;
  const id = G.nav.sid[k];
  if (id >= 0) {
    const s = G.structures.get(id);
    if (s && s.solidFor(f) && s.def.key !== 'stairs') return false;
  }
  return true;
}

export function astar(sx: number, sz: number, gx: number, gz: number, f: Faction, maxIter = 3500): number[] | null {
  let s = idxOf(sx, sz), g = idxOf(gx, gz);
  if (s < 0 || g < 0) return null;
  if (!passable(g, f)) g = nearestPassable(g, f);
  if (g < 0) return null;
  gen++;
  heap.clear();
  const gi = g % N, gj = (g / N) | 0;
  const hfn = (k: number) => { const di = Math.abs((k % N) - gi), dj = Math.abs(((k / N) | 0) - gj); return Math.max(di, dj) + 0.414 * Math.min(di, dj); };
  stamp[s] = gen; gScore[s] = 0; came[s] = -1;
  heap.push(s, hfn(s));
  let iter = 0, bestK = s, bestH = hfn(s);
  while (heap.n > 0 && iter++ < maxIter) {
    const k = heap.pop();
    if (closed[k] === gen) continue;
    closed[k] = gen;
    if (k === g) { bestK = k; break; }
    const hk = hfn(k);
    if (hk < bestH) { bestH = hk; bestK = k; }
    const i = k % N, j = (k / N) | 0;
    for (const [di, dj, w] of NB) {
      const ni = i + di, nj = j + dj;
      if (!inGrid(ni, nj)) continue;
      const nk = nj * N + ni;
      if (closed[nk] === gen || !passable(nk, f)) continue;
      if (di && dj && (!passable(j * N + ni, f) || !passable(nj * N + i, f))) continue;
      const ng = gScore[k] + w;
      if (stamp[nk] !== gen || ng < gScore[nk]) {
        stamp[nk] = gen; gScore[nk] = ng; came[nk] = k;
        heap.push(nk, ng + hfn(nk));
      }
    }
  }
  // If the goal was not reached, path to the closest explored cell (never stand still).
  const path: number[] = [];
  let k = bestK;
  while (k !== -1 && k !== undefined) { path.push(k); if (k === s) break; k = came[k]; }
  path.reverse();
  return path.length ? path : null;
}

function nearestPassable(k: number, f: Faction) {
  const i0 = k % N, j0 = (k / N) | 0;
  for (let r = 1; r < 8; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
    const i = i0 + di, j = j0 + dj;
    if (inGrid(i, j) && passable(j * N + i, f)) return j * N + i;
  }
  return -1;
}

export const cellX = (k: number) => cellCenter(k % N);
export const cellZ = (k: number) => cellCenter((k / N) | 0);
