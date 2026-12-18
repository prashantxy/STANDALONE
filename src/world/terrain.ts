import * as THREE from 'three';
import { fbm, noise2 } from '../core/noise';
import { clamp, lerp, smooth } from '../core/util';
import type { ClanKey } from './materials';

/** World spans -HALF..HALF on X and Z. */
export const HALF = 221;

export interface Region { id: string; name: string; sub: string; x: number; z: number; r: number }
export const REGIONS: Region[] = [
  { id: 'fortress', name: 'Takamine, the Last Stronghold', sub: 'Your clan\'s last castle', x: 0, z: 0, r: 42 },
  { id: 'village', name: 'Kiriyama Village', sub: 'Burned out, emptied, waiting', x: -115, z: 70, r: 34 },
  { id: 'forest', name: 'The Cedar Wood', sub: 'Timber, and whatever hunts in it', x: 105, z: -25, r: 52 },
  { id: 'camp', name: 'Kurenai War Camp', sub: 'Closer than anyone admitted', x: 120, z: 125, r: 30 },
  { id: 'quarry', name: 'Ishiba Quarry', sub: 'Stone for the walls. Iron in the deep cuts', x: -80, z: -95, r: 30 },
  { id: 'ruins', name: 'The Old Shrine', sub: 'Older than any castle in the valley', x: -150, z: -35, r: 28 },
  { id: 'pass', name: 'Okami Pass', sub: 'The only road through the northern range', x: 22, z: -150, r: 28 },
];

export const ROAD_LINES: [number, number][][] = [
  [[0, 34], [-20, 50], [-60, 62], [-115, 70]],
  [[-115, 70], [-140, 30], [-150, -35]],
  [[0, 34], [30, 52], [70, 95], [120, 125]],
  [[30, 52], [70, 20], [100, -20]],
  [[0, 34], [-38, 36], [-46, -20], [-62, -62], [-80, -95]],
  [[-80, -95], [-30, -118], [16, -138], [22, -200]],
];
export interface FortSite { id: number; name: string; clan: ClanKey; x: number; z: number; tier: number; ax: number; az: number; rot: number; gx: number; gz: number }
/** Nine rival castles. Each faces its gate toward the road anchor (ax, az). */
const SITES: [string, ClanKey, number, number, number, number, number][] = [
  ['Akagane Castle', 'kurenai', 142, 50, 1, 70, 20],
  ['Hiyama Castle', 'kurenai', 40, 152, 2, 70, 95],
  ['Tsurugi Castle', 'kurenai', 150, -62, 3, 100, -20],
  ['Aobayama Castle', 'aoba', -60, 146, 1, -60, 62],
  ['Kirigaoka Castle', 'aoba', -152, 118, 2, -115, 70],
  ['Shiranami Castle', 'aoba', -162, 14, 3, -140, 30],
  ['Yamigawa Castle', 'kageyama', -30, -84, 1, -62, -62],
  ['Tsukiyomi Castle', 'kageyama', 92, -108, 2, 100, -20],
  ['Kurokage Castle', 'kageyama', -150, -112, 3, -80, -95],
];
export const FORT_HALF = 16;
export const FORT_SITES: FortSite[] = SITES.map(([name, clan, x, z, tier, ax, az], i) => {
  const dx = ax - x, dz = az - z, l = Math.hypot(dx, dz);
  return { id: i + 1, name, clan, x, z, tier, ax, az, rot: Math.atan2(dx, dz), gx: x + (dx / l) * (FORT_HALF + 5), gz: z + (dz / l) * (FORT_HALF + 5) };
});
for (const f of FORT_SITES) ROAD_LINES.push([[f.ax, f.az], [f.gx, f.gz], [f.x, f.z]]);
/** Inside (or near) a rival castle's footprint. */
export function fortNear(x: number, z: number, pad = 0) {
  for (const f of FORT_SITES) if (Math.hypot(x - f.x, z - f.z) < FORT_HALF * 1.45 + pad) return f;
  return null;
}

const SEGS: number[][] = [];
for (const line of ROAD_LINES) for (let i = 0; i < line.length - 1; i++) SEGS.push([...line[i], ...line[i + 1]]);

export function roadDist(x: number, z: number) {
  let best = 1e9;
  for (const [ax, az, bx, bz] of SEGS) {
    const vx = bx - ax, vz = bz - az;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
    const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
    if (d < best) best = d;
  }
  return best;
}

const lowH = (x: number, z: number) => fbm(x * 0.006 + 11.3, z * 0.006 - 7.1, 2) * 16;
const baseH = (x: number, z: number) => fbm(x * 0.006 + 11.3, z * 0.006 - 7.1, 5) * 16 + fbm(x * 0.025 + 3, z * 0.025 + 9, 3) * 3;
const FORT_H = lowH(0, 0) + 7;

export const passCenterX = (z: number) => 20 + Math.sin(z * 0.03) * 6;

function plateau(h: number, x: number, z: number, cx: number, cz: number, r0: number, r1: number, target: number) {
  const t = 1 - smooth(r0, r1, Math.hypot(x - cx, z - cz));
  return lerp(h, target, t);
}

export function computeHeight(x: number, z: number) {
  let h = baseH(x, z);
  const ridge = (1 - Math.abs(noise2(x * 0.014 + 5, z * 0.014))) ** 2;
  // Northern range, with Wolfjaw Pass carved through it.
  const north = smooth(-105, -170, z);
  const passMask = Math.exp(-(((x - passCenterX(z)) / 11) ** 2));
  let mount = north * (34 + ridge * 44 + fbm(x * 0.04, z * 0.04, 3) * 6);
  mount *= 1 - 0.9 * passMask;
  h += mount;
  // Rim mountains enclose the playable land.
  const d = Math.max(Math.abs(x), Math.abs(z));
  let rim = smooth(172, 216, d) * (40 + ridge * 18);
  if (z < -120) rim *= 1 - 0.92 * passMask;
  h += rim;
  // Roads are smoother and slightly sunken.
  const rd = roadDist(x, z);
  const rm = 1 - smooth(2.5, 9, rd);
  h = lerp(h, lowH(x, z) + mount * 0.95 + rim * 0.95 - 0.3, rm * 0.75);
  // Settled ground.
  h = plateau(h, x, z, -115, 70, 20, 42, lowH(-115, 70));
  h = plateau(h, x, z, 120, 125, 18, 38, lowH(120, 125));
  h = plateau(h, x, z, -150, -35, 14, 34, lowH(-150, -35) - 1.2);
  // Rival castles sit on their own mounds.
  for (const f of FORT_SITES) h = plateau(h, x, z, f.x, f.z, 25, 44, lowH(f.x, f.z) + 2.5);
  // The stronghold sits on a raised mound.
  h = plateau(h, x, z, 0, 0, 40, 66, FORT_H);
  return h;
}

const SIZE = HALF * 2 + 1;
let H: Float32Array;
export function initHeights() {
  H = new Float32Array(SIZE * SIZE);
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) H[j * SIZE + i] = computeHeight(i - HALF, j - HALF);
}

export function heightAt(x: number, z: number) {
  const fx = clamp(x + HALF, 0, SIZE - 1.001), fz = clamp(z + HALF, 0, SIZE - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz);
  const tx = fx - i, tz = fz - j;
  const a = H[j * SIZE + i], b = H[j * SIZE + i + 1], c = H[(j + 1) * SIZE + i], d = H[(j + 1) * SIZE + i + 1];
  return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
}

export function slopeAt(x: number, z: number) {
  const e = 1;
  return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
}

export function regionAt(x: number, z: number): Region | null {
  for (const r of REGIONS) if (Math.hypot(x - r.x, z - r.z) < r.r) return r;
  return null;
}

export function buildTerrain(detail: { map: THREE.Texture; normal: THREE.Texture }) {
  const seg = HALF;
  const geo = new THREE.PlaneGeometry(HALF * 2, HALF * 2, seg * 2, seg * 2);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  // valley in early autumn: green grass, straw-gold patches, pale gravel in the castle courtyards
  const grass = new THREE.Color(0x56683a), dry = new THREE.Color(0x8a7a48), moss = new THREE.Color(0x3f5530);
  const dirt = new THREE.Color(0x6a5640), road = new THREE.Color(0x8c7c62), rock = new THREE.Color(0x77787a);
  const snow = new THREE.Color(0xd8dde2), ash = new THREE.Color(0x3a332c), court = new THREE.Color(0x9b9282);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, h);
    const n = fbm(x * 0.05, z * 0.05, 3);
    c.copy(grass).lerp(dry, smooth(-0.3, 0.6, n));
    c.lerp(moss, smooth(0.2, 0.7, fbm(x * 0.02 + 40, z * 0.02, 2)) * 0.7);
    c.lerp(dirt, smooth(0.35, 0.8, fbm(x * 0.09 + 7, z * 0.09, 2)) * 0.5);
    const rd = roadDist(x, z);
    c.lerp(road, (1 - smooth(1.5, 5, rd)) * 0.9);
    const sl = slopeAt(x, z);
    c.lerp(rock, smooth(0.45, 0.95, sl));
    c.lerp(tmp.copy(rock).multiplyScalar(0.8), smooth(25, 40, h - FORT_H) * 0.8);
    c.lerp(snow, smooth(52, 64, h) * (1 - smooth(0.9, 1.3, sl)));
    if (Math.hypot(x - 120, z - 125) < 34) c.lerp(ash, 0.75 * (1 - smooth(18, 34, Math.hypot(x - 120, z - 125))));
    if (Math.abs(x) < 29 && Math.abs(z) < 29) c.lerp(court, 0.75);
    for (const f of FORT_SITES) { const d = Math.hypot(x - f.x, z - f.z); if (d < FORT_HALF + 2) c.lerp(court, 0.8 * (1 - smooth(FORT_HALF - 2, FORT_HALF + 2, d))); }
    c.multiplyScalar(0.85 + 0.15 * noise2(x * 0.3, z * 0.3) + 0.08);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 110, uv.getY(i) * 110);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, map: detail.map, normalMap: detail.normal, normalScale: new THREE.Vector2(0.9, 0.9) });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
