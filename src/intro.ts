import * as THREE from 'three';
import Lenis from 'lenis';
import { heightAt, FORT_SITES } from './world/terrain';
import { clamp, smooth } from './core/util';
import { G } from './state';
import { Soldier } from './actors/soldier';
import { spawnEnemy, Enemy } from './actors/enemy';
import { Humanoid, Look, WeaponKind } from './actors/humanoid';
import { clanLook } from './world/materials';

/**
 * Scroll-driven title sequence. Lenis smooths the scroll; scroll progress drives a
 * Catmull-Rom camera flight through the real game world, chapter by chapter.
 */
export interface Chapter { n: string; jp: string; title: string; body: string; tag: string; pos: [number, number, number]; look: [number, number, number] }

/** Field where the title-screen skirmish is fought. */
export const BATTLE: [number, number] = [34, 70];

export function chapters(): Chapter[] {
  const h = (x: number, z: number) => heightAt(x, z);
  const site = (id: number) => FORT_SITES.find((f) => f.id === id)!;
  const ak = site(1), ao = site(4), ya = site(7), ts = site(3);
  const [bx, bz] = BATTLE;
  const away = (f: typeof ak, d: number, up: number): [number, number, number] => {
    const x = f.gx + (f.gx - f.x) / 21 * d, z = f.gz + (f.gz - f.z) / 21 * d;
    return [x, h(x, z) + up, z];
  };
  return [
    { n: '00', jp: '最後の砦', title: 'The Last Stronghold', tag: 'Takamine Castle', body: 'Nine castles. Three clans. One sword.', pos: [58, 36, 70], look: [0, 8, -6] },
    { n: '01', jp: '合戦', title: 'The Battlefield', tag: 'Kassen', body: 'Your retainers meet the Kurenai on the south road. Lead from the front: katana, naginata, yari, yumi.', pos: [bx - 13, h(bx, bz) + 7.5, bz - 11], look: [bx, h(bx, bz) + 0.8, bz] },
    { n: '02', jp: '紅一族', title: 'The Kurenai Clan', tag: 'Akagane · Hiyama · Tsurugi', body: 'Crimson banners in the east. Many ashigaru, quick to march.', pos: away(ak, 26, 9), look: [ak.x, h(ak.x, ak.z) + 7, ak.z] },
    { n: '03', jp: '青葉一族', title: 'The Aoba Clan', tag: 'Aobayama · Kirigaoka · Shiranami', body: 'Green leaves in the west. Archers on every wall.', pos: away(ao, 24, 8), look: [ao.x, h(ao.x, ao.z) + 7, ao.z] },
    { n: '04', jp: '影山一族', title: 'The Kageyama Clan', tag: 'Yamigawa · Tsukiyomi · Kurokage', body: 'The crescent in the north. Shinobi come over the walls at night.', pos: away(ya, 22, 7), look: [ya.x, h(ya.x, ya.z) + 6, ya.z] },
    { n: '05', jp: '城攻め', title: 'Take Their Castles', tag: 'Shiro-zeme', body: 'Cut down the garrison. Hold the courtyard. Raise your crest. Then hold what you took: the clans will march to take it back.', pos: away(ts, 12, 4), look: [ts.x, h(ts.x, ts.z) + 9, ts.z] },
    { n: '06', jp: '出陣', title: 'Ride Out', tag: 'Shutsujin', body: '', pos: [-46, 30, 58], look: [0, 7, -4] },
  ];
}

export class Intro {
  lenis: Lenis;
  ch = chapters();
  curve: THREE.CatmullRomCurve3;
  lookCurve: THREE.CatmullRomCurve3;
  progress = 0;
  active = true;
  private secs: HTMLElement[] = [];
  private counter: HTMLElement;
  private idx: HTMLElement[] = [];
  private lookV = new THREE.Vector3();

  constructor(private wrap: HTMLElement, private camera: THREE.PerspectiveCamera) {
    const content = wrap.querySelector('.scroll') as HTMLElement;
    const pts = this.ch.map((c) => new THREE.Vector3(...c.pos));
    this.curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    this.lookCurve = new THREE.CatmullRomCurve3(this.ch.map((c) => new THREE.Vector3(...c.look)), false, 'centripetal', 0.5);
    content.innerHTML = this.ch.map((c, i) => `<section class="ch${i === 0 ? ' hero' : ''}${i === this.ch.length - 1 ? ' last' : ''}" data-i="${i}">
      <div class="tcard"><div class="tcard-top"><span class="ch-n">${c.n}</span><span class="ch-tag">${c.tag}</span></div>
      <div class="jp" lang="ja">${c.jp}</div><h2>${c.title}</h2>${c.body ? `<p>${c.body}</p>` : ''}${i === this.ch.length - 1 ? '<div class="t-buttons" id="t-final"></div>' : ''}</div></section>`).join('');
    this.secs = [...content.querySelectorAll<HTMLElement>('section')];
    this.counter = wrap.querySelector('.t-count') as HTMLElement;
    const list = wrap.querySelector('.t-index') as HTMLElement;
    list.innerHTML = this.ch.slice(1).map((c, i) => `<a data-i="${i + 1}"><i>${c.n}</i><span class="jp-s" lang="ja">${c.jp}</span>${c.title}</a>`).join('');
    this.idx = [...list.querySelectorAll<HTMLElement>('a')];
    this.idx.forEach((a) => (a.onclick = () => this.lenis.scrollTo(this.secs[Number(a.dataset.i)], { duration: 2.2 })));
    this.lenis = new Lenis({ wrapper: wrap, content, lerp: 0.06, smoothWheel: true, wheelMultiplier: 0.9 });
    this.lenis.on('scroll', ({ progress }: { progress: number }) => { this.progress = progress; });
  }

  /** Move buttons into the final chapter. */
  mountButtons(buttons: HTMLElement) { (this.wrap.querySelector('#t-final') as HTMLElement).appendChild(buttons); }

  update(time: number) {
    if (!this.active) return;
    this.lenis.raf(time);
    const p = clamp(this.progress, 0, 1);
    const n = this.ch.length - 1;
    // ease within each segment so the camera lingers on each chapter
    const seg = Math.min(n - 1, Math.floor(p * n));
    const local = p * n - seg;
    const eased = seg + smooth(0, 1, local) * 0.82 + local * 0.18;
    const u = clamp(eased / n, 0, 1);
    const pos = this.curve.getPointAt(u);
    const look = this.lookCurve.getPointAt(u);
    // keep the flight above ground except inside the keep
    const insideKeep = false;
    pos.y = Math.max(pos.y, heightAt(pos.x, pos.z) + 2.5);
    // a slow breathing drift so it never feels static
    const t = time / 1000;
    pos.x += Math.sin(t * 0.21) * 0.6; pos.y += Math.sin(t * 0.33) * 0.3;
    this.camera.position.copy(pos);
    this.lookV.lerp(look, this.lookV.lengthSq() === 0 ? 1 : 0.12);
    this.camera.lookAt(this.lookV);
    this.camera.fov = insideKeep ? 58 : 44;
    this.camera.updateProjectionMatrix();
    const cur = Math.round(p * n);
    this.counter.innerHTML = `<b>${String(cur).padStart(2, '0')}</b> / ${String(n).padStart(2, '0')}`;
    this.idx.forEach((a, i) => a.classList.toggle('on', i + 1 === cur));
    this.secs.forEach((s, i) => s.classList.toggle('in', Math.abs(p * n - i) < 0.45));
  }

  destroy() { this.active = false; this.lenis.destroy(); }
}

/** A real fight staged on the south road while the title is up: your retainers against the Kurenai. */
export class Skirmish {
  private t = 0;
  private soldiers: Soldier[] = [];
  private enemies: Enemy[] = [];
  update(dt: number) {
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 2.5;
    const [bx, bz] = BATTLE;
    this.soldiers = this.soldiers.filter((s) => !s.removed);
    this.enemies = this.enemies.filter((e) => !e.removed);
    const sa = this.soldiers.filter((s) => s.alive).length, ea = this.enemies.filter((e) => e.alive).length;
    for (let i = sa; i < 7; i++) {
      const kinds = ['infantry', 'spear', 'heavy', 'infantry', 'shield', 'archer'] as const;
      const s = new Soldier(kinds[i % kinds.length], bx - 10 + Math.random() * 4, bz - 6 + Math.random() * 12);
      s.order = 'post'; s.postX = bx - 2; s.postZ = bz - 3; s.intro = true;
      G.soldiers.push(s);
      this.soldiers.push(s);
    }
    for (let i = ea; i < 7; i++) {
      const kinds = ['raider', 'shield', 'raider', 'brute', 'archer', 'raider'] as const;
      const e = spawnEnemy(kinds[i % kinds.length], bx + 10 + Math.random() * 4, bz - 6 + Math.random() * 12, 'guard', 'kurenai');
      e.setGuard(bx + 1, bz);
      e.pace = 1;
      e.tag = 'intro';
      this.enemies.push(e);
    }
  }
  /** Clear the field when the game proper begins. */
  static end() {
    for (const s of G.soldiers) if (s.intro) { s.dispose(); s.removed = true; }
    for (const e of G.enemies) if (e.tag === 'intro') { e.dispose(); e.removed = true; }
    G.soldiers = G.soldiers.filter((s) => !s.intro);
    G.enemies = G.enemies.filter((e) => e.tag !== 'intro');
  }
}

/** Five samurai standing for the camera at Takamine's gate, like a portrait of the clans. */
export class Lineup {
  figs: { h: Humanoid; x: number; z: number; label: string; jp: string }[] = [];
  key: THREE.PointLight;
  rim: THREE.PointLight;
  t = 0;
  base: number;
  private tags: HTMLElement[] = [];
  private v = new THREE.Vector3();
  constructor(private camera: THREE.PerspectiveCamera, tagHost: HTMLElement) {
    const z = 41;
    this.base = heightAt(0, z);
    const roster: [Look, string, string, WeaponKind][] = [
      [{ ...clanLook('aoba', true), helm: 'kabuto', samurai: true, trim: 0xb89a5a }, 'Aoba', '青葉', 'spear'],
      [{ ...clanLook('kurenai', true), helm: 'kabuto', samurai: true, trim: 0xc8902a }, 'Kurenai', '紅', 'axe'],
      [{ ...clanLook('player', true), armor: 0x141b30, helm: 'kabuto', samurai: true, trim: 0xc89a48, cloak: true, cloakColor: 0x7a1a14 }, 'Takamine · You', '高峰', 'sword'],
      [{ ...clanLook('kageyama', true), helm: 'kabuto', samurai: true, trim: 0x8a80a8 }, 'Kageyama', '影山', 'cleaver'],
      [{ ...clanLook('kurenai'), armor: 0x1e1a18, helm: 'oni', samurai: true, scale: 1.18, bulk: 1.25 }, 'Oni', '鬼', 'maul'],
    ];
    roster.forEach(([look, label, jp, w], i) => {
      const h = new Humanoid(look);
      h.setWeapon(w);
      const x = (i - 2) * 1.55;
      const fz = z + (i === 2 ? 0.4 : -Math.abs(i - 2) * 0.15);
      h.root.position.set(x, heightAt(x, fz), fz);
      h.root.rotation.y = (2 - i) * 0.06;
      G.scene.add(h.root);
      this.figs.push({ h, x, z: fz, label, jp });
      const tag = document.createElement('div');
      tag.className = 'g-tag';
      tag.innerHTML = `<i lang="ja">${jp}</i>${label}`;
      tagHost.appendChild(tag);
      this.tags.push(tag);
    });
    // a warm key from the front-left and a cool rim from behind, like a studio portrait
    this.key = new THREE.PointLight(0xffd2a0, 22, 14, 1.6);
    this.key.position.set(-3, this.base + 3.2, z + 4.5);
    this.rim = new THREE.PointLight(0x7fa8ff, 16, 12, 1.6);
    this.rim.position.set(2, this.base + 3, z - 3);
    G.scene.add(this.key, this.rim);
  }
  update(dt: number) {
    this.t += dt;
    for (const [i, f] of this.figs.entries()) f.h.update(dt, 'idle', (this.t * 0.3 + i * 0.17) % 1, 0);
    const c = this.camera;
    c.position.set(Math.sin(this.t * 0.12) * 0.9, this.base + 1.45 + Math.sin(this.t * 0.2) * 0.05, 48.6 - Math.sin(this.t * 0.07) * 0.4);
    c.lookAt(0, this.base + 1.25, 40.5);
    c.fov = 34; c.updateProjectionMatrix();
    // name tags float above each helmet
    this.figs.forEach((f, i) => {
      this.v.set(f.x, f.h.root.position.y + 2.35 * f.h.scale, f.z).project(c);
      this.tags[i].style.left = `${(this.v.x * 0.5 + 0.5) * innerWidth}px`;
      this.tags[i].style.top = `${(-this.v.y * 0.5 + 0.5) * innerHeight - 26}px`;
    });
  }
  dispose() {
    for (const f of this.figs) G.scene.remove(f.h.root);
    G.scene.remove(this.key, this.rim);
    this.tags.forEach((t) => t.remove());
  }
}
