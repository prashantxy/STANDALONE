import * as THREE from 'three';
import { G, ResKey, gain, RES_NAMES } from '../state';
import { M } from './materials';
import { MB, box, prism } from './builder';
import { heightAt, slopeAt, roadDist, REGIONS, HALF, fortNear, FORT_SITES } from './terrain';
import { sakura, stoneLantern } from './castle';
import { fbm, noise2 } from '../core/noise';
import { mulberry32, hash2, rand } from '../core/util';
import { cellOf, CELL, ORIGIN, N } from '../nav';
import { Humanoid } from '../actors/humanoid';

export interface Torch { x: number; y: number; z: number; s: number; light?: THREE.PointLight; base: number; fort: boolean }

export interface LoreNote { id: string; title: string; text: string }
export const NOTES: Record<string, LoreNote> = {
  village: { id: 'village', title: 'A letter, never sent', text: 'To the Warden of the Stronghold. The Hollow Banner came through the pass three nights ago. They did not loot. They asked only one question at every door: where is the stone that breathes? We told them nothing. Tomorrow we try for your walls. If this reaches you before we do, keep the gate shut. — Edda, reeve of Ashford' },
  forest: { id: 'forest', title: 'Hunter\'s tally, carved in bark', text: 'Nine marks for deer. Then the marks change: tall figures, eyes like coals, walking the old road at night with no torches. They do not sleep. They dig. I am taking my boy to the quarry where the stone is thick.' },
  orders: { id: 'orders', title: 'Orders of the Hollow Banner', text: 'The Heartstone lies beneath the keep of the last crown-fortress. While it beats, the dead stay dead and the Pass stays ours to hold — not theirs. Take it. Break the walls on the weak side; the old masons left the east face patched. Send the crawlers where the wall is high. When the keep is ours, the Sunstone in the drowned ruins will wake it for us. — By the Hollow King\'s word' },
  ruins: { id: 'ruins', title: 'Inscription on the ring-stones', text: 'Two stones were cut from one star. One to beat, one to burn. Kept apart, they keep the land. Brought together by an unworthy hand, they open the way under the mountain.' },
  quarry: { id: 'quarry', title: 'Foreman\'s ledger', text: 'Iron seam on the north cut runs deeper than we thought. Strange — the old tunnels below the quarry run toward the Stronghold, not away. Someone dug them long before us. Sealed the lower gallery today. The men heard scraping behind it.' },
};

export interface Interactable {
  id: string; x: number; y: number; z: number; r: number;
  label: () => string;
  enabled: () => boolean;
  use: () => void;
  obj?: THREE.Object3D;
  marker?: 'resource' | 'quest' | 'loot';
}

export interface Node { id: string; res: ResKey; amount: number; obj: THREE.Object3D; x: number; z: number; respawnAt: number; time: number }

export class World {
  root = new THREE.Group();
  torches: Torch[] = [];
  nodes: Node[] = [];
  enemyBanners: THREE.Object3D[] = [];
  playerBanners: THREE.Mesh[] = [];
  exileCamp = new THREE.Group();
  campX = -128; campZ = -12;
  survivorsNpc = new Map<string, Humanoid>();
  artefact: THREE.Mesh | null = null;
  rng = mulberry32(42);
  flameGeo = new THREE.SphereGeometry(0.16, 6, 5);
  waving: THREE.Mesh[] = [];

  constructor(private scene: THREE.Scene) { scene.add(this.root); }

  build() {
    this.trees();
    this.rocks();
    this.village();
    this.warcamp();
    this.quarry();
    this.ruins();
    this.pass();
    this.forestBits();
    this.exile();
    this.japan();
  }

  /** Cherry groves, torii on the roads, roadside lanterns. */
  private japan() {
    const r = this.rng;
    const mb = new MB();
    let n = 0;
    for (let i = 0; i < 400 && n < 70; i++) {
      // groves cluster along roads and around the home castle mound
      const a = r() * Math.PI * 2, d = 50 + r() * 140;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const rd = roadDist(x, z);
      if (rd < 5 || rd > 22 || fortNear(x, z, 6) || slopeAt(x, z) > 0.6 || heightAt(x, z) > 30) continue;
      if (Math.hypot(x + 115, z - 70) < 28 || Math.hypot(x - 120, z - 125) < 32) continue;
      for (let k = 0; k < 3; k++) {
        const tx = x + (r() - 0.5) * 9, tz = z + (r() - 0.5) * 9;
        if (roadDist(tx, tz) < 4.5) continue;
        sakura(mb, tx, tz, heightAt(tx, tz) - 0.1, i * 7 + k, 0.85 + r() * 0.5);
        G.nav.blockCircle(tx, tz, 0.45, 0);
        n++;
      }
    }
    // torii where each castle road leaves the main roads, and a pair of lanterns
    for (const f of FORT_SITES) {
      const t = 0.35, x = f.ax + (f.gx - f.ax) * t, z = f.az + (f.gz - f.az) * t;
      const ry = Math.atan2(f.gx - f.ax, f.gz - f.az);
      const y = heightAt(x, z) - 0.2;
      const tm = new MB();
      for (const sx of [-1, 1]) tm.add(M.lacquer, new THREE.CylinderGeometry(0.28, 0.34, 6.4, 10), sx * 2.8, 3.2, 0, 0, 0, sx * 0.03);
      tm.add(M.lacquer, box(7.6, 0.45, 0.6), 0, 5.0, 0);
      tm.add(M.kuro, box(9.0, 0.5, 0.8), 0, 6.3, 0);
      tm.add(M.kuro, new THREE.CylinderGeometry(0.4, 0.4, 9.6, 6), 0, 6.65, 0, 0, 0, Math.PI / 2, 1, 1, 0.5);
      tm.add(M.lacquer, box(0.4, 1.3, 0.4), 0, 5.65, 0);
      const g = tm.build();
      g.position.set(x, y, z); g.rotation.y = ry;
      this.root.add(g);
      const c = Math.cos(ry), sn = Math.sin(ry);
      for (const sx of [-1, 1]) {
        G.nav.blockCircle(x + sx * 2.8 * c, z - sx * 2.8 * sn, 0.4, y + 6);
        const lx = x + sx * 4.2 * c + 3 * sn, lz = z - sx * 4.2 * sn + 3 * c;
        stoneLantern(mb, lx, lz, heightAt(lx, lz) - 0.05, 0.9);
        G.nav.blockCircle(lx, lz, 0.4, 0);
      }
    }
    this.root.add(mb.build());
  }

  // ---------- helpers ----------
  private place(o: THREE.Object3D, x: number, z: number, ry = 0, sink = 0) {
    o.position.set(x, heightAt(x, z) - sink, z);
    o.rotation.y = ry;
    this.root.add(o);
    return o;
  }
  torch(x: number, y: number, z: number, s = 1, light = false, fort = false) {
    const t: Torch = { x, y, z, s, base: 1.8 * s, fort };
    const f = new THREE.Mesh(this.flameGeo, M.flame);
    f.position.set(x, y, z); f.scale.setScalar(s);
    this.root.add(f);
    if (light) {
      t.light = new THREE.PointLight(0xff9a4a, 0, 22 * s, 1.6);
      t.light.position.set(x, y + 0.4, z);
      this.root.add(t.light);
    }
    this.torches.push(t);
    return t;
  }
  private torchPost(x: number, z: number, fort = false, light = false) {
    const mb = new MB();
    mb.add(M.woodDark, box(0.14, 2.2, 0.14), 0, 1.1, 0);
    mb.add(M.iron, new THREE.CylinderGeometry(0.16, 0.08, 0.25, 6), 0, 2.25, 0);
    this.place(mb.build(), x, z);
    this.torch(x, heightAt(x, z) + 2.45, z, 0.9, light, fort);
  }
  banner(x: number, z: number, enemy: boolean, h = 4.5) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, h, 6), M.woodDark);
    pole.position.y = h / 2; pole.castShadow = true; g.add(pole);
    const cross = new THREE.Mesh(box(1.2, 0.08, 0.08), M.woodDark); cross.position.y = h - 0.2; g.add(cross);
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.2, 1, 6), enemy ? M.bannerEnemy : M.banner);
    cloth.geometry.translate(0, -1.1, 0);
    cloth.position.set(0, h - 0.25, 0.05); cloth.castShadow = true;
    g.add(cloth);
    this.waving.push(cloth);
    if (enemy) this.enemyBanners.push(g); else this.playerBanners.push(cloth);
    return this.place(g, x, z, rand(0, 6));
  }
  private blockBox(x: number, z: number, w: number, d: number, top: number) {
    G.nav.blockRect(x - w / 2, z - d / 2, x + w / 2, z + d / 2, top);
  }
  addNode(id: string, res: ResKey, amount: number, x: number, z: number, time = 1.6) {
    const mb = new MB();
    const r = mulberry32(id.length * 31 + Math.floor(x * 7 + z));
    switch (res) {
      case 'wood':
        for (let i = 0; i < 6; i++) mb.add(M.bark, new THREE.CylinderGeometry(0.28, 0.3, 3.2, 7), (i % 3 - 1) * 0.6 + (i >= 3 ? 0.3 : 0), 0.3 + (i >= 3 ? 0.5 : 0), 0, Math.PI / 2, 0, Math.PI / 2 + (r() - 0.5) * 0.2);
        mb.add(M.wood, new THREE.CylinderGeometry(0.29, 0.29, 0.02, 7), 0, 0.3, 1.6, Math.PI / 2, 0, 0);
        mb.add(M.iron, box(0.05, 0.6, 0.2), 1.2, 1.1, 0.3, 0, 0, 0.6);
        break;
      case 'stone':
        for (let i = 0; i < 4; i++) { const sc = 0.5 + r() * 0.6; mb.add(M.rock, World.boulderGeo(i + 5, 2), (r() - 0.5) * 2, sc * 0.5, (r() - 0.5) * 2, 0, r() * 6, 0, sc, sc, sc); }
        mb.add(M.stone, box(0.8, 0.5, 0.6, 1), 1.3, 0.25, 0.4);
        break;
      case 'iron':
        for (let i = 0; i < 4; i++) { const sc = 0.6 + r() * 0.5; mb.add(i % 2 ? M.ironOre : M.rock, World.boulderGeo(i + 9, 2), (r() - 0.5) * 1.8, sc * 0.5, (r() - 0.5) * 1.8, 0, r() * 6, 0, sc, sc, sc); }
        break;
      case 'food':
        for (let i = 0; i < 4; i++) mb.add(M.thatch, new THREE.SphereGeometry(0.45, 7, 6), (i % 2) * 0.8 - 0.4, 0.35, Math.floor(i / 2) * 0.8 - 0.4, 0, 0, 0, 1, 0.8, 1);
        mb.add(M.woodDark, new THREE.CylinderGeometry(0.4, 0.4, 0.9, 8), 1.3, 0.45, 0.2);
        break;
      case 'aether':
        for (let i = 0; i < 5; i++) mb.add(M.heart, new THREE.OctahedronGeometry(0.25 + r() * 0.35, 0), (r() - 0.5) * 1.2, 0.5 + r() * 0.5, (r() - 0.5) * 1.2, r(), r(), r(), 0.6, 1.8, 0.6);
        mb.add(M.rock, new THREE.DodecahedronGeometry(0.7, 0), 0, 0.2, 0);
        break;
      default:
        break;
    }
    const obj = this.place(mb.build(), x, z, r() * 6);
    G.nav.blockCircle(x, z, 0.5, 1);
    const node: Node = { id, res, amount, obj, x, z, respawnAt: 0, time };
    this.nodes.push(node);
    const verb = { wood: 'Gather timber', stone: 'Quarry stone', iron: 'Mine iron', food: 'Take provisions', gold: 'Take gold', aether: 'Harvest Aethershard' }[res];
    G.interact.add({
      id: `node_${id}`, x, y: heightAt(x, z) + 1, z, r: 3.2, obj, marker: 'resource',
      label: () => `${verb}  (+${amount} ${RES_NAMES[res]})`,
      enabled: () => node.respawnAt <= G.time.elapsed,
      use: () => {
        G.player.startGather(node.time, () => {
          gain({ [res]: amount });
          G.ui.floatText(`+${amount} ${RES_NAMES[res]}`, new THREE.Vector3(x, heightAt(x, z) + 2.2, z), '#d9c79a');
          G.audio.pickup();
          node.respawnAt = G.time.elapsed + (res === 'aether' ? 400 : 160);
          obj.visible = false;
          G.quests.onGather(res);
        });
      },
    });
  }

  // ---------- vegetation ----------
  private trees() {
    const pine = new MB();
    pine.add(M.bark, new THREE.CylinderGeometry(0.16, 0.3, 3, 6), 0, 1.5, 0);
    const pg = new MB();
    const layers = [[2.4, 3.2, 2.4], [1.9, 2.8, 4.0], [1.3, 2.4, 5.4], [0.7, 1.8, 6.6]];
    for (const [r, h, y] of layers) {
      const c = new THREE.ConeGeometry(r, h, 7, 1);
      const p = c.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < h / 2 - 0.01) { p.setX(i, p.getX(i) * (0.85 + Math.random() * 0.3)); p.setY(i, p.getY(i) - Math.random() * 0.3); }
      pg.add(M.pine, c, 0, y, 0);
    }
    const trunkGeo = (pine.build().children[0] as THREE.Mesh).geometry;
    const folGeo = (pg.build().children[0] as THREE.Mesh).geometry;
    const dead = new MB();
    dead.add(M.bark, new THREE.CylinderGeometry(0.12, 0.28, 5, 5), 0, 2.5, 0);
    for (let i = 0; i < 5; i++) dead.add(M.bark, new THREE.CylinderGeometry(0.03, 0.08, 1.8, 4), 0, 2 + i * 0.6, 0, 0.9 + Math.random() * 0.4, i * 2.4, 0);
    const deadGeo = (dead.build().children[0] as THREE.Mesh).geometry;

    const pts: { x: number; z: number; s: number; dead: boolean }[] = [];
    const r = this.rng;
    for (let gz = -205; gz < 205; gz += 4.2) for (let gx = -205; gx < 205; gx += 4.2) {
      const x = gx + (r() - 0.5) * 3.6, z = gz + (r() - 0.5) * 3.6;
      const forest = Math.max(0, 1 - Math.hypot(x - 105, z + 25) / 62);
      const patch = fbm(x * 0.012 + 50, z * 0.012, 3);
      let dens = 0.03 + forest * 0.9 + Math.max(0, patch - 0.25) * 0.9;
      if (z < -100) dens += 0.12;
      if (r() > dens) continue;
      const h = heightAt(x, z);
      if (roadDist(x, z) < 6) continue;
      if (Math.hypot(x, z) < 66 || fortNear(x, z, 4)) continue;
      if (Math.hypot(x + 115, z - 70) < 26 || Math.hypot(x - 120, z - 125) < 30 || Math.hypot(x + 150, z + 35) < 22 || Math.hypot(x + 80, z + 95) < 22) continue;
      if (Math.hypot(x - 22, z + 150) < 14) continue;
      if (h > 46 || slopeAt(x, z) > 0.85) continue;
      const deadT = Math.hypot(x + 115, z - 70) < 60 && r() < 0.5;
      pts.push({ x, z, s: 0.8 + r() * 0.7, dead: deadT || (r() < 0.06) });
    }
    const live = pts.filter((p) => !p.dead), deads = pts.filter((p) => p.dead);
    const trunk = new THREE.InstancedMesh(trunkGeo, M.bark, live.length);
    const fol = new THREE.InstancedMesh(folGeo, M.pine, live.length);
    const dm = new THREE.InstancedMesh(deadGeo, M.bark, deads.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const col = new THREE.Color();
    live.forEach((t, i) => {
      m.compose(p.set(t.x, heightAt(t.x, t.z) - 0.2, t.z), q.setFromEuler(e.set((r() - 0.5) * 0.06, r() * 6, (r() - 0.5) * 0.06)), s.set(t.s, t.s * (0.9 + r() * 0.35), t.s));
      trunk.setMatrixAt(i, m); fol.setMatrixAt(i, m);
      fol.setColorAt(i, col.setHSL(0.27 + r() * 0.06, 0.2 + r() * 0.15, 0.55 + r() * 0.4));
      G.nav.blockCircle(t.x, t.z, 0.4, 0);
    });
    deads.forEach((t, i) => {
      m.compose(p.set(t.x, heightAt(t.x, t.z) - 0.2, t.z), q.setFromEuler(e.set((r() - 0.5) * 0.15, r() * 6, (r() - 0.5) * 0.15)), s.set(t.s, t.s, t.s));
      dm.setMatrixAt(i, m);
      G.nav.blockCircle(t.x, t.z, 0.3, 0);
    });
    for (const im of [trunk, fol, dm]) { im.castShadow = true; im.receiveShadow = true; this.root.add(im); }

    // undergrowth: low shrubs, no collision
    const shrubG = new THREE.IcosahedronGeometry(0.7, 0);
    const shrubs: [number, number, number][] = [];
    for (let i = 0; i < 2600; i++) {
      const x = (r() - 0.5) * 400, z = (r() - 0.5) * 400;
      if (Math.max(Math.abs(x), Math.abs(z)) < 32 || fortNear(x, z) || roadDist(x, z) < 3 || heightAt(x, z) > 44 || slopeAt(x, z) > 0.7) continue;
      if (fbm(x * 0.03, z * 0.03 + 9, 2) < -0.05 && r() > 0.25) continue;
      shrubs.push([x, z, 0.4 + r() * 0.9]);
    }
    const sm = new THREE.InstancedMesh(shrubG, M.pineDark, shrubs.length);
    shrubs.forEach(([x, z, sc], i) => {
      m.compose(p.set(x, heightAt(x, z) + 0.1, z), q.setFromEuler(e.set(r(), r() * 6, r())), s.set(sc * 1.4, sc * 0.7, sc * 1.4));
      sm.setMatrixAt(i, m);
      sm.setColorAt(i, col.setHSL(0.2 + r() * 0.08, 0.25, 0.5 + r() * 0.5));
    });
    sm.receiveShadow = true;
    this.root.add(sm);
  }

  /** Rugged boulder: subdivided sphere pushed around by layered noise, flattened underneath. */
  static boulderGeo(seed: number, detail = 3) {
    const geo = new THREE.IcosahedronGeometry(1, detail);
    const pa = geo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    const n3 = (x: number, y: number, z: number) => (noise2(x + seed * 7.1, y - z * 0.7) + noise2(y * 0.9 - seed, z + x * 0.6)) * 0.5;
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i);
      const big = n3(v.x * 1.3, v.y * 1.3, v.z * 1.3) * 0.42;
      const mid = n3(v.x * 3.1, v.y * 3.1, v.z * 3.1) * 0.16;
      const fine = n3(v.x * 8.0, v.y * 8.0, v.z * 8.0) * 0.05;
      // faceted planes, like split stone
      const facet = Math.max(0, n3(v.x * 2.0 + 3, v.y * 2.0, v.z * 2.0)) * 0.22;
      v.multiplyScalar(1 + big + mid + fine - facet);
      if (v.y < -0.35) v.y = -0.35 + (v.y + 0.35) * 0.25;
      pa.setXYZ(i, v.x, v.y * 0.8, v.z);
    }
    geo.computeVertexNormals();
    return geo;
  }

  private rocks() {
    const r = this.rng;
    const geos = [World.boulderGeo(1), World.boulderGeo(2), World.boulderGeo(3)];
    const list: [number, number, number][][] = [[], [], []];
    for (let i = 0; i < 1000; i++) {
      const x = (r() - 0.5) * 420, z = (r() - 0.5) * 420;
      const h = heightAt(x, z), sl = slopeAt(x, z);
      const quarry = Math.hypot(x + 80, z + 95) < 34;
      const mountain = h > 30 || sl > 0.7;
      if (!quarry && !mountain && r() > 0.14) continue;
      if (Math.hypot(x, z) < 64 || roadDist(x, z) < 5 || fortNear(x, z, 3)) continue;
      if (Math.hypot(x + 115, z - 70) < 26 || Math.hypot(x - 120, z - 125) < 28) continue;
      list[i % 3].push([x, z, quarry ? 1 + r() * 2.4 : 0.6 + r() * 2.8]);
    }
    // hero boulders flanking the roads near the Stronghold
    for (let i = 0; i < 14; i++) {
      const a = r() * Math.PI * 2, d = 72 + r() * 40;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (roadDist(x, z) < 8 || fortNear(x, z, 4)) continue;
      list[i % 3].push([x, z, 3 + r() * 3]);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const col = new THREE.Color();
    list.forEach((items, gi) => {
      const im = new THREE.InstancedMesh(geos[gi], M.rock, items.length);
      items.forEach(([x, z, sc], i) => {
        m.compose(p.set(x, heightAt(x, z) + sc * 0.12, z), q.setFromEuler(e.set((r() - 0.5) * 0.5, r() * 6.3, (r() - 0.5) * 0.5)), s.set(sc * (0.8 + r() * 0.5), sc * (0.6 + r() * 0.6), sc * (0.8 + r() * 0.4)));
        im.setMatrixAt(i, m);
        im.setColorAt(i, col.setScalar(0.65 + r() * 0.45));
        if (sc > 1.2) G.nav.blockCircle(x, z, sc * 0.7, 0);
      });
      im.castShadow = true; im.receiveShadow = true;
      this.root.add(im);
    });
  }

  // ---------- Ashford ----------
  private house(x: number, z: number, rot: number, ruin: number, id: number) {
    // snap to the nav grid: 5x4 cells
    const wc = rot % 2 ? 4 : 5, dc = rot % 2 ? 5 : 4;
    const i0 = Math.round((x - ORIGIN) / CELL - wc / 2), j0 = Math.round((z - ORIGIN) / CELL - dc / 2);
    const cx = ORIGIN + CELL * (i0 + wc / 2), cz = ORIGIN + CELL * (j0 + dc / 2);
    let lo = 1e9; for (let j = j0; j <= j0 + dc; j++) for (let i = i0; i <= i0 + wc; i++) lo = Math.min(lo, heightAt(ORIGIN + CELL * i, ORIGIN + CELL * j));
    const W = 10, D = 8, H = 3.4;
    const mb = new MB();
    const r = mulberry32(id * 77);
    const wallSeg = (lx: number, lz: number, len: number, along: 'x' | 'z', door: boolean) => {
      const n = Math.round(len / 2);
      for (let k = 0; k < n; k++) {
        if (door && k === Math.floor(n / 2)) { mb.add(M.woodDark, box(2, 0.3, 0.5), along === 'x' ? lx - len / 2 + k * 2 + 1 : lx, 2.5, along === 'z' ? lz - len / 2 + k * 2 + 1 : lz); continue; }
        const hh = ruin > 0 && r() < ruin ? 0.8 + r() * 1.8 : H;
        const px = along === 'x' ? lx - len / 2 + k * 2 + 1 : lx, pz = along === 'z' ? lz - len / 2 + k * 2 + 1 : lz;
        mb.add(M.stoneDark, box(along === 'x' ? 2.02 : 0.5, Math.min(1.3, hh), along === 'x' ? 0.5 : 2.02), px, Math.min(1.3, hh) / 2 - 0.2, pz);
        if (hh > 1.3) mb.add(M.wood, box(along === 'x' ? 2.02 : 0.45, hh - 1.3, along === 'x' ? 0.45 : 2.02, 2), px, 1.1 + (hh - 1.3) / 2, pz);
      }
    };
    wallSeg(0, D / 2 - 1, W - 2, 'x', true);
    wallSeg(0, -D / 2 + 1, W - 2, 'x', false);
    wallSeg(-W / 2 + 1, 0, D - 2, 'z', false);
    wallSeg(W / 2 - 1, 0, D - 2, 'z', false);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) mb.add(M.woodDark, box(0.4, ruin > 0.5 ? 2 : H + 0.2, 0.4), sx * (W / 2 - 1), (ruin > 0.5 ? 2 : H + 0.2) / 2 - 0.2, sz * (D / 2 - 1));
    if (ruin < 0.3) mb.add(M.thatch, prism(D - 1, 2.6, W - 1), 0, H, 0, 0, Math.PI / 2, 0);
    else if (ruin < 0.7) {
      mb.add(M.thatch, prism(D - 1, 2.6, (W - 1) / 2), -W / 4, H - 0.6, 0, 0.0, Math.PI / 2, 0.3);
      for (let i = 0; i < 4; i++) mb.add(M.woodDark, box(0.2, 0.2, D - 1), -1 + i * 1.3, H - 0.3 - i * 0.5, 0, 0.2, 0, 0.5);
    } else {
      for (let i = 0; i < 3; i++) mb.add(M.woodDark, box(0.2, 0.2, 4), (r() - 0.5) * 5, 0.2, (r() - 0.5) * 3, 0, r() * 3, 0.2);
    }
    mb.add(M.stoneDark, box(0.9, H + 2, 0.9), W / 2 - 1.6, (H + 2) / 2 - 0.2, -D / 2 + 1.4);
    const g = mb.build();
    g.position.set(cx, lo, cz);
    g.rotation.y = -rot * Math.PI / 2;
    this.root.add(g);
    // collision: perimeter cells, minus the doorway
    const doorCells: [number, number][] = [];
    const dI = [Math.floor(wc / 2), dc - 1], dRot = [[Math.floor(wc / 2), dc - 1], [0, Math.floor(dc / 2)], [Math.floor(wc / 2), 0], [wc - 1, Math.floor(dc / 2)]];
    doorCells.push(dRot[rot % 4] as [number, number] ?? (dI as [number, number]));
    for (let j = 0; j < dc; j++) for (let i = 0; i < wc; i++) {
      if (i > 0 && j > 0 && i < wc - 1 && j < dc - 1) continue;
      if (doorCells.some(([a, b]) => a === i && b === j)) continue;
      G.nav.markBlock(i0 + i, j0 + j, lo + H);
    }
    for (let j = j0; j < j0 + dc; j++) for (let i = i0; i < i0 + wc; i++) G.nav.noBuild[j * N + i] = 1;
    if (ruin > 0.6 && r() < 0.7) return { cx, cz, lo, smoke: true };
    return { cx, cz, lo, smoke: false };
  }

  private village() {
    const VX = -115, VZ = 70;
    const houses: [number, number, number, number][] = [
      [-128, 56, 0, 0.2], [-104, 54, 0, 0.8], [-132, 80, 1, 0.5], [-98, 80, 3, 0.1], [-114, 92, 2, 0.9], [-140, 66, 1, 0.3], [-90, 64, 3, 0.6],
    ];
    houses.forEach(([x, z, rot, ruin], i) => {
      const h = this.house(x, z, rot, ruin, i + 1);
      if (h.smoke) this.torches.push({ x: h.cx, y: h.lo + 0.5, z: h.cz, s: -1, base: 0, fort: false }); // s<0 = smoke source
    });
    // well
    const well = new MB();
    well.add(M.stoneDark, new THREE.CylinderGeometry(1.1, 1.2, 1.0, 12, 1, true), 0, 0.5, 0);
    well.add(M.stoneDark, new THREE.TorusGeometry(1.1, 0.15, 5, 14), 0, 1.0, 0, Math.PI / 2, 0, 0);
    for (const sx of [-1, 1]) well.add(M.woodDark, box(0.15, 2.4, 0.15), sx * 1.0, 1.2, 0);
    well.add(M.woodDark, box(2.3, 0.15, 0.15), 0, 2.4, 0);
    well.add(M.thatch, prism(2.6, 1.0, 1.6), 0, 2.45, 0, 0, Math.PI / 2, 0);
    this.place(well.build(), VX, VZ);
    G.nav.blockCircle(VX, VZ, 1.2, 2.5);
    // overturned cart
    const cart = new MB();
    cart.add(M.wood, box(2.6, 0.9, 1.5, 2), 0, 0.6, 0, 0, 0, 1.25);
    cart.add(M.woodDark, new THREE.CylinderGeometry(0.6, 0.6, 0.12, 10), 1.0, 1.5, 0.8, Math.PI / 2, 0, 0);
    cart.add(M.woodDark, new THREE.TorusGeometry(0.6, 0.06, 4, 10), -0.6, 0.15, -1.1, Math.PI / 2, 0, 0);
    this.place(cart.build(), VX + 8, VZ - 6, 0.6);
    G.nav.blockCircle(VX + 8, VZ - 6, 1.2, 1.5);
    // broken fences
    for (let i = 0; i < 14; i++) {
      if (hash2(i, 3) < 0.3) continue;
      const a = i / 14 * Math.PI * 2;
      const fx = VX + Math.cos(a) * 30, fz = VZ + Math.sin(a) * 26;
      const f = new MB();
      f.add(M.woodDark, box(0.15, 1.2, 0.15), -1.2, 0.6, 0); f.add(M.woodDark, box(0.15, 1.2, 0.15), 1.2, 0.6, 0);
      f.add(M.wood, box(2.6, 0.12, 0.08, 2), 0, 0.9, 0, 0, 0, hash2(i, 9) < 0.4 ? 0.3 : 0);
      this.place(f.build(), fx, fz, -a + Math.PI / 2);
    }
    this.banner(VX + 6, VZ + 10, false, 4).rotation.z = 0.25;
    this.torchPost(VX - 3, VZ - 8);
    // supply caches (quest)
    const caches: [string, number, number, Partial<Record<ResKey, number>>][] = [
      ['cache_a', -126, 60, { food: 25, wood: 15 }], ['cache_b', -99, 81, { iron: 12, stone: 10 }], ['cache_c', -136, 81, { food: 15, gold: 25 }],
    ];
    for (const [id, x, z, loot] of caches) this.crate(id, x, z, loot, 'Supply cache');
    this.addNode('granary1', 'food', 18, VX + 14, VZ + 14);
    this.addNode('granary2', 'food', 18, VX - 20, VZ + 2);
    this.addNode('vwood', 'wood', 14, VX + 18, VZ - 14);
    this.noteAt('village', -104, 56);
    this.survivor('edda', 'Edda, the reeve', -114.5, 92.5, 0x5a4a3a);
  }

  crate(id: string, x: number, z: number, loot: Partial<Record<ResKey, number>>, name: string) {
    const mb = new MB();
    mb.add(M.wood, box(1.1, 0.8, 0.8, 1), 0, 0.4, 0);
    mb.add(M.iron, box(1.14, 0.08, 0.84), 0, 0.6, 0);
    mb.add(M.wood, box(1.1, 0.2, 0.8, 1), 0, 0.9, 0, 0.0, 0, 0);
    mb.add(M.woodDark, box(0.8, 0.6, 0.6, 1), 1.0, 0.3, 0.3, 0, 0.4, 0);
    const obj = this.place(mb.build(), x, z, hash2(x | 0, z | 0) * 6);
    G.nav.blockCircle(x, z, 0.3, 1);
    G.interact.add({
      id, x, y: heightAt(x, z) + 1, z, r: 2.8, obj, marker: 'loot',
      label: () => `Search the ${name.toLowerCase()}`,
      enabled: () => !G.flags.crates.includes(id),
      use: () => {
        G.flags.crates.push(id);
        gain(loot);
        G.audio.pickup();
        G.ui.alert(`${name}: ${Object.entries(loot).map(([k, v]) => `+${v} ${RES_NAMES[k as ResKey]}`).join(', ')}`);
        obj.rotation.z = 0.3;
        G.quests.onCrate(id);
      },
    });
  }

  noteAt(id: string, x: number, z: number) {
    const mb = new MB();
    mb.add(M.woodDark, box(0.12, 1.4, 0.12), 0, 0.7, 0);
    mb.add(M.bone, box(0.5, 0.65, 0.02), 0, 1.3, 0.08);
    const obj = this.place(mb.build(), x, z);
    G.interact.add({
      id: `note_${id}`, x, y: heightAt(x, z) + 1.2, z, r: 2.6, obj, marker: 'quest',
      label: () => `Read: ${NOTES[id].title}`,
      enabled: () => true,
      use: () => {
        if (!G.flags.notes.includes(id)) G.flags.notes.push(id);
        G.ui.showLore(NOTES[id].title, NOTES[id].text);
        G.quests.onNote(id);
      },
    });
  }

  survivor(id: string, name: string, x: number, z: number, cloth: number) {
    if (G.flags.survivors.includes(id)) return;
    const h = new Humanoid({ armor: 0x4a4038, cloth, helm: 'hood', skin: 0x9a7b66 });
    h.root.position.set(x, heightAt(x, z), z);
    h.root.rotation.y = rand(0, 6);
    h.update(0.016, 'block', 0, 0);
    h.pivot.position.y = 0.55; h.pivot.rotation.x = 0.4;
    this.scene.add(h.root);
    this.survivorsNpc.set(id, h);
    G.interact.add({
      id: `surv_${id}`, x, y: heightAt(x, z) + 1, z, r: 2.6, obj: h.root, marker: 'quest',
      label: () => `Speak with ${name}`,
      enabled: () => !G.flags.survivors.includes(id),
      use: () => {
        G.flags.survivors.push(id);
        this.scene.remove(h.root);
        G.ui.showLore(name, SURVIVOR_LINES[id] ?? 'Thank you. I will go to the Stronghold.');
        G.audio.chime();
        G.quests.onSurvivor(id);
        G.siege.addWorker(name);
      },
    });
  }

  // ---------- Hollow Banner warcamp ----------
  private warcamp() {
    const CX = 120, CZ = 125;
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2 + 0.3;
      const x = CX + Math.cos(a) * 14, z = CZ + Math.sin(a) * 12;
      const t = new MB();
      t.add(M.tent, new THREE.ConeGeometry(2.6, 3.4, 6, 1, true), 0, 1.7, 0);
      t.add(M.woodDark, box(0.1, 3.8, 0.1), 0, 1.9, 0);
      t.add(M.woodDark, new THREE.CylinderGeometry(0.03, 0.03, 1.4, 4), 0, 3.9, 0);
      this.place(t.build(), x, z, rand(0, 6));
      G.nav.blockCircle(x, z, 1.8, 3.4);
    }
    // ring palisade, broken on the north-west toward the Stronghold
    for (let i = 0; i < 26; i++) {
      const a = i / 26 * Math.PI * 2;
      if (a > 3.6 && a < 4.5) continue;
      const x = CX + Math.cos(a) * 24, z = CZ + Math.sin(a) * 21;
      const p = new MB();
      for (let k = 0; k < 6; k++) p.add(M.woodDark, new THREE.CylinderGeometry(0.18, 0.2, 3 + hash2(i, k), 5), -1.2 + k * 0.48, 1.4, 0, 0.1, 0, 0);
      this.place(p.build(), x, z, -a + Math.PI / 2);
      G.nav.blockCircle(x, z, 1.2, 3);
    }
    // bonfire
    const fire = new MB();
    for (let i = 0; i < 9; i++) fire.add(M.stoneDark, new THREE.DodecahedronGeometry(0.35, 0), Math.cos(i * 0.7) * 1.2, 0.15, Math.sin(i * 0.7) * 1.2);
    for (let i = 0; i < 5; i++) fire.add(M.bark, new THREE.CylinderGeometry(0.12, 0.14, 1.8, 5), 0, 0.5, 0, 0.9, i * 1.25, 0);
    this.place(fire.build(), CX, CZ);
    G.nav.blockCircle(CX, CZ, 1.2, 1);
    this.torch(CX, heightAt(CX, CZ) + 0.7, CZ, 3, true);
    // war table + orders
    const tbl = new MB();
    tbl.add(M.woodDark, box(2.6, 0.12, 1.6, 2), 0, 1.0, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) tbl.add(M.woodDark, box(0.12, 1.0, 0.12), sx * 1.1, 0.5, sz * 0.65);
    tbl.add(M.bone, box(1.2, 0.02, 0.9), 0.2, 1.07, 0, 0, 0.2, 0);
    tbl.add(M.bone, new THREE.SphereGeometry(0.14, 6, 5), -0.9, 1.2, 0.4);
    this.place(tbl.build(), CX + 6, CZ - 4, 0.3);
    G.nav.blockCircle(CX + 6, CZ - 4, 1, 1.2);
    G.interact.add({
      id: 'orders', x: CX + 6, y: heightAt(CX + 6, CZ - 4) + 1.2, z: CZ - 4, r: 3, marker: 'quest',
      label: () => 'Read the war orders', enabled: () => true,
      use: () => { if (!G.flags.notes.includes('orders')) G.flags.notes.push('orders'); G.flags.campScouted = true; G.ui.showLore(NOTES.orders.title, NOTES.orders.text); G.quests.onNote('orders'); },
    });
    for (const [x, z] of [[CX - 10, CZ - 14], [CX + 14, CZ + 2], [CX - 2, CZ + 16], [CX - 22, CZ - 6]]) this.banner(x, z, true, 5);
    // cage with a prisoner
    const cage = new MB();
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; cage.add(M.iron, new THREE.CylinderGeometry(0.04, 0.04, 2.4, 4), Math.cos(a) * 1.1, 1.2, Math.sin(a) * 1.1); }
    cage.add(M.iron, new THREE.TorusGeometry(1.1, 0.05, 4, 12), 0, 2.4, 0, Math.PI / 2, 0, 0);
    cage.add(M.woodDark, new THREE.CylinderGeometry(1.2, 1.2, 0.15, 10), 0, 0.07, 0);
    this.place(cage.build(), CX - 12, CZ + 8);
    this.survivor('tamsin', 'Tamsin, a captured mason', CX - 12, CZ + 8, 0x4a3c30);
    this.crate('camp_chest', CX + 10, CZ + 8, { iron: 20, gold: 40, aether: 1 }, 'War chest');
    for (let i = 0; i < 3; i++) this.torchPost(CX - 16 + i * 14, CZ - 18 + (i % 2) * 6);
  }

  // ---------- quarry ----------
  private quarry() {
    const QX = -80, QZ = -95;
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * 1.1 + i * 0.32;
      const x = QX + Math.cos(a) * 22, z = QZ + Math.sin(a) * 20;
      const cliff = new MB();
      cliff.add(M.rock, World.boulderGeo(10 + i, 4), 0, 2, 0, 0, 0, 0, 5.5, 7 + i, 3.5);
      cliff.add(M.rock, World.boulderGeo(20 + i, 3), 2.5, 7 + i, -0.5, 0.3, 0.4, 0, 3.4, 3, 2.6);
      this.place(cliff.build(), x, z, -a + Math.PI / 2, 1);
      G.nav.blockCircle(x, z, 3.5, 12);
    }
    const crane = new MB();
    crane.add(M.woodDark, box(0.3, 7, 0.3), 0, 3.5, 0);
    crane.add(M.woodDark, box(5, 0.25, 0.25), 1.8, 6.6, 0, 0, 0, -0.15);
    crane.add(M.rope, box(0.04, 3, 0.04), 4.0, 5.0, 0);
    crane.add(M.stone, box(1, 0.8, 0.8, 1), 4.0, 3.2, 0);
    this.place(crane.build(), QX + 6, QZ + 4, 0.4);
    G.nav.blockCircle(QX + 6, QZ + 4, 0.5, 7);
    const hut = new MB();
    hut.add(M.wood, box(4, 2.6, 3.2, 2), 0, 1.3, 0);
    hut.add(M.thatch, prism(3.8, 1.6, 4.6), 0, 2.6, 0, 0, Math.PI / 2, 0);
    this.place(hut.build(), QX + 14, QZ - 2, 0.2);
    this.blockBox(QX + 14, QZ - 2, 4, 3.2, 4);
    for (let i = 0; i < 4; i++) this.addNode(`stone${i}`, 'stone', 16, QX - 8 + i * 6, QZ - 8 + (i % 2) * 5);
    for (let i = 0; i < 3; i++) this.addNode(`iron${i}`, 'iron', 9, QX - 14 + i * 7, QZ - 14, 2.2);
    this.noteAt('quarry', QX + 11, QZ + 1);
    this.survivor('bran', 'Bran, a hunter\'s son', QX + 16, QZ + 2, 0x3a4a3a);
    this.torchPost(QX + 10, QZ + 6);
  }

  // ---------- Sunken Ruins ----------
  private ruins() {
    const RX = -150, RZ = -35;
    for (let i = 0; i < 11; i++) {
      const a = i / 11 * Math.PI * 2;
      const x = RX + Math.cos(a) * 12, z = RZ + Math.sin(a) * 12;
      const fallen = hash2(i, 77) < 0.3;
      const st = new MB();
      if (fallen) st.add(M.keep, box(1.2, 4.6, 0.9, 3), 0, 0.45, 0, Math.PI / 2 - 0.1, 0, 0.1);
      else { st.add(M.keep, box(1.3, 5 + hash2(i, 3) * 2, 1, 3), 0, 2.4, 0, 0, 0, (hash2(i, 4) - 0.5) * 0.15); st.add(M.keep, box(1.5, 0.4, 1.2, 3), 0, 5.3, 0); }
      this.place(st.build(), x, z, -a, 0.3);
      G.nav.blockCircle(x, z, 0.8, 6);
    }
    // arch
    const arch = new MB();
    for (const sx of [-1, 1]) arch.add(M.keep, box(1.2, 7, 1.2, 3), sx * 2.8, 3.3, 0);
    arch.add(M.keep, box(7.2, 1.2, 1.4, 3), 0, 7.2, 0, 0, 0, 0.06);
    this.place(arch.build(), RX + 18, RZ + 2, Math.PI / 2);
    G.nav.blockCircle(RX + 18, RZ - 0.8, 0.8, 8); G.nav.blockCircle(RX + 18, RZ + 4.8, 0.8, 8);
    // columns
    for (let i = 0; i < 6; i++) {
      const x = RX - 6 + (i % 3) * 6, z = RZ - 18 + Math.floor(i / 3) * 4;
      const c = new MB();
      const h = 1.5 + hash2(i, 12) * 5;
      c.add(M.keep, new THREE.CylinderGeometry(0.6, 0.7, h, 10), 0, h / 2, 0);
      c.add(M.keep, box(1.6, 0.4, 1.6, 2), 0, 0.2, 0);
      this.place(c.build(), x, z);
      G.nav.blockCircle(x, z, 0.7, h);
    }
    // pedestal + Sunstone
    const ped = new MB();
    ped.add(M.keep, new THREE.CylinderGeometry(1.4, 1.8, 0.6, 8), 0, 0.3, 0);
    ped.add(M.keep, new THREE.CylinderGeometry(0.6, 0.8, 1.2, 8), 0, 1.2, 0);
    this.place(ped.build(), RX, RZ);
    G.nav.blockCircle(RX, RZ, 1.2, 1.8);
    this.artefact = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), M.artefact);
    this.artefact.position.set(RX, heightAt(RX, RZ) + 2.4, RZ);
    this.root.add(this.artefact);
    const al = new THREE.PointLight(0xffb050, 6, 14, 1.8);
    al.position.copy(this.artefact.position);
    this.artefact.add(al); al.position.set(0, 0, 0);
    this.artefact.visible = !G.flags.artefact;
    G.interact.add({
      id: 'artefact', x: RX, y: heightAt(RX, RZ) + 2, z: RZ, r: 3.2, marker: 'quest',
      label: () => 'Take the Sunstone Fragment', enabled: () => !G.flags.artefact,
      use: () => {
        G.flags.artefact = true;
        this.artefact!.visible = false;
        gain({ aether: 3 });
        G.audio.chime();
        G.ui.cinematic('The Sunstone Fragment', 'Warm as a coal. Your watchtowers will burn brighter for it.', 3.5);
        G.quests.onArtefact();
      },
    });
    this.noteAt('ruins', RX + 9, RZ - 6);
    this.addNode('aether0', 'aether', 1, RX - 8, RZ + 8, 2.4);
    this.addNode('aether1', 'aether', 1, RX + 6, RZ + 9, 2.4);
  }

  // ---------- Wolfjaw Pass ----------
  private pass() {
    for (const [x, z] of [[8, -122], [32, -126], [14, -150], [28, -160]] as const) {
      this.banner(x, z, true, 5);
      const sk = new MB();
      for (let i = 0; i < 5; i++) sk.add(M.bone, new THREE.SphereGeometry(0.18, 6, 5), (i % 3 - 1) * 0.35, 0.18 + Math.floor(i / 3) * 0.3, (i % 2) * 0.3);
      sk.add(M.woodDark, box(0.1, 2.4, 0.1), 0.8, 1.2, 0);
      sk.add(M.bone, new THREE.SphereGeometry(0.2, 6, 5), 0.8, 2.5, 0);
      this.place(sk.build(), x + 2, z + 1);
    }
    for (const [x, z] of [[20, -132], [24, -170]] as const) {
      const wf = new MB();
      wf.add(M.iron, new THREE.CylinderGeometry(0.8, 0.4, 0.8, 8), 0, 2.2, 0);
      for (let i = 0; i < 3; i++) wf.add(M.woodDark, box(0.15, 2.2, 0.15), Math.cos(i * 2.1) * 0.5, 1.0, Math.sin(i * 2.1) * 0.5, Math.cos(i * 2.1) * 0.25, 0, Math.sin(i * 2.1) * 0.25);
      this.place(wf.build(), x, z);
      this.torch(x, heightAt(x, z) + 2.8, z, 2.6, true);
      G.nav.blockCircle(x, z, 0.8, 3);
    }
  }

  private forestBits() {
    const FX = 105, FZ = -25;
    const spots: [number, number][] = [[FX - 40, FZ + 20], [FX - 30, FZ - 25], [FX - 6, FZ + 34], [FX + 20, FZ - 4], [FX - 14, FZ - 8], [FX + 6, FZ - 40]];
    spots.forEach(([x, z], i) => this.addNode(`logs${i}`, 'wood', 16, x, z, 1.8));
    // hunter's lean-to
    const lt = new MB();
    lt.add(M.woodDark, box(3.6, 0.15, 2.6, 2), 0, 1.4, 0, 0.5, 0, 0);
    lt.add(M.woodDark, box(0.15, 2.4, 0.15), -1.7, 1.2, 1);
    lt.add(M.woodDark, box(0.15, 2.4, 0.15), 1.7, 1.2, 1);
    for (let i = 0; i < 3; i++) lt.add(M.bone, new THREE.ConeGeometry(0.05, 0.6, 4), -0.8 + i * 0.7, 2.2, 1.1, Math.PI, 0, 0);
    this.place(lt.build(), FX - 18, FZ + 4, 1.2);
    this.noteAt('forest', FX - 15, FZ + 6);
    this.addNode('venison', 'food', 14, FX - 20, FZ + 8);
  }

  // ---------- camp used when the Stronghold falls ----------
  private exile() {
    const mb = new MB();
    mb.add(M.tent, new THREE.ConeGeometry(2.4, 3, 5, 1, true), 0, 1.5, 0);
    mb.add(M.woodDark, box(0.1, 3.4, 0.1), 0, 1.7, 0);
    for (let i = 0; i < 8; i++) mb.add(M.stoneDark, new THREE.DodecahedronGeometry(0.25, 0), 4 + Math.cos(i * 0.8) * 0.8, 0.1, 2 + Math.sin(i * 0.8) * 0.8);
    mb.add(M.bark, new THREE.CylinderGeometry(0.1, 0.12, 1.4, 5), 4, 0.3, 2, 0.9, 0, 0);
    mb.add(M.bark, new THREE.CylinderGeometry(0.1, 0.12, 1.4, 5), 4, 0.3, 2, 0.9, 1.6, 0);
    const g = mb.build();
    this.exileCamp.add(g);
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(1, 2, 1, 4), M.banner);
    ban.geometry.translate(0, -1, 0);
    ban.position.set(-3, 4, 0); this.waving.push(ban);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.4, 5), M.woodDark); pole.position.set(-3, 2.2, -0.05);
    this.exileCamp.add(ban, pole);
    this.exileCamp.position.set(this.campX, heightAt(this.campX, this.campZ), this.campZ);
    this.exileCamp.visible = false;
    this.root.add(this.exileCamp);
    const fireT = this.torch(this.campX + 4, heightAt(this.campX + 4, this.campZ + 2) + 0.4, this.campZ + 2, 1.6, true);
    fireT.s = 0; // hidden until the camp is used
    G.interact.add({
      id: 'exile', x: this.campX - 3, y: heightAt(this.campX, this.campZ) + 1, z: this.campZ, r: 3.5, marker: 'quest',
      label: () => 'Rally the survivors (recruit)', enabled: () => G.flags.owner === 'enemy',
      use: () => G.ui.open('troops'),
    });
  }

  setExile(on: boolean) {
    this.exileCamp.visible = on;
    const t = this.torches.find((x) => Math.abs(x.x - (this.campX + 4)) < 0.1);
    if (t) t.s = on ? 1.6 : 0;
  }

  update(dt: number, night: number) {
    const el = G.time.elapsed;
    const occupied = G.flags.owner === 'enemy';
    for (const t of this.torches) {
      if (t.s < 0) { if (Math.random() < dt * 3) G.fx.smoke(t.x, t.y, t.z, 1.2); continue; }
      if (t.s === 0) { if (t.light) t.light.intensity = 0; continue; }
      if (Math.random() < dt * 14 * t.s) G.fx.fire(t.x, t.y, t.z, t.s);
      if (t.light) {
        const flick = 0.85 + Math.sin(el * 13 + t.x) * 0.08 + Math.sin(el * 23.7 + t.z) * 0.07;
        t.light.intensity = t.base * 14 * flick * (0.08 + night * 1.1); // a glow by day, the scene's warm pools by night
        t.light.color.setHex(t.fort && occupied ? 0xff4a2a : 0xff9a4a);
      }
    }
    for (const w of this.waving) {
      const p = w.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, Math.sin(el * 2.4 + y * 2 + w.id) * 0.12 * (-y / 2)); }
      p.needsUpdate = true;
    }
    for (const n of this.nodes) if (!n.obj.visible && n.respawnAt <= el) n.obj.visible = true;
    for (const n of this.nodes) if (n.res === 'aether' && n.obj.visible && Math.random() < dt * 4) G.fx.magic(n.x, heightAt(n.x, n.z) + 1, n.z, 0.4, 0.8, 1);
    if (this.artefact && this.artefact.visible) {
      this.artefact.rotation.y += dt; this.artefact.position.y += Math.sin(el * 2) * 0.003;
      if (Math.random() < dt * 8) G.fx.magic(this.artefact.position.x, this.artefact.position.y, this.artefact.position.z, 1, 0.7, 0.3);
    }
  }
}

const SURVIVOR_LINES: Record<string, string> = {
  edda: 'You came from the Stronghold? Then it still stands. I wrote to the Warden — I suppose that is you now. They asked about a stone that breathes. I will go to your walls. Others will follow if they see your banner.',
  bran: 'My father went back for the deer and did not come home. There are tunnels under this quarry, old ones. They run toward your fortress. I can work stone. Take me with you.',
  tamsin: 'They kept me to fix their rams. I know how they think: they hit where the wall is weakest and send the crawlers where it is tallest. Patch the east face before anything else.',
};

export { REGIONS, HALF, cellOf };
