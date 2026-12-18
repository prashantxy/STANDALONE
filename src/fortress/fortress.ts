import * as THREE from 'three';
import { G } from '../state';
import { M } from '../world/materials';
import { MB, box, prism } from '../world/builder';
import { heightAt } from '../world/terrain';
import { cellOf, inGrid, N } from '../nav';
import { SKey } from './structures';

export const HEART = { x: 0, z: -16 };
export const GATE = { x: 0, z: 28 };

export interface FortressRefs { heart: THREE.Mesh; heartLight: THREE.PointLight; hallLight: THREE.PointLight }

/** The keep: indestructible stone hall that houses the Heartstone. Walkable inside. */
export function buildKeep(): FortressRefs {
  const base = heightAt(0, -16) - 0.1;
  const mb = new MB();
  const H = 9;
  const T = 1.6;
  // walls: north, west, east, and south with a doorway
  mb.add(M.keep, box(22, H, T), 0, H / 2, -22);
  mb.add(M.keep, box(T, H, 14), -10, H / 2, -16);
  mb.add(M.keep, box(T, H, 14), 10, H / 2, -16);
  mb.add(M.keep, box(7.4, H, T), -6.3, H / 2, -10);
  mb.add(M.keep, box(7.4, H, T), 6.3, H / 2, -10);
  mb.add(M.keep, box(5.2, H - 5.6, T), 0, 5.6 + (H - 5.6) / 2, -10);
  // door arch trim and plinth
  mb.add(M.stone, box(23, 1.2, 15), 0, -0.4, -16);
  for (const sx of [-1, 1]) mb.add(M.stone, box(0.7, 5.8, 2.0), sx * 2.95, 2.9, -10);
  mb.add(M.stone, box(6.6, 0.8, 2.0), 0, 5.9, -10);
  // floor flagstones inside
  mb.add(M.stoneDark, box(18.4, 0.1, 10.4, 2), 0, 0.06, -16);
  // roof: gabled with overhang, plus corner turrets
  mb.add(M.roof, prism(15.6, 5.2, 23.6), 0, H, -16, 0, Math.PI / 2, 0);
  mb.add(M.keep, box(22.6, 0.6, 15.2), 0, H, -16);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * 10.4, z = -16 + sz * 6.4;
    mb.add(M.keep, new THREE.CylinderGeometry(1.7, 1.9, H + 4, 10), x, (H + 4) / 2, z);
    mb.add(M.roof, new THREE.ConeGeometry(2.2, 4.4, 10), x, H + 4 + 2.2, z);
    mb.add(M.iron, new THREE.CylinderGeometry(0.04, 0.04, 2, 4), x, H + 4 + 5, z);
    for (let k = 0; k < 4; k++) mb.add(M.stoneDark, box(0.25, 1.0, 0.1), x + Math.sin(k * 1.57 + 0.78) * 1.72, H - 1, z + Math.cos(k * 1.57 + 0.78) * 1.72, 0, k * 1.57 + 0.78, 0);
  }
  // great windows (dark recesses) and buttresses
  for (const x of [-6, 0, 6]) mb.add(M.iron, box(1.0, 2.6, 0.2), x, 6, -22.85);
  for (const z of [-19, -13]) { mb.add(M.iron, box(0.2, 2.6, 1.0), -10.85, 6, z); mb.add(M.iron, box(0.2, 2.6, 1.0), 10.85, 6, z); }
  // interior: pillars, dais, braziers, long table
  for (const x of [-5, 5]) for (const z of [-19.5, -13]) mb.add(M.keep, new THREE.CylinderGeometry(0.45, 0.55, H, 10), x, H / 2, z);
  mb.add(M.stone, new THREE.CylinderGeometry(2.6, 3.0, 0.6, 12), 0, 0.3, -16);
  mb.add(M.stone, new THREE.CylinderGeometry(1.8, 2.2, 0.5, 12), 0, 0.85, -16);
  mb.add(M.stone, new THREE.CylinderGeometry(0.4, 0.6, 1.2, 8), 0, 1.6, -16);
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.78; mb.add(M.iron, new THREE.CylinderGeometry(0.06, 0.04, 2.6, 5), Math.cos(a) * 2.2, 1.6, -16 + Math.sin(a) * 2.2); }
  mb.add(M.woodDark, box(1.4, 0.15, 5), -6.5, 1.0, -16); mb.add(M.woodDark, box(1.2, 0.95, 4.6), -6.5, 0.48, -16);
  for (const sx of [-1, 1]) mb.add(M.iron, new THREE.CylinderGeometry(0.4, 0.2, 0.5, 8), sx * 3.6, 1.4, -11.4);
  for (const sx of [-1, 1]) mb.add(M.iron, new THREE.CylinderGeometry(0.06, 0.06, 1.4, 5), sx * 3.6, 0.6, -11.4);
  const keep = mb.build();
  keep.position.set(0, base, 0);
  G.scene.add(keep);
  // banners on the facade
  for (const sx of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 4.5, 1, 6), M.banner);
    b.geometry.translate(0, -2.25, 0);
    b.position.set(sx * 6.5, base + 8.2, -9.1);
    b.castShadow = true;
    G.scene.add(b);
    G.world.playerBanners.push(b);
    G.world.waving.push(b);
  }
  // Heartstone
  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), M.heart);
  heart.position.set(HEART.x, base + 3.4, HEART.z);
  G.scene.add(heart);
  const heartLight = new THREE.PointLight(0x5fc8ff, 10, 18, 1.6);
  heartLight.position.set(HEART.x, base + 3.6, HEART.z);
  G.scene.add(heartLight);
  const hallLight = new THREE.PointLight(0xff9a50, 8, 16, 1.6);
  hallLight.position.set(0, base + 5.5, -13);
  G.scene.add(hallLight);
  G.world.torch(3.6, base + 1.75, -11.4, 1.1, false, true);
  G.world.torch(-3.6, base + 1.75, -11.4, 1.1, false, true);

  // collision: wall strips with a 6-wide door at x∈[-3,3]
  const nav = G.nav;
  const top = base + H;
  nav.blockRect(-11, -23, 11, -21, top);
  nav.blockRect(-11, -23, -9, -9, top);
  nav.blockRect(9, -23, 11, -9, top);
  nav.blockRect(-11, -11, -3, -9, top);
  nav.blockRect(3, -11, 11, -9, top);
  nav.blockRect(-7.5, -18.5, -5.5, -13.5, base + 1.2); // table
  nav.blockRect(-1, -17, 1, -15, base + 1.2); // altar post (capture happens around it)
  for (const x of [-5, 5]) for (const z of [-19.5, -13]) nav.blockCircle(x, z, 0.4, top);
  for (let j = cellOf(-23); j <= cellOf(-9.01); j++) for (let i = cellOf(-11); i <= cellOf(10.99); i++) {
    if (!inGrid(i, j)) continue;
    nav.ceil[j * N + i] = base + H - 0.6;
    nav.noBuild[j * N + i] = 1;
  }
  // keep corner turrets
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) nav.blockCircle(sx * 10.4, -16 + sz * 6.4, 1.6, top + 4);

  // courtyard torches and war horn
  for (const [x, z] of [[-4.5, 25.5], [4.5, 25.5], [-14, 8], [14, 8], [-14, -6], [14, -6]] as const) torchPost(x, z, Math.abs(z) > 20);
  warHorn(9, 15);
  // the well and the courtyard clutter
  const yard = new MB();
  yard.add(M.stone, new THREE.CylinderGeometry(1.0, 1.1, 0.9, 12), 0, 0.45, 0);
  yard.add(M.woodDark, box(0.12, 2.0, 0.12), -0.9, 1.0, 0); yard.add(M.woodDark, box(0.12, 2.0, 0.12), 0.9, 1.0, 0);
  yard.add(M.woodDark, box(2.0, 0.12, 0.12), 0, 2.0, 0);
  const yg = yard.build(); yg.position.set(-8, heightAt(-8, 14), 14); G.scene.add(yg);
  nav.blockCircle(-8, 14, 1.0, 2);
  return { heart, heartLight, hallLight };
}

function torchPost(x: number, z: number, light: boolean) {
  const mb = new MB();
  mb.add(M.woodDark, box(0.16, 2.4, 0.16), 0, 1.2, 0);
  mb.add(M.iron, new THREE.CylinderGeometry(0.2, 0.1, 0.3, 6), 0, 2.45, 0);
  const g = mb.build();
  g.position.set(x, heightAt(x, z), z);
  G.scene.add(g);
  G.world.torch(x, heightAt(x, z) + 2.7, z, 1, light, true);
}

function warHorn(x: number, z: number) {
  const mb = new MB();
  mb.add(M.woodDark, box(0.25, 3, 0.25), -0.8, 1.5, 0); mb.add(M.woodDark, box(0.25, 3, 0.25), 0.8, 1.5, 0);
  mb.add(M.woodDark, box(2.0, 0.25, 0.3), 0, 2.9, 0);
  mb.add(M.bone, new THREE.ConeGeometry(0.28, 1.6, 10, 1, true), 0, 2.2, 0, 0, 0, Math.PI / 2 + 0.3);
  mb.add(M.gold, new THREE.TorusGeometry(0.28, 0.04, 4, 10), 0.75, 2.4, 0, 0, Math.PI / 2, 0);
  const g = mb.build(); g.position.set(x, heightAt(x, z), z); G.scene.add(g);
  G.nav.blockCircle(x, z, 0.6, 3);
  G.interact.add({
    id: 'horn', x, y: heightAt(x, z) + 1.5, z, r: 3,
    label: () => (G.siege.active ? 'The siege is underway' : 'Sound the war horn (begin the next siege now)'),
    enabled: () => G.flags.owner === 'player',
    use: () => { if (!G.siege.active) G.siege.start(true); },
  });
}

type Preset = [SKey, number, number, number, number?, boolean?];
/** Initial, partially ruined layout for a new game. [type, x, z, rot, hpFrac, destroyed] */
export function presetStructures() {
  const P: Preset[] = [];
  const segs = [-24, -18, -12, -6, 0, 6, 12, 18, 24];
  for (const x of segs) P.push(['wall', x, -28, 0, x === 12 ? 0.3 : 1, x === -18]);
  for (const x of segs) if (x !== 0) P.push(['wall', x, 28, 0, x === -24 ? 0.55 : 1]);
  for (const z of segs) P.push(['wall', -28, z, 1, z === -12 ? 0.6 : 1]);
  for (const z of segs) P.push(['wall', 28, z, 1, z === 12 ? 0.35 : 1, z === 6]);
  P.push(['gate', 0, 28, 0, 0.55]);
  P.push(['tower', -29, -29, 0, 1]);
  P.push(['tower', 29, -29, 0, 0.8]);
  P.push(['tower', -29, 29, 0, 0.6]);
  P.push(['tower', 29, 29, 0, 0.4, true]);
  P.push(['stairs', -12, 26, 1]);
  P.push(['stairs', 12, -26, 1]);
  P.push(['stairs', 26, -14, 0]);
  P.push(['stairs', -26, 14, 2]);
  P.push(['barracks', -17, 5, 0]);
  P.push(['blacksmith', 17, 5, 0, 1, true]);
  for (const [k, x, z, rot, hp, dead] of P) G.structures.add(k, x, z, rot, { hpFrac: hp ?? 1, destroyed: !!dead });
}
