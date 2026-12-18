import * as THREE from 'three';
import { mulberry32 } from '../core/util';

function canvas(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!] as const;
}
function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function speckle(g: CanvasRenderingContext2D, size: number, n: number, a: number, r: () => number) {
  for (let i = 0; i < n; i++) {
    const v = Math.floor(r() * 255);
    g.fillStyle = `rgba(${v},${v},${v},${a * r()})`;
    g.fillRect(r() * size, r() * size, 1 + r() * 2, 1 + r() * 2);
  }
}

/** Tangent-space normal map from a canvas' luminance (Sobel). */
export function normalFrom(src: HTMLCanvasElement, strength = 2.5) {
  const S = src.width;
  const d = src.getContext('2d')!.getImageData(0, 0, S, S).data;
  const L = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) L[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
  const [c, g] = canvas(S);
  const out = g.createImageData(S, S);
  const at = (x: number, y: number) => L[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * strength, ny = dy * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const k = (y * S + x) * 4;
    out.data[k] = (nx * 0.5 + 0.5) * 255; out.data[k + 1] = (ny * 0.5 + 0.5) * 255; out.data[k + 2] = (nz * 0.5 + 0.5) * 255; out.data[k + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return tex(c, false);
}

/** Pitted, cracked rock: the macro look of the reference's boulders. */
function rockCanvas(seed: number, tint: [number, number, number]) {
  const S = 512;
  const [c, g] = canvas(S);
  const r = mulberry32(seed);
  g.fillStyle = `rgb(${tint.join(',')})`; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    const x = r() * S, y = r() * S, rad = 2 + r() * 26, v = r() < 0.5 ? 0 : 255;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(${v},${v},${v},${0.06 + r() * 0.1})`); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  speckle(g, S, 60000, 0.35, r);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(0,0,0,${0.2 + r() * 0.4})`; g.beginPath(); g.arc(r() * S, r() * S, 0.6 + r() * 2.2, 0, 7); g.fill(); }
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    let x = r() * S, y = r() * S;
    g.strokeStyle = `rgba(10,10,10,${0.4 + r() * 0.4})`; g.lineWidth = 0.8 + r() * 1.6;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 10; k++) { x += (r() - 0.5) * 50; y += (r() - 0.5) * 50; g.lineTo(x, y); }
    g.stroke();
  }
  return c;
}

/** Grey detail noise multiplied into the terrain colours. */
export function detailTexture(): { map: THREE.Texture; normal: THREE.Texture } {
  const [c, g] = canvas(256);
  const r = mulberry32(7);
  g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, 256, 256);
  speckle(g, 256, 9000, 0.35, r);
  for (let i = 0; i < 260; i++) {
    g.strokeStyle = `rgba(40,40,30,${0.15 + r() * 0.2})`;
    g.beginPath(); const x = r() * 256, y = r() * 256;
    g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 6, y - 3 - r() * 6); g.stroke();
  }
  return { map: tex(c), normal: normalFrom(c, 5) };
}

/** Coursed ashlar stone: one texture tile = 4 world units. */
function stoneCanvas(base: [number, number, number], seed: number, soot = 0) {
  const S = 512;
  const [c, g] = canvas(S);
  const r = mulberry32(seed);
  g.fillStyle = '#1e1d1b'; g.fillRect(0, 0, S, S);
  const rows = 8, rh = S / rows;
  for (let row = 0; row < rows; row++) {
    let x = -r() * 80;
    while (x < S) {
      const w = 60 + r() * 90;
      const k = 0.75 + r() * 0.35;
      const [R, G, B] = base.map((v) => Math.floor(v * k));
      g.fillStyle = `rgb(${R},${G},${B})`;
      const y = row * rh;
      g.fillRect(x + 3, y + 3, w - 6, rh - 6);
      // bevel light and shadow
      g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(x + 3, y + 3, w - 6, 4);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 3, y + rh - 8, w - 6, 5);
      // wrap horizontally so the tile repeats cleanly
      if (x + w > S) { g.fillStyle = `rgb(${R},${G},${B})`; g.fillRect(x + 3 - S, y + 3, w - 6, rh - 6); }
      x += w;
    }
  }
  speckle(g, S, 16000, 0.22, r);
  // weathering streaks
  for (let i = 0; i < 40; i++) {
    const x = r() * S;
    const grd = g.createLinearGradient(x, 0, x, S);
    grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(r(), `rgba(20,25,15,${0.1 + soot * 0.2})`); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(x, 0, 4 + r() * 10, S);
  }
  if (soot > 0) {
    for (let i = 0; i < 30; i++) {
      const x = r() * S, y = r() * S, rad = 30 + r() * 90;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, `rgba(8,6,5,${0.55 * soot})`); grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    g.strokeStyle = 'rgba(5,5,5,0.7)'; g.lineWidth = 2;
    for (let i = 0; i < 14 * soot; i++) {
      let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 40; y += r() * 35; g.lineTo(x, y); }
      g.stroke();
    }
  }
  return c;
}

function woodCanvas(base: [number, number, number], seed: number) {
  const S = 256;
  const [c, g] = canvas(S);
  const r = mulberry32(seed);
  const planks = 6, pw = S / planks;
  for (let i = 0; i < planks; i++) {
    const k = 0.8 + r() * 0.3;
    g.fillStyle = `rgb(${base.map((v) => Math.floor(v * k)).join(',')})`;
    g.fillRect(i * pw, 0, pw, S);
    for (let l = 0; l < 14; l++) {
      g.strokeStyle = `rgba(0,0,0,${0.08 + r() * 0.12})`;
      g.beginPath(); const x = i * pw + r() * pw; g.moveTo(x, 0);
      g.bezierCurveTo(x + (r() - 0.5) * 8, S * 0.3, x + (r() - 0.5) * 8, S * 0.7, x, S); g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(i * pw, 0, 2, S);
    if (r() > 0.5) { g.fillStyle = 'rgba(20,12,6,0.6)'; g.beginPath(); g.ellipse(i * pw + pw / 2, r() * S, 3, 5, 0, 0, 7); g.fill(); }
  }
  speckle(g, S, 3000, 0.15, r);
  return c;
}

function roofCanvas(seed: number) {
  const S = 256;
  const [c, g] = canvas(S);
  const r = mulberry32(seed);
  g.fillStyle = '#121416'; g.fillRect(0, 0, S, S);
  const rows = 12, rh = S / rows;
  for (let row = 0; row < rows; row++) {
    const off = (row % 2) * 12;
    for (let x = -off; x < S; x += 24) {
      const k = 30 + r() * 25;
      g.fillStyle = `rgb(${k},${k + 3},${k + 8})`;
      g.fillRect(x + 1, row * rh + 1, 22, rh - 2);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 1, row * rh + rh - 5, 22, 4);
    }
  }
  speckle(g, S, 2000, 0.2, r);
  return c;
}

function clothCanvas(rgb: [number, number, number], trim: [number, number, number], sigil: boolean) {
  const S = 128;
  const [c, g] = canvas(S);
  g.fillStyle = `rgb(${rgb.join(',')})`; g.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 2) { g.fillStyle = `rgba(0,0,0,${0.05 + (y % 4) * 0.02})`; g.fillRect(0, y, S, 1); }
  g.fillStyle = `rgb(${trim.join(',')})`; g.fillRect(0, 0, 8, S); g.fillRect(S - 8, 0, 8, S);
  if (sigil) {
    g.strokeStyle = `rgb(${trim.join(',')})`; g.lineWidth = 6;
    g.beginPath(); g.moveTo(64, 24); g.lineTo(96, 64); g.lineTo(64, 104); g.lineTo(32, 64); g.closePath(); g.stroke();
    g.beginPath(); g.arc(64, 64, 10, 0, 7); g.fillStyle = `rgb(${trim.join(',')})`; g.fill();
  }
  return c;
}

export type Mats = ReturnType<typeof makeMaterials>;
export let M: Mats;

export function makeMaterials() {
  const stoneC = stoneCanvas([118, 114, 106], 3), stoneDarkC = stoneCanvas([86, 82, 76], 5, 1), keepC = stoneCanvas([104, 100, 96], 11);
  const woodC = woodCanvas([92, 66, 44], 4), woodDarkC = woodCanvas([52, 40, 30], 8);
  const rockC = rockCanvas(21, [96, 94, 92]), oreC = rockCanvas(22, [104, 72, 54]);
  const stoneT = tex(stoneC), stoneDarkT = tex(stoneDarkC), keepT = tex(keepC), woodT = tex(woodC), woodDarkT = tex(woodDarkC);
  const rockT = tex(rockC), oreT = tex(oreC);
  const stoneN = normalFrom(stoneC, 3), stoneDarkN = normalFrom(stoneDarkC, 3), keepN = normalFrom(keepC, 3);
  const woodN = normalFrom(woodC, 2), rockN = normalFrom(rockC, 4.5), oreN = normalFrom(oreC, 4.5);
  const roofT = tex(roofCanvas(9));
  const banner = tex(clothCanvas([34, 48, 70], [170, 140, 80], true));
  const bannerEnemy = tex(clothCanvas([92, 18, 18], [20, 14, 12], true));
  const tent = tex(clothCanvas([70, 34, 28], [40, 24, 20], false));
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });
  const m = {
    stone: std({ map: stoneT, normalMap: stoneN, roughness: 0.92 }),
    stoneDark: std({ map: stoneDarkT, normalMap: stoneDarkN, roughness: 0.95 }),
    keep: std({ map: keepT, normalMap: keepN, roughness: 0.9 }),
    wood: std({ map: woodT, normalMap: woodN, roughness: 0.85 }),
    woodDark: std({ map: woodDarkT, normalMap: woodN, roughness: 0.9 }),
    roof: std({ map: roofT, roughness: 0.75 }),
    thatch: std({ color: 0x4b4128, roughness: 1 }),
    iron: std({ color: 0x2d2e31, roughness: 0.45, metalness: 0.7 }),
    steel: std({ color: 0x9aa0a6, roughness: 0.3, metalness: 0.9 }),
    darkSteel: std({ color: 0x3a3b3f, roughness: 0.4, metalness: 0.8 }),
    gold: std({ color: 0x9c7a3a, roughness: 0.35, metalness: 0.85 }),
    banner: std({ map: banner, side: THREE.DoubleSide }),
    bannerEnemy: std({ map: bannerEnemy, side: THREE.DoubleSide }),
    tent: std({ map: tent, side: THREE.DoubleSide }),
    rope: std({ color: 0x5b4a33 }),
    rubble: std({ map: stoneDarkT, normalMap: stoneDarkN, color: 0x9a948c }),
    scaffold: std({ map: woodT, color: 0xc0a080 }),
    bark: std({ color: 0x2b2119, roughness: 1 }),
    pine: std({ color: 0x1f2a1c, roughness: 1, flatShading: true }),
    pineDark: std({ color: 0x172015, roughness: 1, flatShading: true }),
    rock: std({ map: rockT, normalMap: rockN, normalScale: new THREE.Vector2(1.4, 1.4), color: 0x8a8884, roughness: 0.97 }),
    ironOre: std({ map: oreT, normalMap: oreN, normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.75, metalness: 0.35 }),
    bone: std({ color: 0xbdb3a0 }),
    flame: new THREE.MeshBasicMaterial({ color: 0xffa040 }),
    ember: new THREE.MeshBasicMaterial({ color: 0xff5a1a }),
    heart: std({ color: 0x5fd4ff, emissive: 0x2aa8ff, emissiveIntensity: 2.5, roughness: 0.2 }),
    heartEnemy: std({ color: 0xff4a3a, emissive: 0xff2010, emissiveIntensity: 2.5, roughness: 0.2 }),
    artefact: std({ color: 0xffd27a, emissive: 0xffa030, emissiveIntensity: 2.2, roughness: 0.2 }),
    ghostOk: new THREE.MeshBasicMaterial({ color: 0x6fd08c, transparent: true, opacity: 0.35, depthWrite: false }),
    ghostBad: new THREE.MeshBasicMaterial({ color: 0xd0574f, transparent: true, opacity: 0.35, depthWrite: false }),
  };
  M = m;
  return m;
}
