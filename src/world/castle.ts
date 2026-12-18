import * as THREE from 'three';
import { G } from '../state';
import { MB, box, prism } from './builder';
import { M, ClanKey } from './materials';
import { FortSite, FORT_HALF, heightAt } from './terrain';
import { mulberry32 } from '../core/util';

/** Square hipped roof: a 4-sided cone turned to sit square, flattened into a flared eave. */
function hipRoof(mb: MB, w: number, h: number, y: number, x = 0, z = 0) {
  const r = (w / 2) * Math.SQRT2;
  mb.add(M.roof, new THREE.ConeGeometry(r, h, 4, 1), x, y + h / 2, z, 0, Math.PI / 4, 0);
  // flared eave lip, slightly wider and thin
  mb.add(M.roof, new THREE.CylinderGeometry(r * 0.98, r * 1.08, 0.18, 4, 1), x, y + 0.05, z, 0, Math.PI / 4, 0);
  mb.add(M.plaster, new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.06, 4, 1), x, y - 0.06, z, 0, Math.PI / 4, 0);
}

/** One storey of white plaster with black timber at the corners and a dark base band. */
function storey(mb: MB, w: number, h: number, y: number, windows = 0, lit = false) {
  mb.add(M.plaster, box(w, h, w, 3), 0, y + h / 2, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mb.add(M.kuro, box(0.3, h, 0.3), sx * (w / 2 - 0.1), y + h / 2, sz * (w / 2 - 0.1));
  mb.add(M.kuro, box(w + 0.08, 0.5, w + 0.08), 0, y + 0.25, 0);
  for (let i = 0; i < windows; i++) {
    const t = (i + 0.5) / windows - 0.5;
    for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const px = nx ? (nx * w) / 2 : t * w * 0.8, pz = nz ? (nz * w) / 2 : t * w * 0.8;
      mb.add(lit ? M.lanternLit : M.kuro, box(nx ? 0.06 : 0.55, 0.7, nz ? 0.06 : 0.55), px * 1.01, y + h * 0.58, pz * 1.01);
    }
  }
}

export function stoneLantern(mb: MB, x: number, z: number, y: number, s = 1) {
  mb.add(M.stoneDark, new THREE.CylinderGeometry(0.45 * s, 0.55 * s, 0.25 * s, 6), x, y + 0.12 * s, z);
  mb.add(M.stoneDark, new THREE.CylinderGeometry(0.14 * s, 0.18 * s, 1.0 * s, 8), x, y + 0.75 * s, z);
  mb.add(M.stoneDark, new THREE.CylinderGeometry(0.42 * s, 0.32 * s, 0.18 * s, 6), x, y + 1.33 * s, z);
  mb.add(M.stoneDark, box(0.5 * s, 0.45 * s, 0.5 * s, 1), x, y + 1.65 * s, z);
  mb.add(M.lanternLit, box(0.3 * s, 0.28 * s, 0.52 * s, 1), x, y + 1.65 * s, z);
  mb.add(M.lanternLit, box(0.52 * s, 0.28 * s, 0.3 * s, 1), x, y + 1.65 * s, z);
  mb.add(M.stoneDark, new THREE.ConeGeometry(0.62 * s, 0.45 * s, 6), x, y + 2.1 * s, z);
  mb.add(M.stoneDark, new THREE.SphereGeometry(0.1 * s, 6, 5), x, y + 2.38 * s, z);
}

/** Cherry tree: leaning trunk, a few limbs, clouds of blossom. */
export function sakura(mb: MB, x: number, z: number, y: number, seed: number, s = 1) {
  const r = mulberry32(seed);
  const lean = (r() - 0.5) * 0.4;
  mb.add(M.bark, new THREE.CylinderGeometry(0.16 * s, 0.32 * s, 2.6 * s, 7), x, y + 1.3 * s, z, 0, 0, lean);
  const tx = x - Math.sin(lean) * 2.4 * s, ty = y + 2.5 * s;
  for (let i = 0; i < 4; i++) {
    const a = r() * Math.PI * 2, l = (1.4 + r()) * s;
    mb.add(M.bark, new THREE.CylinderGeometry(0.06 * s, 0.12 * s, l, 5), tx + Math.cos(a) * l * 0.4, ty + l * 0.3, z + Math.sin(a) * l * 0.4, Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
  }
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2, d = r() * 1.8 * s;
    const c = (1.0 + r() * 0.8) * s;
    mb.add(M.sakura, new THREE.IcosahedronGeometry(c, 1), tx + Math.cos(a) * d, ty + 0.9 * s + r() * 1.3 * s, z + Math.sin(a) * d, r(), r(), r(), 1, 0.7, 1);
  }
}

export interface CastleParts { root: THREE.Group; banners: THREE.Mesh[]; flagMat: (clan: ClanKey) => void }

/**
 * Build one rival castle at a site. Gate faces local +Z, rotated to the road.
 * Walls, towers and the keep are solid; the courtyard is open to walk and fight in.
 */
export function buildCastle(f: FortSite): CastleParts {
  const S = FORT_HALF;
  const base = heightAt(f.x, f.z);
  const root = new THREE.Group();
  root.position.set(f.x, base, f.z);
  root.rotation.y = f.rot;
  const mb = new MB();
  const c = Math.cos(f.rot), sn = Math.sin(f.rot);
  const toW = (lx: number, lz: number): [number, number] => [f.x + lx * c + lz * sn, f.z - lx * sn + lz * c];
  const blockLine = (ax: number, az: number, bx: number, bz: number, r: number, top: number) => {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 1.2));
    for (let i = 0; i <= n; i++) { const [x, z] = toW(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n); G.nav.blockCircle(x, z, r, base + top); }
  };

  // ---- curtain walls: battered stone base, plaster parapet, tile cap ----
  const wall = (ax: number, az: number, bx: number, bz: number) => {
    const L = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2, ry = Math.atan2(bz - az, bx - ax);
    mb.add(M.ishigaki, box(L, 1.1, 3.0, 3), mx, 0.55, mz, 0, -ry, 0);
    mb.add(M.ishigaki, box(L, 1.0, 2.5, 3), mx, 1.55, mz, 0, -ry, 0);
    mb.add(M.ishigaki, box(L, 0.8, 2.1, 3), mx, 2.45, mz, 0, -ry, 0);
    mb.add(M.kuro, box(L, 0.35, 0.55, 3), mx, 3.0, mz, 0, -ry, 0);
    mb.add(M.plaster, box(L, 1.6, 0.45, 3), mx, 3.95, mz, 0, -ry, 0);
    const roof = prism(1.4, 0.5, L);
    mb.add(M.roof, roof, mx, 4.72, mz, 0, -ry + Math.PI / 2, 0);
    // arrow slits along the outer face
    const nx = -Math.sin(ry) * 0, n = Math.floor(L / 2.6);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      const ox = Math.sign(px) * (Math.abs(px) > S - 1 ? 0.24 : 0), oz = Math.sign(pz) * (Math.abs(pz) > S - 1 ? 0.24 : 0);
      mb.add(M.kuro, box(0.32, 0.32, 0.32, 1), px + ox + nx, 4.0, pz + oz, 0, Math.PI / 4 - ry, 0);
    }
    blockLine(ax, az, bx, bz, 1.2, 5);
  };
  const G0 = 3.6; // half gate width
  wall(-S, -S, S, -S);
  wall(-S, -S, -S, S);
  wall(S, -S, S, S);
  wall(-S, S, -G0, S);
  wall(G0, S, S, S);

  // ---- corner yagura ----
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * S, z = sz * S;
    mb.add(M.ishigaki, box(6.4, 1.6, 6.4, 3), x, 0.8, z);
    mb.add(M.ishigaki, box(5.6, 1.6, 5.6, 3), x, 2.4, z);
    const t = new MB();
    storey(t, 4.6, 2.8, 0, 2);
    hipRoof(t, 6.2, 1.7, 2.8);
    storey(t, 3.0, 1.6, 3.6, 1);
    hipRoof(t, 4.2, 1.5, 5.2);
    const grp = t.build();
    grp.position.set(x, 3.2, z);
    root.add(grp);
    const [wx, wz] = toW(x, z);
    G.nav.blockCircle(wx, wz, 3.4, base + 10);
  }

  // ---- gatehouse (yaguramon) ----
  for (const sx of [-1, 1]) {
    mb.add(M.ishigaki, box(2.2, 3.2, 3.6, 3), sx * (G0 + 0.6), 1.6, S);
    mb.add(M.kuro, box(0.55, 4.6, 0.55), sx * (G0 - 0.4), 2.3, S + 1.2);
    mb.add(M.kuro, box(0.55, 4.6, 0.55), sx * (G0 - 0.4), 2.3, S - 1.2);
    // doors swung open inward
    mb.add(M.kuro, box(3.0, 4.0, 0.18), sx * (G0 - 0.5), 2.0, S - 2.6, 0, sx * -1.35, 0);
    const [wx, wz] = toW(sx * (G0 + 0.6), S);
    G.nav.blockCircle(wx, wz, 1.4, base + 9);
  }
  mb.add(M.kuro, box(G0 * 2 + 3, 0.7, 3.4), 0, 4.95, S);
  mb.add(M.plaster, box(G0 * 2 + 3, 2.0, 3.0, 3), 0, 6.3, S);
  for (let i = -2; i <= 2; i++) mb.add(M.kuro, box(0.7, 0.55, 0.06), i * 1.6, 6.4, S + 1.52);
  mb.add(M.roof, prism(4.6, 1.5, G0 * 2 + 4.2), 0, 7.3, S, 0, Math.PI / 2, 0);
  mb.add(M.gold, new THREE.ConeGeometry(0.22, 0.6, 5), -(G0 + 1.8), 8.95, S, 0, 0, 0.6);
  mb.add(M.gold, new THREE.ConeGeometry(0.22, 0.6, 5), G0 + 1.8, 8.95, S, 0, 0, -0.6);

  // ---- tenshu (main keep) ----
  {
    const t = new MB();
    t.add(M.ishigaki, box(12, 1.3, 12, 3), 0, 0.65, 0);
    t.add(M.ishigaki, box(10.8, 1.3, 10.8, 3), 0, 1.95, 0);
    t.add(M.ishigaki, box(9.8, 1.0, 9.8, 3), 0, 3.1, 0);
    let y = 3.6;
    storey(t, 8.4, 3.2, y, 3); y += 3.2;
    hipRoof(t, 11.4, 2.0, y - 0.2);
    // chidori gables on the front and back
    for (const sz of [-1, 1]) t.add(M.roof, prism(4.2, 1.6, 2.0), 0, y + 0.5, sz * 4.4, 0, 0, 0);
    for (const sz of [-1, 1]) t.add(M.plaster, prism(3.6, 1.3, 0.2), 0, y + 0.5, sz * 5.35, 0, 0, 0);
    y += 1.2;
    storey(t, 6.4, 2.8, y, 2, true); y += 2.8;
    hipRoof(t, 9.0, 1.8, y - 0.2);
    y += 1.0;
    storey(t, 4.6, 2.4, y, 1, true); y += 2.4;
    // top: hipped-gable ridge with gold shachi
    t.add(M.roof, prism(7.2, 2.4, 6.6), 0, y - 0.2, 0);
    t.add(M.roof, new THREE.ConeGeometry(4.6, 1.2, 4), 0, y + 0.2, 0, 0, Math.PI / 4, 0, 1, 1, 0.95);
    for (const sz of [-1, 1]) t.add(M.gold, new THREE.ConeGeometry(0.28, 0.9, 6), 0, y + 2.45, sz * 3.1, sz * 0.5, 0, 0);
    const grp = t.build();
    grp.position.set(0, 0, -6);
    root.add(grp);
    const [wx, wz] = toW(0, -6);
    G.nav.blockCircle(wx, wz, 6.6, base + 22);
  }

  // ---- courtyard: lanterns, war curtain, banners ----
  stoneLantern(mb, -4.2, 5, 0, 1.1);
  stoneLantern(mb, 4.2, 5, 0, 1.1);
  stoneLantern(mb, -2.6, S + 7, 0, 0.9);
  stoneLantern(mb, 2.6, S + 7, 0, 0.9);
  for (const [lx, lz] of [[-4.2, 5], [4.2, 5], [-2.6, S + 7], [2.6, S + 7]]) { const [x, z] = toW(lx, lz); G.nav.blockCircle(x, z, 0.4, base + 2.4); }
  // sakura outside the walls
  const rr = mulberry32(f.id * 91);
  for (let i = 0; i < 5; i++) {
    const a = rr() * Math.PI * 2, d = S + 8 + rr() * 6;
    const lx = Math.cos(a) * d, lz = Math.sin(a) * d;
    if (lz > S && Math.abs(lx) < 8) continue;
    const [wx, wz] = toW(lx, lz);
    sakura(mb, lx, lz, heightAt(wx, wz) - base - 0.1, f.id * 13 + i, 0.9 + rr() * 0.4);
    G.nav.blockCircle(wx, wz, 0.45, 0);
  }
  root.add(mb.build());

  // nobori banners: two at the gate, four in the courtyard, one per wall side
  const banners: THREE.Mesh[] = [];
  const bgeo = new THREE.PlaneGeometry(0.95, 3.0);
  bgeo.translate(0.5, -1.6, 0);
  const nobori = (lx: number, ly: number, lz: number, ry: number) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 4.8, 5), M.kuro);
    pole.position.set(lx, ly + 2.4, lz);
    const fl = new THREE.Mesh(bgeo, M.clanBanner[f.clan]);
    fl.position.set(0, 2.2, 0); fl.rotation.y = ry;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 4), M.kuro);
    bar.rotation.z = Math.PI / 2; bar.position.set(0.5, 0, 0); fl.add(bar);
    fl.castShadow = true;
    pole.add(fl);
    root.add(pole);
    banners.push(fl);
  };
  nobori(-G0 - 1.8, 0, S + 2.6, 0.3);
  nobori(G0 + 1.8, 0, S + 2.6, -0.3);
  for (const [lx, lz] of [[-9, 4], [9, 4], [-9, -3], [9, -3]]) nobori(lx, 0, lz, lx > 0 ? Math.PI : 0);
  for (const [lx, lz] of [[-S, 0], [S, 0], [-8, -S]]) nobori(lx, 4.7, lz, 0);
  for (const [lx, lz] of [[-9, 4], [9, 4], [-9, -3], [9, -3]]) { const [x, z] = toW(lx, lz); G.nav.blockCircle(x, z, 0.2, 0); }

  return {
    root, banners,
    flagMat: (clan) => { for (const b of banners) b.material = M.clanBanner[clan]; },
  };
}
