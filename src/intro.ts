import * as THREE from 'three';
import Lenis from 'lenis';
import { heightAt, FORT_SITES } from './world/terrain';
import { clamp, smooth } from './core/util';
import { G } from './state';
import { Soldier } from './actors/soldier';
import { spawnEnemy, Enemy } from './actors/enemy';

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
    { n: '01', jp: '合戦', title: 'The Battlefield', tag: 'Kassen', body: 'Your retainers meet the Kurenai on the south road. Lead from the front: katana, naginata, yari, yumi.', pos: [bx - 14, h(bx - 14, bz - 10) + 3.2, bz - 10], look: [bx, h(bx, bz) + 1.4, bz] },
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
      <div class="card"><div class="card-top"><span class="ch-n">${c.n}</span><span class="ch-tag">${c.tag}</span></div>
      <div class="jp">${c.jp}</div><h2>${c.title}</h2>${c.body ? `<p>${c.body}</p>` : ''}${i === this.ch.length - 1 ? '<div class="t-buttons" id="t-final"></div>' : ''}</div></section>`).join('');
    this.secs = [...content.querySelectorAll<HTMLElement>('section')];
    this.counter = wrap.querySelector('.t-count') as HTMLElement;
    const list = wrap.querySelector('.t-index') as HTMLElement;
    list.innerHTML = this.ch.slice(1).map((c, i) => `<a data-i="${i + 1}"><i>${c.n}</i><span class="jp-s">${c.jp}</span>${c.title}</a>`).join('');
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
      s.order = 'post'; s.postX = bx - 2; s.postZ = bz - 3;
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
  end() {
    for (const s of this.soldiers) { s.dispose(); s.removed = true; }
    for (const e of this.enemies) { e.dispose(); e.removed = true; }
    G.soldiers = G.soldiers.filter((s) => !this.soldiers.includes(s));
    G.enemies = G.enemies.filter((e) => !this.enemies.includes(e));
    this.soldiers = []; this.enemies = [];
  }
}
