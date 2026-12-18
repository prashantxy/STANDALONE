import * as THREE from 'three';
import { MB, box } from '../world/builder';
import { M } from '../world/materials';
import { damp } from '../core/util';

export type WeaponKind = 'sword' | 'axe' | 'spear' | 'bow' | 'cleaver' | 'maul' | 'dagger' | 'torch' | 'none';

export interface Look {
  armor: number; cloth: number; skin?: number; trim?: number;
  helm: 'knight' | 'horned' | 'hood' | 'spiked' | 'bare' | 'skull' | 'kabuto' | 'jingasa' | 'shinobi' | 'oni';
  /** Layered lamellar plates: sode on the shoulders, kusazuri skirt. */
  samurai?: boolean; crest?: number; mask?: boolean; sashimono?: THREE.Material;
  /** Odoshi: the colours of the silk lacing, row by row, top to bottom. */
  odoshi?: number[];
  crestKind?: 'kuwagata' | 'antler' | 'horns' | 'crescent' | 'rabbit' | 'sun';
  /** Crest disc on the chest. */
  mon?: number;
  /** Wide pleated trousers. */
  hakama?: number;
  eyes?: number; scale?: number; bulk?: number; shield?: boolean; cloak?: boolean; cloakColor?: number;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
/** Lacquered lamellar plates laced in coloured silk rows (odoshi). */
function odoshiMat(colors: number[], plate: number) {
  const k = `odoshi|${colors.join(',')}|${plate}`;
  if (matCache.has(k)) return matCache.get(k)!;
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const rows = 8, rh = S / rows;
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh, col = r < rows - 2 || colors.length < 2 ? colors[0] : colors[1 + ((r - rows + 2) % (colors.length - 1))];
    // silk: tight vertical threads, alternately lit, so the row reads as woven cord, not a pattern
    g.fillStyle = hex(col); g.fillRect(0, y0, S, rh);
    for (let x = 0; x < S; x += 4) {
      g.fillStyle = x % 8 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.16)'; g.fillRect(x, y0, 2, rh);
    }
    const sh = g.createLinearGradient(0, y0, 0, y0 + rh);
    sh.addColorStop(0, 'rgba(255,255,255,0.12)'); sh.addColorStop(0.6, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = sh; g.fillRect(0, y0, S, rh);
    // the lacquered top edge of each lame shows above the lacing
    g.fillStyle = hex(plate); g.fillRect(0, y0, S, 7);
    g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(0, y0 + 1, S, 1);
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, y0 + 7, S, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.repeat.set(3, 1);
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.62, metalness: 0.05, side: THREE.DoubleSide });
  matCache.set(k, m);
  return m;
}
/** Open curved band: a slice of a cone, the building block of every lamellar part. */
function band(rTop: number, rBot: number, h: number, start: number, len: number, seg = 10) {
  return new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, true, start, len);
}
function mat(color: number, rough = 0.8, metal = 0.1) {
  const k = `${color}|${rough}|${metal}`;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
  return matCache.get(k)!;
}

export function makeWeapon(kind: WeaponKind, glowMat?: THREE.MeshStandardMaterial): THREE.Group {
  const mb = new MB();
  const blade = glowMat ?? M.steel;
  switch (kind) {
    case 'sword': { // katana: long tsuka with wrap, round tsuba, curved blade
      mb.add(M.cloth, new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), 0, 0, 0);
      for (let i = 0; i < 4; i++) mb.add(M.gold, new THREE.TorusGeometry(0.031, 0.006, 4, 8), 0, -0.1 + i * 0.065, 0, Math.PI / 2, 0, 0);
      mb.add(M.iron, new THREE.CylinderGeometry(0.075, 0.075, 0.018, 10), 0, 0.16, 0);
      for (let i = 0; i < 8; i++) { const t = i / 8, y = 0.2 + t * 0.92; mb.add(blade, box(0.038 - t * 0.008, 0.125, 0.012), 0.012 + t * t * 0.09, y + 0.06, 0, 0, 0, -0.08 - t * 0.1); }
      mb.add(blade, new THREE.ConeGeometry(0.02, 0.12, 4), 0.1, 1.18, 0, 0, Math.PI / 4, -0.35, 1, 1, 0.35);
      break;
    }
    case 'axe': // naginata: long haft, curved blade
      mb.add(M.lacquer, new THREE.CylinderGeometry(0.026, 0.03, 1.9, 6), 0, 0.55, 0);
      mb.add(M.iron, new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), 0, 1.5, 0);
      for (let i = 0; i < 6; i++) { const t = i / 6; mb.add(blade, box(0.06 - t * 0.02, 0.1, 0.014), 0.015 + t * t * 0.1, 1.56 + t * 0.55, 0, 0, 0, -0.12 - t * 0.2); }
      break;
    case 'spear': // yari: straight blade, lacquered shaft, red tassel
      mb.add(M.lacquer, new THREE.CylinderGeometry(0.024, 0.028, 2.4, 6), 0, 0.55, 0);
      mb.add(blade, new THREE.ConeGeometry(0.035, 0.44, 3), 0, 1.97, 0, 0, 0, 0, 1, 1, 0.5);
      mb.add(M.iron, new THREE.CylinderGeometry(0.032, 0.032, 0.12, 6), 0, 1.72, 0);
      mb.add(M.clanBanner.kurenai, new THREE.ConeGeometry(0.07, 0.16, 7), 0, 1.62, 0);
      break;
    case 'bow': { // yumi: tall, asymmetric, grip below centre
      const g = new THREE.TorusGeometry(1.0, 0.018, 4, 22, Math.PI * 0.6);
      mb.add(M.kuro, g, -0.62, 0.32, 0.05, 0, 0, -Math.PI * 0.3);
      mb.add(M.rope, box(0.005, 1.62, 0.005), 0.12, 0.32, 0.05);
      mb.add(M.cloth, new THREE.CylinderGeometry(0.03, 0.03, 0.14, 6), 0.36, 0, 0.05);
      break;
    }
    case 'cleaver': // uchigatana with black lacquer
      mb.add(M.kuro, new THREE.CylinderGeometry(0.028, 0.028, 0.24, 6), 0, 0, 0);
      mb.add(M.iron, new THREE.CylinderGeometry(0.06, 0.06, 0.016, 8), 0, 0.13, 0);
      for (let i = 0; i < 6; i++) { const t = i / 6; mb.add(blade === M.steel ? M.darkSteel : blade, box(0.034, 0.13, 0.011), t * t * 0.07, 0.2 + t * 0.72, 0, 0, 0, -0.1 - t * 0.1); }
      break;
    case 'maul': // kanabo: iron-studded war club
      mb.add(M.kuro, new THREE.CylinderGeometry(0.035, 0.03, 0.5, 6), 0, 0.1, 0);
      mb.add(M.kuro, new THREE.CylinderGeometry(0.11, 0.06, 1.1, 8), 0, 0.85, 0);
      for (let i = 0; i < 18; i++) { const a = i * 2.4, y = 0.5 + (i % 6) * 0.13; mb.add(M.iron, new THREE.ConeGeometry(0.02, 0.06, 4), Math.cos(a) * 0.1, y, Math.sin(a) * 0.1, Math.sin(a) * 1.57, 0, -Math.cos(a) * 1.57); }
      break;
    case 'dagger': // tanto / kunai
      mb.add(M.cloth, new THREE.CylinderGeometry(0.022, 0.022, 0.15, 6), 0, 0, 0);
      mb.add(M.iron, new THREE.TorusGeometry(0.03, 0.007, 4, 8), 0, -0.1, 0);
      mb.add(blade === M.steel ? M.darkSteel : blade, new THREE.ConeGeometry(0.03, 0.38, 4), 0, 0.27, 0, 0, Math.PI / 4, 0, 1, 1, 0.3);
      break;
    case 'torch':
      mb.add(M.woodDark, new THREE.CylinderGeometry(0.03, 0.035, 0.6, 6), 0, 0.15, 0);
      mb.add(M.flame, new THREE.SphereGeometry(0.09, 6, 5), 0, 0.5, 0, 0, 0, 0, 1, 1.5, 1);
      break;
    case 'none':
      break;
  }
  const g = mb.build(true, false);
  g.rotation.x = Math.PI / 2;
  return g;
}

/** Pose targets for each limb, rotation in radians. */
interface Pose { armRx: number; armRy: number; armRz: number; armLx: number; armLz: number; torsoY: number; torsoX: number; legL: number; legR: number; bodyX: number; bodyDrop: number; lunge: number }
const P0: Pose = { armRx: 0, armRy: 0, armRz: 0, armLx: 0, armLz: 0, torsoY: 0, torsoX: 0, legL: 0, legR: 0, bodyX: 0, bodyDrop: 0, lunge: 0 };

export type Act = 'idle' | 'move' | 'slashR' | 'slashL' | 'overhead' | 'thrust' | 'block' | 'bow' | 'hit' | 'dead' | 'roll' | 'climb' | 'gather' | 'cast' | 'fly';

/** Attack phases on p∈[0,1]: wind-up to .45, strike to .65, recover to 1. */
const seg = (p: number, a: number, b: number) => Math.min(1, Math.max(0, (p - a) / (b - a)));
const ease = (t: number) => t * t * (3 - 2 * t);

export class Humanoid {
  root = new THREE.Group();
  body = new THREE.Group();
  pivot = new THREE.Group();
  torso = new THREE.Group();
  head = new THREE.Group();
  armL = new THREE.Group();
  armR = new THREE.Group();
  legL = new THREE.Group();
  legR = new THREE.Group();
  hand = new THREE.Group();
  handL = new THREE.Group();
  cloak: THREE.Mesh | null = null;
  weapon: THREE.Object3D | null = null;
  weaponKind: WeaponKind = 'none';
  glow: THREE.MeshStandardMaterial;
  walk = 0;
  cur: Pose = { ...P0 };
  scale: number;

  constructor(public look: Look) {
    const s = (this.scale = look.scale ?? 1);
    const bulk = look.bulk ?? 1;
    const armor = mat(look.armor, 0.45, 0.65);
    const cloth = mat(look.cloth, 0.95, 0);
    const skin = mat(look.skin ?? 0x8a6e5c, 0.8, 0);
    const trim = mat(look.trim ?? 0x6b5a3a, 0.5, 0.6);
    const dark = mat(0x1d1a17, 0.9, 0);
    this.glow = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.3, metalness: 0.9, emissive: 0xff2200, emissiveIntensity: 0 });

    // legs
    for (const [leg, sx] of [[this.legL, -1], [this.legR, 1]] as const) {
      const mb = new MB();
      if (look.samurai) {
        const hk = mat(look.hakama ?? look.cloth, 0.92, 0);
        const lace = look.odoshi ? odoshiMat(look.odoshi, look.armor) : armor;
        // hakama: wide pleated trousers, gathered at the shin
        mb.add(hk, new THREE.CylinderGeometry(0.12 * bulk, 0.18 * bulk, 0.5, 12), 0, -0.3, 0);
        for (let i = 0; i < 4; i++) mb.add(dark, box(0.005, 0.46, 0.012), (i - 1.5) * 0.06 * bulk, -0.31, 0.16 * bulk, -0.12, 0, 0);
        // haidate: laced thigh apron over the front
        mb.add(lace, band(0.15 * bulk, 0.17 * bulk, 0.26, -0.9, 1.8, 8), 0, -0.17, 0.01);
        // suneate: lacquered shin guards with gilt splints
        mb.add(armor, new THREE.CylinderGeometry(0.085 * bulk, 0.07 * bulk, 0.3, 10), 0, -0.68, 0);
        for (const i of [-1, 1]) mb.add(trim, box(0.01, 0.24, 0.01), i * 0.035, -0.68, 0.078 * bulk);
        // tabi and waraji
        mb.add(mat(0x2a2420, 0.95, 0), new THREE.CapsuleGeometry(0.05, 0.12, 3, 8), 0, -0.875, 0.05, Math.PI / 2, 0, 0, 1, 1, 0.7);
        mb.add(mat(0x6b5a3a, 1, 0), box(0.13, 0.025, 0.27), 0, -0.915, 0.06);
      } else if (look.hakama !== undefined) {
        const hk = mat(look.hakama, 0.9, 0);
        mb.add(hk, new THREE.CylinderGeometry(0.11 * bulk, 0.17 * bulk, 0.62, 8), 0, -0.36, 0);
        for (let i = 0; i < 3; i++) mb.add(dark, box(0.006, 0.55, 0.01), (i - 1) * 0.07 * bulk, -0.38, 0.14 * bulk);
        mb.add(armor, box(0.19 * bulk, 0.2, 0.19 * bulk), 0, -0.72, 0.02);
      } else {
        mb.add(cloth, new THREE.CapsuleGeometry(0.1 * bulk, 0.55, 3, 7), 0, -0.4, 0);
        mb.add(armor, box(0.2 * bulk, 0.28, 0.2 * bulk), 0, -0.55, 0.02);
      }
      if (!look.samurai) mb.add(dark, box(0.17 * bulk, 0.16, 0.3), 0, -0.86, 0.05);
      leg.add(mb.build());
      leg.position.set(sx * 0.12 * bulk, 0.95, 0);
      this.body.add(leg);
    }
    // torso
    {
      const mb = new MB();
      if (look.samurai) mb.add(cloth, new THREE.CapsuleGeometry(0.16 * bulk, 0.3, 3, 8), 0, 0.3, 0, 0, 0, 0, 1, 1, 0.75);
      else mb.add(cloth, new THREE.CapsuleGeometry(0.2 * bulk, 0.3, 3, 8), 0, 0.3, 0);
      if (!look.samurai) {
        mb.add(armor, box(0.46 * bulk, 0.42, 0.3 * bulk), 0, 0.42, 0.01);
        mb.add(trim, box(0.48 * bulk, 0.08, 0.32 * bulk), 0, 0.12, 0);
        mb.add(cloth, box(0.36 * bulk, 0.5, 0.03), 0, -0.05, 0.16 * bulk);
        for (const sx of [-1, 1]) mb.add(armor, new THREE.SphereGeometry(0.13 * bulk, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2), sx * 0.27 * bulk, 0.6, 0, 0, 0, sx * -0.35);
      } else {
        const lace = look.odoshi ? odoshiMat(look.odoshi, look.armor) : armor;
        const Z = 0.8; // the dō is an oval, deeper side to side than front to back
        // dō: tapered laced cuirass, wider at the chest
        mb.add(lace, band(0.27 * bulk, 0.235 * bulk, 0.44, 0, Math.PI * 2, 18), 0, 0.4, 0, 0, 0, 0, 1, 1, Z);
        // munaita: solid lacquered breastplate on top, gilt edge, and the back plate
        mb.add(armor, band(0.275 * bulk, 0.272 * bulk, 0.1, -0.85, 1.7, 10), 0, 0.665, 0, 0, 0, 0, 1, 1, Z);
        mb.add(armor, band(0.275 * bulk, 0.272 * bulk, 0.1, Math.PI - 0.85, 1.7, 10), 0, 0.665, 0, 0, 0, 0, 1, 1, Z);
        mb.add(trim, band(0.278 * bulk, 0.278 * bulk, 0.014, 0, Math.PI * 2, 18), 0, 0.716, 0, 0, 0, 0, 1, 1, Z);
        // watagami: shoulder straps
        for (const sx of [-1, 1]) mb.add(armor, box(0.1 * bulk, 0.035, 0.3 * bulk), sx * 0.15 * bulk, 0.72, 0);
        // uwa-obi: cord belt at the waist
        mb.add(mat(look.cloth, 0.9, 0), band(0.24 * bulk, 0.24 * bulk, 0.05, 0, Math.PI * 2, 18), 0, 0.17, 0, 0, 0, 0, 1, 1, Z * 1.02);
        if (look.mon !== undefined) mb.add(trim, new THREE.CylinderGeometry(0.045, 0.045, 0.01, 16), 0, 0.665, 0.205 * bulk, Math.PI / 2 - 0.08, 0, 0);
        // kusazuri: three tiers of laced lames in six hanging panels, flaring over the hips
        for (let i = 0; i < 6; i++) {
          const st = (i / 6) * Math.PI * 2 + 0.05, len = (Math.PI * 2) / 6 - 0.1;
          for (let k = 0; k < 3; k++) mb.add(lace, band((0.245 + k * 0.02) * bulk, (0.275 + k * 0.026) * bulk, 0.12, st, len, 4), 0, 0.09 - k * 0.1, 0, 0, 0, 0, 1, 1, Z * 1.05);
        }
      }
      this.torso.add(mb.build());
      this.torso.position.y = 0.95;
      if (look.sashimono) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.3, 5), M.kuro);
        pole.position.set(0, 0.85, -0.22 * bulk);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.68), look.sashimono);
        flag.position.set(0.17, 0.26, 0); flag.rotation.y = Math.PI / 2 * 0;
        pole.add(flag);
        this.torso.add(pole);
      }
      this.body.add(this.torso);
    }
    // head + helmet
    {
      const mb = new MB();
      mb.add(skin, new THREE.SphereGeometry(0.12, 8, 7), 0, 0.12, 0.01);
      switch (look.helm) {
        case 'knight':
          mb.add(armor, new THREE.CylinderGeometry(0.145, 0.15, 0.24, 9), 0, 0.14, 0);
          mb.add(armor, new THREE.SphereGeometry(0.146, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.26, 0);
          mb.add(dark, box(0.2, 0.03, 0.04), 0, 0.15, 0.135);
          mb.add(trim, box(0.03, 0.26, 0.3), 0, 0.28, 0);
          break;
        case 'horned':
          mb.add(armor, new THREE.SphereGeometry(0.155, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.6), 0, 0.14, 0);
          mb.add(armor, box(0.06, 0.2, 0.04), 0, 0.08, 0.14);
          for (const sx of [-1, 1]) mb.add(mat(0xb8ae98, 0.7, 0), new THREE.ConeGeometry(0.045, 0.32, 6), sx * 0.17, 0.3, 0, 0, 0, sx * -0.9);
          break;
        case 'spiked':
          mb.add(armor, new THREE.CylinderGeometry(0.15, 0.16, 0.26, 8), 0, 0.14, 0);
          for (let i = 0; i < 5; i++) mb.add(armor, new THREE.ConeGeometry(0.03, 0.22, 4), Math.sin(i * 1.26) * 0.1, 0.34, Math.cos(i * 1.26) * 0.1);
          break;
        case 'hood':
          mb.add(cloth, new THREE.SphereGeometry(0.16, 9, 7, 0, Math.PI * 2, 0, Math.PI * 0.62), 0, 0.12, -0.015);
          mb.add(cloth, new THREE.ConeGeometry(0.1, 0.18, 6), 0, 0.26, -0.08, -0.5, 0, 0);
          break;
        case 'skull':
          mb.add(mat(0xc9bfa8, 0.7, 0), new THREE.SphereGeometry(0.135, 8, 7), 0, 0.13, 0.01);
          mb.add(cloth, new THREE.SphereGeometry(0.17, 9, 7, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.12, -0.03);
          break;
        case 'kabuto': {
          // hachi: riveted bowl with raised ridges (suji) and the tehen ring at the crown
          mb.add(armor, new THREE.SphereGeometry(0.162, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), 0, 0.15, 0, 0, 0, 0, 1, 0.92, 1.04);
          for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; mb.add(armor, new THREE.TorusGeometry(0.163, 0.004, 3, 10, Math.PI / 2), 0, 0.15, 0, 0, a, Math.PI / 2, 1, 0.92, 1); }
          mb.add(trim, new THREE.TorusGeometry(0.028, 0.008, 4, 12), 0, 0.3, 0, Math.PI / 2, 0, 0);
          // mabizashi: the visor brim over the eyes
          mb.add(armor, new THREE.CylinderGeometry(0.168, 0.2, 0.016, 16, 1, false, -1.0, 2.0), 0, 0.155, 0.005, 0.18, 0, 0);
          mb.add(trim, band(0.2, 0.2, 0.012, -1.0, 2.0, 12), 0, 0.147, 0.008, 0.18, 0, 0);
          // shikoro: four laced lames sweeping out over the neck and shoulders
          const sk = look.odoshi ? odoshiMat(look.odoshi, look.armor) : armor;
          for (let k = 0; k < 4; k++) mb.add(sk, band(0.17 + k * 0.04, 0.205 + k * 0.045, 0.06, Math.PI * 0.3, Math.PI * 1.4, 14), 0, 0.13 - k * 0.05, -0.01);
          // fukigaeshi: the turned-back wings, gilt-edged
          for (const sx of [-1, 1]) { mb.add(armor, box(0.1, 0.11, 0.014), sx * 0.19, 0.12, 0.1, 0, sx * 1.15, sx * 0.12); mb.add(trim, box(0.104, 0.012, 0.018), sx * 0.19, 0.175, 0.1, 0, sx * 1.15, sx * 0.12); }
          const crest = mat(look.crest ?? 0xd4a64a, 0.3, 0.9);
          switch (look.crestKind ?? 'kuwagata') {
            case 'kuwagata':
              for (const sx of [-1, 1]) mb.add(crest, box(0.02, 0.26, 0.012), sx * 0.08, 0.34, 0.15, 0, 0, sx * -0.55);
              break;
            case 'antler':
              for (const sx of [-1, 1]) {
                mb.add(crest, new THREE.CylinderGeometry(0.012, 0.02, 0.42, 5), sx * 0.12, 0.42, 0.06, 0, 0, sx * -0.35);
                for (let t = 0; t < 3; t++) mb.add(crest, new THREE.CylinderGeometry(0.008, 0.013, 0.16, 4), sx * (0.13 + t * 0.045), 0.38 + t * 0.09, 0.06, 0, 0, sx * (0.6 - t * 0.2));
              }
              break;
            case 'horns':
              for (const sx of [-1, 1]) mb.add(crest, new THREE.TorusGeometry(0.17, 0.022, 5, 12, Math.PI * 0.75), sx * 0.1, 0.27, 0.04, 0, sx < 0 ? Math.PI : 0, -0.25);
              break;
            case 'crescent':
              mb.add(crest, new THREE.TorusGeometry(0.2, 0.016, 4, 18, Math.PI * 0.9), 0, 0.2, 0.16, 0, 0, Math.PI * 0.05);
              break;
            case 'rabbit':
              for (const sx of [-1, 1]) mb.add(crest, new THREE.SphereGeometry(0.05, 7, 6), sx * 0.06, 0.48, 0.0, 0, 0, sx * -0.15, 0.7, 3.6, 0.3);
              break;
            case 'sun':
              mb.add(mat(0xc8281e, 0.4, 0.2), new THREE.CylinderGeometry(0.12, 0.12, 0.012, 18), 0, 0.36, 0.12, Math.PI / 2, 0, 0);
              mb.add(crest, new THREE.TorusGeometry(0.125, 0.012, 4, 20), 0, 0.36, 0.12);
              break;
          }
          mb.add(crest, new THREE.CylinderGeometry(0.03, 0.03, 0.01, 8), 0, 0.22, 0.155, Math.PI / 2, 0, 0);
          if (look.mask !== false) {
            // menpō: lacquered half-mask over nose, cheeks and chin, with a laced throat guard
            const mk = mat(0x2a1714, 0.38, 0.15);
            mb.add(mk, band(0.128, 0.098, 0.12, -1.25, 2.5, 12), 0, 0.055, 0.012);
            mb.add(mk, new THREE.ConeGeometry(0.022, 0.05, 4), 0, 0.105, 0.135, -0.35, Math.PI / 4, 0);
            mb.add(mat(0xd8cfbc, 0.6, 0), box(0.07, 0.008, 0.01), 0, 0.075, 0.13);
            mb.add(mk, new THREE.SphereGeometry(0.03, 6, 4), 0, 0.0, 0.1, 0, 0, 0, 1.2, 0.8, 1);
            const yk = look.odoshi ? odoshiMat(look.odoshi, look.armor) : armor;
            for (let k = 0; k < 2; k++) mb.add(yk, band(0.11 + k * 0.02, 0.13 + k * 0.025, 0.045, -1.2, 2.4, 10), 0, -0.01 - k * 0.042, 0.005);
          }
          break;
        }
        case 'jingasa':
          mb.add(mat(0x1d1a18, 0.45, 0.2), new THREE.ConeGeometry(0.3, 0.13, 14), 0, 0.29, 0);
          mb.add(trim, new THREE.CylinderGeometry(0.035, 0.035, 0.01, 8), 0, 0.33, 0.12, -0.85, 0, 0);
          mb.add(cloth, box(0.24, 0.07, 0.26), 0, 0.17, 0);
          break;
        case 'shinobi':
          mb.add(mat(0x121216, 1, 0), new THREE.SphereGeometry(0.15, 9, 7), 0, 0.13, -0.005);
          mb.add(mat(0x121216, 1, 0), box(0.2, 0.08, 0.06), 0, 0.08, 0.1);
          mb.add(skin, box(0.18, 0.04, 0.03), 0, 0.15, 0.125);
          mb.add(mat(0x121216, 1, 0), box(0.04, 0.03, 0.22), 0, 0.2, -0.18, 0.5, 0, 0);
          break;
        case 'oni':
          mb.add(armor, new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.15, 0);
          mb.add(mat(0x8a1d14, 0.45, 0.1), box(0.2, 0.15, 0.04), 0, 0.09, 0.12);
          for (const sx of [-1, 1]) { mb.add(mat(0xe8dcc0, 0.5, 0), new THREE.ConeGeometry(0.03, 0.22, 6), sx * 0.09, 0.33, 0.04, 0.2, 0, sx * -0.35); mb.add(mat(0xf0e8d0, 0.4, 0), new THREE.ConeGeometry(0.012, 0.05, 4), sx * 0.04, 0.03, 0.145, Math.PI, 0, 0); }
          for (let k = 0; k < 3; k++) mb.add(armor, new THREE.CylinderGeometry(0.18 + k * 0.035, 0.21 + k * 0.04, 0.06, 12, 1, true, Math.PI * 0.75, Math.PI * 1.5), 0, 0.12 - k * 0.055, 0);
          break;
        case 'bare':
          mb.add(mat(0x2a221c, 1, 0), new THREE.SphereGeometry(0.125, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), 0, 0.13, -0.01);
          break;
      }
      this.head.add(mb.build());
      if (look.eyes !== undefined) {
        const em = new THREE.MeshBasicMaterial({ color: look.eyes });
        for (const sx of [-1, 1]) {
          const e = new THREE.Mesh(new THREE.SphereGeometry(0.022, 5, 4), em);
          e.position.set(sx * 0.045, 0.14, 0.13);
          this.head.add(e);
        }
      }
      this.head.position.y = 0.74;
      this.torso.add(this.head);
    }
    // arms
    for (const [arm, sx] of [[this.armL, -1], [this.armR, 1]] as const) {
      const mb = new MB();
      mb.add(cloth, new THREE.CapsuleGeometry(0.075 * bulk, 0.42, 3, 6), 0, -0.28, 0);
      if (!look.samurai) {
        // wrapped forearm and glove
        mb.add(armor, new THREE.CylinderGeometry(0.068 * bulk, 0.058 * bulk, 0.24, 8), 0, -0.47, 0);
        mb.add(mat(0x1d1a17, 0.85, 0), new THREE.SphereGeometry(0.052, 8, 6), 0, -0.62, 0.01, 0, 0, 0, 1, 1.15, 0.9);
      }
      else {
        const lace = look.odoshi ? odoshiMat(look.odoshi, look.armor) : armor;
        // ō-sode: broad curved shoulder guards, four laced lames under a gilt kanmuri-ita
        const R = 0.24 * bulk, mid = sx > 0 ? Math.PI / 2 : -Math.PI / 2, ax = -sx * (R - 0.1 * bulk);
        mb.add(trim, band(R, R, 0.022, mid - 0.55, 1.1, 8), ax, 0.04, 0, 0, 0, sx * 0.16);
        for (let k = 0; k < 4; k++) mb.add(lace, band(R + k * 0.008, R + k * 0.008 + 0.012, 0.085, mid - 0.55, 1.1, 8), ax - sx * k * 0.01, -0.02 - k * 0.08, 0, 0, 0, sx * 0.16);
        // kote: lacquered forearm plate over mail, and a dark glove
        mb.add(mat(0x16161a, 0.5, 0.6), new THREE.CylinderGeometry(0.07 * bulk, 0.06 * bulk, 0.26, 8), 0, -0.47, 0);
        mb.add(armor, band(0.074 * bulk, 0.064 * bulk, 0.22, sx > 0 ? 0.6 : -2.2, 1.6, 6), 0, -0.47, 0);
        mb.add(trim, box(0.01, 0.2, 0.01), sx * 0.02, -0.47, 0.072 * bulk);
        mb.add(mat(0x1d1a17, 0.85, 0), new THREE.SphereGeometry(0.055, 8, 6), 0, -0.62, 0.01, 0, 0, 0, 1, 1.15, 0.9);
      }
      arm.add(mb.build());
      arm.position.set(sx * 0.31 * bulk, 0.6, 0);
      this.torso.add(arm);
    }
    this.hand.position.y = -0.62;
    this.armR.add(this.hand);
    this.handL.position.y = -0.62;
    this.armL.add(this.handL);
    if (look.shield) {
      const mb = new MB();
      mb.add(look.helm === 'knight' ? M.wood : M.woodDark, box(0.56, 0.72, 0.07, 1), 0, 0, 0);
      mb.add(M.iron, box(0.6, 0.06, 0.09), 0, 0.3, 0); mb.add(M.iron, box(0.6, 0.06, 0.09), 0, -0.3, 0);
      mb.add(M.iron, new THREE.SphereGeometry(0.09, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0, 0.03, Math.PI / 2, 0, 0);
      const sh = mb.build();
      sh.position.set(-0.08, 0.15, 0.07);
      sh.rotation.set(Math.PI / 2, -Math.PI / 2, 0);
      this.handL.add(sh);
    }
    if (look.cloak) {
      const cm = new THREE.MeshStandardMaterial({ color: look.cloakColor ?? look.cloth, roughness: 1, side: THREE.DoubleSide });
      const cg = new THREE.PlaneGeometry(0.55 * bulk, 1.05, 1, 4);
      cg.translate(0, -0.52, 0);
      this.cloak = new THREE.Mesh(cg, cm);
      this.cloak.position.set(0, 0.64, -0.17 * bulk);
      this.cloak.castShadow = true;
      this.torso.add(this.cloak);
    }
    this.pivot.position.y = 0.95;
    this.body.position.y = -0.95;
    this.pivot.add(this.body);
    this.root.add(this.pivot);
    this.root.scale.setScalar(s);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; } });
  }

  setWeapon(kind: WeaponKind, enemy = false) {
    if (this.weapon) { this.weapon.parent?.remove(this.weapon); this.weapon = null; }
    this.weaponKind = kind;
    if (kind === 'none') return;
    this.weapon = makeWeapon(kind, enemy && kind !== 'bow' && kind !== 'torch' ? this.glow : undefined);
    if (kind === 'bow') {
      this.weapon.rotation.set(0, 0, 0);
      this.handL.add(this.weapon);
    } else this.hand.add(this.weapon);
  }

  setTelegraph(v: number) { this.glow.emissiveIntensity = v * 2.2; }

  /** p: progress of the current action 0..1. speed: ground speed (m/s). */
  update(dt: number, act: Act, p: number, speed: number) {
    const t: Pose = { ...P0 };
    this.walk += dt * (speed > 0.1 ? 2.2 + speed * 1.05 : 0);
    const sw = Math.sin(this.walk) * Math.min(1, speed / 5);
    t.legL = sw * 0.75; t.legR = -sw * 0.75;
    t.armLx = -sw * 0.5; t.armRx = sw * 0.35 - 0.15;
    t.torsoX = Math.min(0.25, speed * 0.025);
    t.bodyDrop = Math.abs(Math.cos(this.walk)) * Math.min(0.06, speed * 0.01);
    if (speed < 0.1) { const br = Math.sin(performance.now() * 0.0018) * 0.02; t.torsoX = br; t.armRx = -0.18; t.armLz = 0.08; }
    let snap = false;
    const w = seg(p, 0, 0.45), s = ease(seg(p, 0.45, 0.65)), r = seg(p, 0.65, 1);
    switch (act) {
      case 'slashR':
        snap = true;
        t.armRx = -1.45; t.armRz = 1.2 * (1 - s) - 0.5 * s; t.armRy = -0.5 + s * 0.9;
        t.torsoY = -0.8 * ease(w) * (1 - s) + 0.75 * s * (1 - r);
        t.lunge = 0.15 * s * (1 - r);
        if (r > 0) { t.armRx = -1.45 * (1 - r) - 0.15 * r; t.armRz *= 1 - r; }
        break;
      case 'slashL':
        snap = true;
        t.armRx = -1.3; t.armRz = -0.4 * (1 - s) + 1.1 * s; t.armRy = 0.6 - s;
        t.torsoY = 0.7 * ease(w) * (1 - s) - 0.7 * s * (1 - r);
        t.lunge = 0.15 * s * (1 - r);
        if (r > 0) { t.armRx = -1.3 * (1 - r) - 0.15 * r; t.armRz *= 1 - r; }
        break;
      case 'overhead':
        snap = true;
        t.armRx = -2.9 * ease(w) * (1 - s) + -0.75 * s; t.armLx = -2.4 * ease(w) * (1 - s) - 0.6 * s;
        t.torsoX = -0.25 * ease(w) * (1 - s) + 0.35 * s * (1 - r);
        t.lunge = 0.3 * s * (1 - r);
        if (r > 0) { t.armRx = t.armRx * (1 - r) - 0.15 * r; t.armLx *= 1 - r; }
        break;
      case 'thrust':
        snap = true;
        t.armRx = -1.25 - 0.35 * s; t.armLx = -1.1 - 0.3 * s; t.armLz = -0.3;
        t.torsoY = -0.35 * (1 - s); t.torsoX = -0.1 * ease(w) + 0.3 * s;
        t.lunge = -0.15 * ease(w) * (1 - s) + 0.5 * s * (1 - r);
        if (r > 0) { t.armRx *= 1 - r * 0.85; t.armLx *= 1 - r; }
        break;
      case 'block':
        t.armLx = -1.35; t.armLz = -0.35; t.armRx = -0.9; t.armRz = 0.5; t.torsoX = 0.12;
        break;
      case 'bow':
        t.armLx = -1.57; t.armLz = 0; t.armRx = -1.57; t.armRz = -0.45 - p * 0.5; t.torsoY = -0.25;
        break;
      case 'hit':
        snap = true;
        t.torsoX = -0.35 * (1 - p); t.armLz = 0.6 * (1 - p); t.armRz = -0.6 * (1 - p); t.lunge = -0.2 * (1 - p);
        break;
      case 'dead':
        t.bodyX = -Math.PI / 2 * ease(Math.min(1, p * 1.6)); t.bodyDrop = 0; t.armLz = 1.2; t.armRz = -1.2;
        snap = p < 1;
        break;
      case 'roll':
        snap = true;
        t.bodyX = p * Math.PI * 2; t.bodyDrop = Math.sin(p * Math.PI) * 0.55; t.armLx = -1.2; t.armRx = -1.2; t.legL = -1.2; t.legR = -1.2;
        break;
      case 'climb': {
        const c = Math.sin(this.walk * 2);
        t.armLx = -2.8 + c * 0.4; t.armRx = -2.8 - c * 0.4; t.legL = -0.6 + c * 0.5; t.legR = -0.6 - c * 0.5; t.torsoX = 0.2;
        break;
      }
      case 'gather':
        t.armRx = -1.6 + Math.sin(p * Math.PI * 6) * 0.9; t.armLx = -1.2; t.torsoX = 0.35;
        break;
      case 'cast':
        t.armLx = -2.6; t.armRx = -2.6; t.armLz = -0.4; t.armRz = 0.4; t.torsoX = -0.2;
        break;
      case 'fly':
        t.armLz = -1.3 + Math.sin(this.walk * 3) * 0.6; t.armRz = 1.3 - Math.sin(this.walk * 3) * 0.6; t.legL = 0.5; t.legR = 0.5; t.torsoX = 0.5;
        break;
    }
    const k = snap ? 40 : 14;
    const c = this.cur;
    for (const key of Object.keys(t) as (keyof Pose)[]) c[key] = damp(c[key], t[key], k, dt);
    this.armR.rotation.set(c.armRx, c.armRy, c.armRz);
    this.armL.rotation.set(c.armLx, 0, c.armLz);
    this.torso.rotation.set(c.torsoX, c.torsoY, 0);
    this.legL.rotation.x = c.legL; this.legR.rotation.x = c.legR;
    this.pivot.rotation.x = c.bodyX;
    let drop = c.bodyDrop;
    if (act === 'roll') drop = 0.35 + Math.sin(p * Math.PI) * 0.15;
    if (act === 'dead') drop = 0.75 * ease(Math.min(1, p * 1.6));
    this.pivot.position.y = 0.95 - drop;
    this.body.position.z = c.lunge;
    if (this.cloak) this.cloak.rotation.x = 0.1 + Math.min(0.9, speed * 0.1) + Math.sin(this.walk * 0.5) * 0.04;
  }
}
