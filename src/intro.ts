import * as THREE from 'three';
import Lenis from 'lenis';
import { heightAt } from './world/terrain';
import { clamp, smooth } from './core/util';

/**
 * Scroll-driven title sequence. Lenis smooths the scroll; scroll progress drives a
 * Catmull-Rom camera flight through the real game world, chapter by chapter.
 */
export interface Chapter { n: string; title: string; body: string; pos: [number, number, number]; look: [number, number, number] }

export function chapters(): Chapter[] {
  const k = heightAt(0, -16);
  const camp = heightAt(120, 125), ruins = heightAt(-150, -35), pass = heightAt(22, -150), gate = heightAt(0, 34);
  return [
    { n: '00', title: 'The Last Stronghold — one fortress, one heart, one last night.', body: 'A dark-fantasy siege. Explore, build, command, and hold the walls.', pos: [58, 34, 66], look: [0, 8, -6] },
    { n: '01', title: 'The walls are cracked.', body: 'The east face is patched rubble. The gate barely hangs. Every stone you lay is a stone they must break.', pos: [12, gate + 7, 52], look: [0, gate + 4, 26] },
    { n: '02', title: 'Beneath the keep, a stone that beats.', body: 'The Heartstone. Whoever stands on its dais commands the Stronghold.', pos: [2.4, k + 3.2, -9.2], look: [0, k + 3.2, -16] },
    { n: '03', title: 'The Hollow Banner is closer than anyone admitted.', body: 'Their warcamp burns on the south-east road. They want the stone, and they will come at night.', pos: [98, camp + 9, 104], look: [120, camp + 2, 125] },
    { n: '04', title: 'Older than the walls.', body: 'In the Sunken Ruins lies a second stone. Together they open a way under the mountain.', pos: [-134, ruins + 5, -22], look: [-150, ruins + 2.6, -35] },
    { n: '05', title: 'They come through the pass.', body: 'Ground, wall-crawlers, rams. They strike where the wall is weakest. If the keep falls, you take it back.', pos: [26, pass + 14, -112], look: [21, pass + 4, -165] },
    { n: '06', title: 'Hold the walls.', body: '', pos: [-46, 30, 54], look: [0, 7, -4] },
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
      <div class="ch-n">${c.n}</div><h2>${c.title}</h2>${c.body ? `<p>${c.body}</p>` : ''}${i === this.ch.length - 1 ? '<div class="t-buttons" id="t-final"></div>' : ''}</section>`).join('');
    this.secs = [...content.querySelectorAll<HTMLElement>('section')];
    this.counter = wrap.querySelector('.t-count') as HTMLElement;
    const list = wrap.querySelector('.t-index') as HTMLElement;
    list.innerHTML = this.ch.slice(1).map((c, i) => `<a data-i="${i + 1}"><i>${c.n}</i>${['The walls', 'The Heartstone', 'The Banner', 'The Ruins', 'The Pass', 'Begin'][i]}</a>`).join('');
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
    const insideKeep = Math.abs(pos.x) < 9 && pos.z < -10 && pos.z > -22;
    if (!insideKeep) pos.y = Math.max(pos.y, heightAt(pos.x, pos.z) + 3);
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
