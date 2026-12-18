import * as THREE from 'three';
import { G } from './state';
import { heightAt, FORT_SITES, FortSite } from './world/terrain';
import { Humanoid, Act } from './actors/humanoid';
import { clanLook } from './world/materials';
import { Soldier } from './actors/soldier';
import { spawnEnemy, Enemy } from './actors/enemy';

import { LOGO } from './ui/icons';

/**
 * Launch trailer director (dev only, ?trailer). Drives the real game: camera, time of day,
 * armies and a puppet hero through a fixed 30 s cut, scores it with WebAudio, draws the
 * titles into a 1920x1080 frame and records frame + sound with MediaRecorder.
 */
const W = 1920, H = 1080, BAR = 138; // 2.39:1 inside 16:9
const LEN = 30.5;
const h = (x: number, z: number) => heightAt(x, z);
const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const outCubic = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const FIELD: [number, number] = [2, 66];
const HERO_YAW = Math.PI * 0.85, FACE = 1; // flip FACE if the camera finds his back
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

interface Shot { a: number; b: number; enter?: () => void; cam: (u: number, t: number) => [THREE.Vector3, THREE.Vector3, number?] }

export class Trailer {
  out = document.createElement('canvas');
  g: CanvasRenderingContext2D;
  t = -1;
  private running = false;
  private shots: Shot[] = [];
  private cur = -1;
  private hero: Humanoid;
  private heroAct: Act = 'idle'; private heroP = 0; private heroSpeed = 0;
  private fieldT = -1;
  private key = new THREE.PointLight(0xffc890, 0, 9, 1.6);
  private march: Enemy[] = [];
  private logo = new Image();
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private start0 = 0;
  done: Promise<Blob>;
  private resolve!: (b: Blob) => void;
  private yami: FortSite; private ak: FortSite; private ao: FortSite; private ka: FortSite;

  constructor(private canvas: HTMLCanvasElement, private camera: THREE.PerspectiveCamera, public lang: 'en' | 'ja' = 'en') {
    this.out.width = W; this.out.height = H;
    this.g = this.out.getContext('2d')!;
    this.done = new Promise((r) => (this.resolve = r));
    this.logo.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(LOGO.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" '));
    const site = (id: number) => FORT_SITES.find((f) => f.id === id)!;
    this.yami = site(7); this.ak = site(1); this.ao = site(5); this.ka = site(8);

    // the hero: the player's own samurai as a puppet the director can pose
    this.hero = new Humanoid({ ...clanLook('player', true), armor: 0x141b30, trim: 0xc89a48, helm: 'kabuto', samurai: true, cloak: true, cloakColor: 0x7a1a14 });
    this.hero.setWeapon('sword');
    G.scene.add(this.hero.root);
    this.hero.root.visible = false;
    G.player.h.root.visible = false;
    G.scene.add(this.key);
    this.buildShots();
  }

  // ---------- shots ----------
  private setTime(t: number) {
    G.time.t = t;
    (G.sky as unknown as { envClock: number; envStamp: number }).envClock = 99;
    (G.sky as unknown as { envStamp: number }).envStamp = -1;
  }
  private place(x: number, z: number, yaw: number) {
    this.hero.root.visible = true;
    this.hero.root.position.set(x, h(x, z), z);
    this.hero.root.rotation.y = yaw;
  }
  private fortCam(f: FortSite, d: number, up: number, side: number, u: number): [THREE.Vector3, THREE.Vector3, number] {
    const dx = (f.gx - f.x) / 21, dz = (f.gz - f.z) / 21;
    const sx = -dz * side, sz = dx * side;
    const x = f.gx + dx * d + sx * (1 - u) * 10, z = f.gz + dz * d + sz * (1 - u) * 10;
    return [V(x, h(x, z) + up + u * 3, z), V(f.x, h(f.x, f.z) + 8, f.z), 38];
  }

  private buildShots() {
    const bx = FIELD[0], bz = FIELD[1];
    const ak = this.ak, yami = this.yami;
    // war band road: from Akagane's gate toward the valley
    const dirX = 60 - ak.gx, dirZ = 60 - ak.gz, dl = Math.hypot(dirX, dirZ);
    const mx = dirX / dl, mz = dirZ / dl;
    const m0x = ak.gx + mx * 18, m0z = ak.gz + mz * 18;
    const ydx = (yami.gx - yami.x) / 21, ydz = (yami.gz - yami.z) / 21;

    this.shots = [
      // 0 black with the kanji
      { a: 0, b: 3.5, enter: () => { this.setTime(0.04); }, cam: () => [V(0, 200, 0), V(0, 200, 10)] },
      // 1 dawn over Takamine
      { a: 3.5, b: 7, enter: () => this.setTime(0.06), cam: (u) => [V(70 - u * 26, 44 - u * 10, 92 - u * 30), V(0, 6, -8), 40] },
      // 2-4 the three clans' castles
      { a: 7, b: 8, enter: () => this.setTime(0.42), cam: (u) => this.fortCam(ak, 30, 10, 1, u) },
      { a: 8, b: 9, cam: (u) => this.fortCam(this.ao, 28, 9, -1, u) },
      { a: 9, b: 10, enter: () => this.setTime(0.47), cam: (u) => this.fortCam(this.ka, 26, 8, 1, u) },
      // 5 the Kurenai war band on the road, low tracking shot
      {
        a: 10, b: 13,
        enter: () => {
          this.setTime(0.48);
          for (let i = 0; i < 12; i++) {
            const row = Math.floor(i / 3), col = (i % 3) - 1;
            const x = m0x - mx * row * 2.2 - mz * col * 1.6, z = m0z - mz * row * 2.2 + mx * col * 1.6;
            const e = spawnEnemy((['raider', 'shield', 'raider', 'brute'] as const)[i % 4], x, z, 'patrol', 'kurenai');
            e.setPatrol([[x + mx * 60, z + mz * 60]]);
            e.patrolOnce = true; e.pace = 0.8; e.tag = 'trailer';
            this.march.push(e);
          }
          // the battle starts off camera so it is in full flow by the next cut
          this.fieldT = 0;
        },
        cam: (u) => {
          const d = 9 + u * 9;
          const x = m0x + mx * d + mz * 2.5, z = m0z + mz * d - mx * 2.5;
          return [V(x, h(x, z) + 0.9, z), V(m0x + mx * (u * 6), h(m0x, m0z) + 1.6, m0z + mz * (u * 6)), 30];
        },
      },
      // 6 the battle: low orbit through the clash
      {
        a: 13, b: 18, enter: () => this.setTime(0.32),
        cam: (u) => {
          const a = Math.PI * 0.4 + u * 0.35, r = 10 - u * 3;
          const x = bx + Math.cos(a) * r, z = bz + Math.sin(a) * r;
          return [V(x, h(x, z) + 1.5 - u * 0.4, z), V(bx + 1, h(bx, bz) + 1.2, bz), 34];
        },
      },
      // 7 the hero: dolly up from the blade to the crest, then the cut
      {
        a: 18, b: 21.2,
        enter: () => { this.setTime(0.43); this.place(14, 52, HERO_YAW); },
        cam: (u) => {
          const p = this.hero.root.position;
          const fx = Math.sin(HERO_YAW) * FACE, fz = Math.cos(HERO_YAW) * FACE;
          const r = 3.6 - u * 1.0, side = -1.1 + u * 1.8;
          const x = p.x + fx * r - fz * side, z = p.z + fz * r + fx * side;
          return [V(x, p.y + 0.35 + u * 1.2, z), V(p.x, p.y + 1.25 + u * 0.4, p.z), 32];
        },
      },
      // 8 night assault on Yamigawa: crane up from the charge to the tenshu
      {
        a: 21.2, b: 24.4,
        enter: () => {
          this.setTime(0.7);
          this.hero.root.visible = false;
          for (let i = 0; i < 9; i++) {
            const x = yami.gx + ydx * (19 + (i % 3) * 2.5) + (Math.random() - 0.5) * 6, z = yami.gz + ydz * (19 + (i % 3) * 2.5) + (Math.random() - 0.5) * 6;
            const s = new Soldier((['infantry', 'spear', 'heavy'] as const)[i % 3], x, z);
            s.order = 'post'; s.postX = yami.x; s.postZ = yami.z; s.intro = true;
            G.soldiers.push(s);
          }
        },
        cam: (u) => {
          const d = 30 - u * 12;
          const x = yami.gx + ydx * d + ydz * 4, z = yami.gz + ydz * d - ydx * 4;
          return [V(x, h(x, z) + 1.4 + outCubic(u) * 11, z), V(yami.x, h(yami.x, yami.z) + 2 + u * 10, yami.z), 44];
        },
      },
      // 9-11 rapid cuts on the drums
      { a: 24.4, b: 25.0, enter: () => this.setTime(0.62), cam: (u) => [V(bx - 3 + u * 2, h(bx, bz) + 2.2, bz + 10), V(bx, h(bx, bz) + 1.0, bz), 32] },
      {
        a: 25.0, b: 25.6, enter: () => { for (let i = 0; i < 8; i++) G.fx.fire(yami.gx + (Math.random() - 0.5) * 6, h(yami.gx, yami.gz) + Math.random() * 4, yami.gz + (Math.random() - 0.5) * 6, 2); },
        cam: (u) => [V(yami.gx + ydx * 9, h(yami.gx, yami.gz) + 2, yami.gz + ydz * 9 + u), V(yami.gx, h(yami.gx, yami.gz) + 4, yami.gz), 34],
      },
      {
        a: 25.6, b: 26.3, enter: () => { this.setTime(0.43); this.place(14, 52, HERO_YAW); },
        cam: (u) => { const p = this.hero.root.position; const fx = Math.sin(HERO_YAW) * FACE, fz = Math.cos(HERO_YAW) * FACE; return [V(p.x + fx * 1.5 + fz * 0.4, p.y + 1.6, p.z + fz * 1.5 - fx * 0.4), V(p.x, p.y + 1.62 + u * 0.04, p.z), 24]; },
      },
      // 12 black, then the mark over Takamine at dusk
      { a: 26.3, b: 26.8, cam: () => [V(0, 200, 0), V(0, 200, 10)] },
      { a: 26.8, b: LEN, enter: () => { this.setTime(0.5); this.hero.root.visible = false; }, cam: (u) => [V(-60 + u * 8, 24 + u * 3, 70), V(0, 8, -6), 36] },
    ];
  }

  // ---------- run ----------
  /** Make sure every glyph the cut draws is loaded before the first frame. */
  async preload() {
    const ja = '最後の砦谷にそびえる、九つの城三つの一族が、それを狙う部隊を率いて、戦場へ刀を抜け敵の城を奪い、己の城を守れブラウザで、無料でプレイ紅青葉影山一族';
    await Promise.all([
      document.fonts.load('700 112px "Noto Serif JP"', ja), document.fonts.load('500 52px "Noto Serif JP"', ja),
      document.fonts.load('500 48px "Inter Tight"', 'The Last Stronghold'), document.fonts.load('400 30px "Inter Tight"', 'Play'),
      document.fonts.load('400 22px "JetBrains Mono"', 'Kurenai'),
    ]);
  }
  async start() {
    const ctx = G.audio.ctx!;
    await ctx.resume();
    G.audio.musicBus.gain.value = 0;
    const dest = ctx.createMediaStreamDestination();
    G.audio.master.connect(dest);
    const score = this.score(ctx, dest);
    const stream = this.out.captureStream(60);
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m))!;
    this.rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 18e6, audioBitsPerSecond: 192e3 });
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.onstop = () => this.resolve(new Blob(this.chunks, { type: mime }));
    this.rec.start(500);
    score(ctx.currentTime + 0.05);
    this.start0 = performance.now() + 50;
    this.t = 0; this.running = true;
  }

  update(dt: number) {
    if (!this.running) return;
    this.t = (performance.now() - this.start0) / 1000;
    const t = Math.max(0, this.t);
    let i = this.shots.findIndex((s) => t >= s.a && t < s.b);
    if (i < 0) i = this.shots.length - 1;
    if (i !== this.cur) { this.cur = i; this.shots[i].enter?.(); }
    const s = this.shots[i];
    const u = (t - s.a) / (s.b - s.a);
    const [pos, look, fov] = s.cam(Math.min(1, u), t);
    this.camera.position.copy(pos);
    this.camera.lookAt(look);
    this.camera.fov = fov ?? 40;
    this.camera.updateProjectionMatrix();

    if (this.fieldT >= 0) { this.fieldT -= dt; if (this.fieldT <= 0) { this.fieldT = 2; this.refillField(); } }
    const hv = this.hero.root.visible;
    this.key.intensity = hv ? 14 : 0;
    if (hv) { const p = this.hero.root.position; this.key.position.set(p.x + Math.sin(HERO_YAW) * 2.2 + 1, p.y + 2.4, p.z + Math.cos(HERO_YAW) * 2.2); }
    // hero performance: wind, stance, then the cut at 20.2 s
    if (t > 18 && t < 21.2) {
      this.heroSpeed = 0;
      if (t > 19.9) { this.heroAct = 'slashR'; this.heroP = Math.min(1, (t - 19.9) / 0.7); if (Math.abs(t - 20.25) < dt) { G.audio.swing(); this.flashT = 0.14; } }
      else { this.heroAct = 'block'; this.heroP = 0.5; }
    } else { this.heroAct = 'idle'; this.heroP = 0; }
    this.hero.update(dt, this.heroAct, this.heroP, this.heroSpeed);
    if (t >= LEN && this.rec?.state === 'recording') { this.rec.stop(); this.running = false; }
  }
  private flashT = 0;
  /** Your retainers hold the field before Takamine against a Kurenai push; casualties are replaced. */
  private refillField() {
    const [fx, fz] = FIELD;
    const sa = G.soldiers.filter((s) => s.intro && s.alive && Math.hypot(s.pos.x - fx, s.pos.z - fz) < 30).length;
    const ea = G.enemies.filter((e) => e.tag === 'field' && e.alive).length;
    for (let i = sa; i < 8; i++) {
      const s = new Soldier((['infantry', 'spear', 'heavy', 'shield'] as const)[i % 4], fx - 12 + Math.random() * 4, fz - 5 + Math.random() * 10);
      s.order = 'post'; s.postX = fx - 1; s.postZ = fz; s.intro = true;
      G.soldiers.push(s);
    }
    for (let i = ea; i < 8; i++) {
      const e = spawnEnemy((['raider', 'shield', 'raider', 'brute'] as const)[i % 4], fx + 12 + Math.random() * 4, fz - 5 + Math.random() * 10, 'guard', 'kurenai');
      e.setGuard(fx + 1, fz); e.pace = 1; e.tag = 'field';
    }
  }
  /** Dev: jump the cut to t seconds. */
  seek(t: number) { this.start0 = performance.now() - t * 1000; this.cur = -1; }

  /** Called right after the frame is rendered: copy it into the 1080p frame and draw the titles. */
  capture(dt: number) {
    if (!this.running) return;
    const g = this.g, t = Math.max(0, this.t);
    const sw = this.canvas.width, sh = this.canvas.height;
    const scale = Math.max(W / sw, H / sh);
    g.drawImage(this.canvas, (W - sw * scale) / 2, (H - sh * scale) / 2, sw * scale, sh * scale);
    // blacks: the opening, the breath before the mark
    const black = t < 3.5 ? 1 - ease((t - 2.9) / 0.6) : t >= 26.3 && t < 26.8 ? 1 : t > 29.4 ? ease((t - 29.4) / 1) : 0;
    if (t >= 26.8 && t < 29.4) { g.fillStyle = 'rgba(8,7,6,0.5)'; g.fillRect(0, 0, W, H); }
    if (black > 0) { g.fillStyle = `rgba(0,0,0,${black})`; g.fillRect(0, 0, W, H); }
    if (this.flashT > 0) { this.flashT -= dt; g.fillStyle = `rgba(255,244,230,${this.flashT * 3})`; g.fillRect(0, 0, W, H); }
    g.fillStyle = '#000'; g.fillRect(0, 0, W, BAR); g.fillRect(0, H - BAR, W, BAR);
    this.titles(t);
  }

  // ---------- titles ----------
  private text(s: string, x: number, y: number, font: string, a: number, color = '239,233,222', align: CanvasTextAlign = 'left', rise = 0) {
    if (a <= 0) return;
    const g = this.g;
    g.font = font; g.textAlign = align; g.textBaseline = 'alphabetic';
    g.fillStyle = `rgba(${color},${Math.min(1, a)})`;
    g.fillText(s, x, y + rise);
  }
  /** One title line in the cut's language: Inter Tight for English, Noto Serif JP for Japanese. */
  private line(en: string, ja: string, x: number, y: number, a: number, align: CanvasTextAlign, rise: number) {
    if (this.lang === 'ja') this.text(ja, x, y, '500 52px "Noto Serif JP"', a, '239,233,222', align, rise);
    else this.text(en, x, y, '500 48px "Inter Tight"', a, '239,233,222', align, rise);
  }
  /** Fade-and-rise in at a, hold, fade out at b. */
  private card(t: number, a: number, b: number) {
    const i = outCubic((t - a) / 0.5), o = 1 - ease((t - (b - 0.35)) / 0.35);
    return { al: Math.min(i, o), rise: (1 - i) * 14 };
  }
  private titles(t: number) {
    const g = this.g;
    const L = 120, B = H - BAR - 64;
    const SERIF = (px: number, w = 700) => `${w} ${px}px "Noto Serif JP"`;
    const SANS = (px: number, w = 500) => `${w} ${px}px "Inter Tight"`;
    const MONO = (px: number) => `400 ${px}px "JetBrains Mono"`;

    // 0: kanji brushed in top to bottom
    if (t < 3.5) {
      const rev = outCubic((t - 0.5) / 1.4), al = 1 - ease((t - 2.7) / 0.6);
      g.save(); g.globalAlpha = al;
      g.beginPath(); g.rect(0, 200, W, rev * 560); g.clip();
      g.font = SERIF(112); g.fillStyle = '#efe9de'; g.textAlign = 'center';
      ['最', '後', 'の', '砦'].forEach((c, k) => g.fillText(c, W / 2, 330 + k * 124));
      g.restore();
    }
    // 1 dawn
    { const c = this.card(t, 3.9, 7); this.line('Nine castles stand in the valley', '谷にそびえる、九つの城', L, B, c.al, 'left', c.rise); }
    // 2-4 clan names, big, one per cut
    ([[7, 8, '紅', 'Kurenai', '200,69,46'], [8, 9, '青葉', 'Aoba', '120,170,130'], [9, 10, '影山', 'Kageyama', '160,150,200']] as const).forEach(([a, b, jp, en, col]) => {
      if (t < a || t >= b) return;
      const k = outCubic((t - a) / 0.25);
      this.text(jp, W / 2, H / 2 + 40, SERIF(150), k, '239,233,222', 'center', (1 - k) * 20);
      this.text(this.lang === 'ja' ? `${jp}一族` : en, W / 2, H / 2 + 110, this.lang === 'ja' ? SERIF(26, 500) : MONO(22), k * 0.9, col, 'center');
    });
    // 5 the march
    { const c = this.card(t, 10.4, 13); this.line('Three clans want them', '三つの一族が、それを狙う', L, B, c.al, 'left', c.rise); }
    // 6 battle
    { const c = this.card(t, 13.4, 17.8); this.line('Lead your squad into the fight', '部隊を率いて、戦場へ', L, B, c.al, 'left', c.rise); }
    // 7 hero
    { const c = this.card(t, 18.4, 21.1); this.line('Draw the sword', '刀を抜け', W - L, B, c.al, 'right', c.rise); }
    // 8 assault
    { const c = this.card(t, 21.5, 24.3); this.line('Take their castles. Hold your own', '敵の城を奪い、己の城を守れ', L, B, c.al, 'left', c.rise); }
    // 12 the mark
    if (t >= 26.8) {
      const k = outCubic((t - 26.8) / 0.28);
      const s = 1.7 - 0.7 * k, size = 132 * s;
      const shake = t < 27.1 ? (Math.random() - 0.5) * 10 * (1 - k) : 0;
      const fade = 1 - ease((t - 29.4) / 0.9);
      g.save(); g.globalAlpha = Math.min(1, k * 1.4) * fade;
      if (this.logo.complete) g.drawImage(this.logo, W / 2 - size / 2 + shake, H / 2 - 170 - size / 2 + shake, size, size);
      g.restore();
      const w = outCubic((t - 27.3) / 0.6) * fade;
      if (this.lang === 'ja') this.text('最後の砦', W / 2, H / 2 + 26, SERIF(88), w, '239,233,222', 'center', (1 - w) * 16);
      else this.text('The Last Stronghold', W / 2, H / 2 + 20, SANS(84), w, '239,233,222', 'center', (1 - w) * 16);
      const w2 = outCubic((t - 27.9) / 0.6) * fade;
      if (this.lang === 'ja') this.text('The Last Stronghold', W / 2, H / 2 + 84, SANS(28, 400), w2 * 0.75, '239,233,222', 'center');
      else this.text('最後の砦', W / 2, H / 2 + 84, SERIF(30, 500), w2 * 0.75, '239,233,222', 'center');
      const w3 = outCubic((t - 28.4) / 0.6) * fade;
      if (this.lang === 'ja') this.text('ブラウザで、無料でプレイ', W / 2, H / 2 + 170, SERIF(30, 500), w3 * 0.85, '239,233,222', 'center');
      else this.text('Play free in your browser', W / 2, H / 2 + 170, SANS(30, 400), w3 * 0.85, '239,233,222', 'center');
    }
  }

  // ---------- score ----------
  /** Builds the cue and returns a function that schedules it from a start time. */
  private score(ctx: AudioContext, dest: MediaStreamAudioDestinationNode) {
    const bus = ctx.createGain(); bus.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    bus.connect(comp); comp.connect(ctx.destination); comp.connect(dest);
    // hall reverb from decaying noise
    const ir = ctx.createBuffer(2, ctx.sampleRate * 3.2, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2); }
    const verb = ctx.createConvolver(); verb.buffer = ir;
    const send = ctx.createGain(); send.gain.value = 0.32; send.connect(verb); verb.connect(bus);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const out = (n: AudioNode, wet = 0.3) => { n.connect(bus); if (wet) { const s = ctx.createGain(); s.gain.value = wet; n.connect(s); s.connect(send); } };

    const taiko = (t: number, v = 1, big = false) => {
      const o = ctx.createOscillator(), e = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(big ? 120 : 150, t); o.frequency.exponentialRampToValueAtTime(big ? 38 : 52, t + (big ? 0.5 : 0.3));
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(v * (big ? 1.2 : 0.9), t + 0.006); e.gain.exponentialRampToValueAtTime(0.001, t + (big ? 1.6 : 0.7));
      o.connect(e); out(e, big ? 0.6 : 0.25); o.start(t); o.stop(t + 1.8);
      const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ne = ctx.createGain();
      n.buffer = noise; f.type = 'lowpass'; f.frequency.value = big ? 900 : 1400;
      ne.gain.setValueAtTime(v * 0.5, t); ne.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      n.connect(f).connect(ne); out(ne, 0.2); n.start(t, Math.random()); n.stop(t + 0.2);
    };
    const shime = (t: number, v = 0.35) => {
      const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), e = ctx.createGain();
      n.buffer = noise; f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 1.4;
      e.gain.setValueAtTime(v, t); e.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      n.connect(f).connect(e); out(e, 0.15); n.start(t, Math.random()); n.stop(t + 0.1);
    };
    /** Shakuhachi-like voice: breathy sine with vibrato and a scooped attack. */
    const flute = (t: number, f: number, dur: number, v = 0.16, bend = 0) => {
      const o = ctx.createOscillator(), e = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f * 0.94, t); o.frequency.linearRampToValueAtTime(f, t + 0.18);
      if (bend) o.frequency.linearRampToValueAtTime(f * bend, t + dur * 0.8);
      lfo.frequency.value = 5.2; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.012, t + dur * 0.6);
      lfo.connect(lg).connect(o.frequency);
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(v, t + 0.25); e.gain.setValueAtTime(v, t + dur - 0.4); e.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(e); out(e, 0.7); o.start(t); o.stop(t + dur + 0.1); lfo.start(t); lfo.stop(t + dur + 0.1);
      const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ne = ctx.createGain();
      n.buffer = noise; n.loop = true; bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 6;
      ne.gain.setValueAtTime(0, t); ne.gain.linearRampToValueAtTime(v * 0.35, t + 0.1); ne.gain.linearRampToValueAtTime(0, t + dur);
      n.connect(bp).connect(ne); out(ne, 0.5); n.start(t); n.stop(t + dur + 0.1);
    };
    const drone = (t: number, dur: number, freqs: number[], v: number, cut = 380) => {
      const f = ctx.createBiquadFilter(), e = ctx.createGain();
      f.type = 'lowpass'; f.frequency.value = cut;
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(v, t + dur * 0.4); e.gain.setValueAtTime(v, t + dur * 0.85); e.gain.linearRampToValueAtTime(0, t + dur);
      f.connect(e); out(e, 0.4);
      for (const fr of freqs) for (const det of [-6, 6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur); }
    };
    const pluck = (t: number, f: number, v = 0.12) => { // koto-ish
      const o = ctx.createOscillator(), fl = ctx.createBiquadFilter(), e = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = f; fl.type = 'lowpass'; fl.frequency.setValueAtTime(3200, t); fl.frequency.exponentialRampToValueAtTime(400, t + 0.25);
      e.gain.setValueAtTime(v, t); e.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      o.connect(fl).connect(e); out(e, 0.3); o.start(t); o.stop(t + 0.5);
    };
    const riser = (t: number, dur: number) => {
      const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), e = ctx.createGain();
      n.buffer = noise; n.loop = true; f.type = 'bandpass'; f.Q.value = 2;
      f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(6000, t + dur);
      e.gain.setValueAtTime(0.001, t); e.gain.exponentialRampToValueAtTime(0.35, t + dur);
      e.gain.setValueAtTime(0, t + dur + 0.01);
      n.connect(f).connect(e); out(e, 0.2); n.start(t); n.stop(t + dur + 0.05);
    };

    // D miyako-bushi: D Eb G A Bb
    const D4 = 293.7, Eb4 = 311.1, G4 = 392, A4 = 440, Bb4 = 466.2, D5 = 587.3, A3 = 220, D3 = 146.8, Bb2 = 116.5, A2 = 110, D2 = 73.4;
    return (T: number) => {
      // 0-3.5 the breath before
      drone(T, 7.5, [D2, A2], 0.12, 260);
      flute(T + 0.4, A4, 1.3, 0.14); flute(T + 1.7, Bb4, 0.6, 0.12, 0.985); flute(T + 2.3, D5, 1.6, 0.15);
      // 3.5 first strike, dawn
      taiko(T + 3.5, 1, true); taiko(T + 5.25, 0.5);
      flute(T + 4.2, D5, 1.2, 0.1); flute(T + 5.4, A4, 1.6, 0.1);
      // 7-10 one hit per castle
      for (const k of [7, 8, 9]) { taiko(T + k, 0.95, true); shime(T + k + 0.25); }
      drone(T + 7, 6, [D2, A2, D3], 0.14, 420);
      // 10-13 the march: steady drums, building
      for (let b = 10; b < 13; b += 0.5) { taiko(T + b, 0.45 + (b - 10) * 0.1); shime(T + b + 0.25, 0.2 + (b - 10) * 0.05); }
      // 13-18 battle: full drums and the koto ostinato, a held breath at 15.6
      const ost = [D3, D3, A2, Bb2, D3, Eb4 / 2, D3, A2];
      for (let b = 13; b < 18; b += 0.25) {
        if (b >= 15.6 && b < 16.4) continue;
        const k = Math.round((b - 13) / 0.25);
        if (k % 2 === 0) taiko(T + b, k % 4 === 0 ? 0.85 : 0.55);
        shime(T + b + 0.125, 0.22);
        pluck(T + b, ost[k % ost.length]);
      }
      taiko(T + 15.6, 1.1, true); taiko(T + 16.4, 1.1, true);
      drone(T + 13, 5.2, [D2, A2, D3, A3], 0.16, 700);
      flute(T + 16.4, D5, 1.4, 0.12, 1.06);
      // 18-21 the hero: half time, the cut at 20.25
      for (const b of [18, 18.75, 19.5]) taiko(T + b, 0.7);
      flute(T + 18.2, G4, 0.9, 0.12); flute(T + 19.1, A4, 0.8, 0.13);
      taiko(T + 20.25, 1.3, true); shime(T + 20.25, 0.5);
      drone(T + 18, 3.4, [D2, Bb2], 0.13, 500);
      // 21.2-24.4 the assault: drums at full tilt
      for (let b = 21.2; b < 24.4; b += 0.2) { taiko(T + b, 0.5 + (b - 21.2) * 0.12); if (Math.round(b * 10) % 4 === 0) shime(T + b + 0.1, 0.3); }
      drone(T + 21.2, 5.1, [D2, A2, D3, A3, D4], 0.18, 900);
      // 24.4-26.3 the roll and the riser
      for (let b = 24.4, step = 0.16; b < 26.2; b += step, step = Math.max(0.05, step * 0.9)) taiko(T + b, 0.5 + (b - 24.4) * 0.3);
      for (const k of [24.4, 25.0, 25.6]) taiko(T + k, 1.2, true);
      riser(T + 24.4, 1.9);
      // 26.3 silence. 26.8 the mark
      taiko(T + 26.8, 1.6, true); taiko(T + 26.82, 1.2, true); shime(T + 26.8, 0.6);
      drone(T + 26.8, 3.7, [D2, A2, D3, A3, D4, Eb4 / 2], 0.16, 600);
      flute(T + 27.6, D5, 2.6, 0.15, 0.99);
    };
  }
}
