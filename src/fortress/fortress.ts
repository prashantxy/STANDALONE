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
  // walls: plaster over a dark timber frame; south face has the doorway
  mb.add(M.plaster, box(22, H, T, 3), 0, H / 2, -22);
  mb.add(M.plaster, box(T, H, 14, 3), -10, H / 2, -16);
  mb.add(M.plaster, box(T, H, 14, 3), 10, H / 2, -16);
  mb.add(M.plaster, box(7.4, H, T, 3), -6.3, H / 2, -10);
  mb.add(M.plaster, box(7.4, H, T, 3), 6.3, H / 2, -10);
  mb.add(M.plaster, box(5.2, H - 5.6, T, 3), 0, 5.6 + (H - 5.6) / 2, -10);
  // black timber: base skirt, mid rail, corner and door posts
  mb.add(M.kuro, box(22.3, 2.2, 14.3), 0, 1.1 + 0.01, -16);
  mb.add(M.kuro, box(22.25, 0.35, 14.25), 0, H * 0.62, -16);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mb.add(M.kuro, box(0.5, H, 0.5), sx * 10.9, H / 2, -16 + sz * 6.9);
  // stone plinth (ishigaki)
  mb.add(M.ishigaki, box(24, 1.4, 16.4, 3), 0, -0.5, -16);
  for (const sx of [-1, 1]) mb.add(M.lacquer, box(0.6, 5.8, 1.9), sx * 2.95, 2.9, -10);
  mb.add(M.kuro, box(6.8, 0.8, 2.0), 0, 5.9, -10);
  // floor: dark polished boards
  mb.add(M.kuro, box(18.4, 0.1, 10.4, 2), 0, 0.06, -16);
  // roofs: broad hipped roof over the hall, two storeys above, gold shachi on the ridge
  const hip = new THREE.ConeGeometry(Math.SQRT2, 1, 4, 1);
  hip.rotateY(Math.PI / 4);
  mb.add(M.roof, hip, 0, H + 1.6, -16, 0, 0, 0, 13.2, 3.4, 9.2);
  mb.add(M.plaster, box(26, 0.12, 17.8), 0, H - 0.04, -16);
  mb.add(M.kuro, box(12, 0.5, 7.6), 0, H + 2.3, -16);
  mb.add(M.plaster, box(11.4, 3.0, 7.2, 3), 0, H + 3.9, -16);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mb.add(M.kuro, box(0.35, 3.0, 0.35), sx * 5.6, H + 3.9, -16 + sz * 3.5);
  for (const x of [-3.6, -1.2, 1.2, 3.6]) { mb.add(M.lanternLit, box(0.7, 0.9, 0.06), x, H + 4.1, -12.37); mb.add(M.kuro, box(0.7, 0.9, 0.06), x, H + 4.1, -19.63); }
  mb.add(M.roof, hip, 0, H + 6.2, -16, 0, 0, 0, 8.6, 2.2, 6.0);
  mb.add(M.plaster, box(6.4, 2.6, 4.4, 3), 0, H + 7.9, -16);
  for (const x of [-1.8, 0, 1.8]) mb.add(M.lanternLit, box(0.6, 0.8, 0.06), x, H + 8.0, -13.77);
  mb.add(M.roof, prism(6.4, 2.6, 7.6), 0, H + 9.0, -16, 0, Math.PI / 2, 0);
  mb.add(M.roof, hip, 0, H + 9.1, -16, 0, 0, 0, 4.8, 1.4, 3.6);
  for (const sx of [-1, 1]) mb.add(M.gold, new THREE.ConeGeometry(0.3, 1.0, 6), sx * 3.7, H + 11.9, -16, 0, 0, sx * -0.5);
  // chidori gable over the doorway
  mb.add(M.roof, prism(7.6, 2.4, 3.2), 0, H + 0.4, -9.4);
  mb.add(M.plaster, prism(6.6, 2.0, 0.2), 0, H + 0.45, -7.85);
  mb.add(M.gold, new THREE.CylinderGeometry(0.35, 0.35, 0.06, 12), 0, H + 1.1, -7.72, Math.PI / 2, 0, 0);
  // lit shoji windows on the long faces
  for (const x of [-6, 0, 6]) mb.add(M.lanternLit, box(1.4, 1.6, 0.2), x, 6, -22.85);
  for (const z of [-19, -13]) { mb.add(M.lanternLit, box(0.2, 1.6, 1.4), -10.85, 6, z); mb.add(M.lanternLit, box(0.2, 1.6, 1.4), 10.85, 6, z); }
  // interior: pillars, dais, braziers, long table
  for (const x of [-5, 5]) for (const z of [-19.5, -13]) mb.add(M.kuro, box(0.7, H, 0.7), x, H / 2, z);
  mb.add(M.ishigaki, new THREE.CylinderGeometry(2.6, 3.0, 0.6, 12), 0, 0.3, -16);
  mb.add(M.lacquer, new THREE.CylinderGeometry(1.8, 2.2, 0.5, 12), 0, 0.85, -16);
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
