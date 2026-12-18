import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { CinematicShader, Motes } from './world/post';
import { Intro, Skirmish, Lineup } from './intro';
import { Quality, uiScale } from './core/quality';
import { Trailer } from './trailer';
const TRAILER = import.meta.env.DEV && new URLSearchParams(location.search).has('trailer');
let trailer: Trailer | null = null;
import { icon, LOGO } from './ui/icons';
document.querySelectorAll<HTMLElement>('.brand-mark').forEach((e) => (e.innerHTML = LOGO));
document.querySelectorAll<HTMLElement>('[data-ic]').forEach((e) => e.outerHTML = icon(e.dataset.ic!, 18));
import { Forts } from './game/forts';
import { G, newFlags, isNight } from './state';
import { Input } from './core/input';
import { Sfx } from './core/audio';
import { makeMaterials, detailTexture, M } from './world/materials';
import { initHeights, buildTerrain, regionAt, HALF } from './world/terrain';
import { Sky } from './world/sky';
import { Effects } from './world/effects';
import { World } from './world/props';
import { Nav, Flow } from './nav';
import { Structures } from './fortress/structures';
import { buildKeep, presetStructures, HEART } from './fortress/fortress';
import { Capture } from './fortress/capture';
import { Player } from './actors/player';
import { Projectiles } from './actors/projectiles';
import { Soldier, recruit, assignTowers, assignSlots } from './actors/soldier';
import { spawnEnemy } from './actors/enemy';
import { CamRig } from './game/camera';
import { Interactions } from './game/interact';
import { BuildMode } from './game/build';
import { Siege } from './game/siege';
import { Quests } from './game/quests';
import { save, load, hasSave, clearSave, SaveData } from './game/save';
import { UI } from './ui/ui';

function webglOk() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

const DAY_LENGTH = 420; // seconds for a full day-night cycle

// ---------- renderer ----------
const canvas = document.getElementById('c') as HTMLCanvasElement;
if (!webglOk()) {
  document.getElementById('gate')!.innerHTML = '<div class="g-fail">' + LOGO + '<h3>WebGL is turned off or unsupported in this browser</h3><p>Use a current Chrome, Edge, Firefox or Safari with hardware acceleration on</p></div>';
  throw new Error('WebGL unavailable');
}
const renderer = new THREE.WebGLRenderer({ canvas, antialias: devicePixelRatio < 1.5, powerPreference: 'high-performance', stencil: false });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 1200);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.8, 0.75, 0.72);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const cine = new ShaderPass(CinematicShader);
cine.uniforms.res.value.set(innerWidth, innerHeight);
composer.addPass(cine);
let motes: Motes | null = null;
const quality = new Quality(renderer, composer, bloom, () => G.sky?.sun);
function applyUiScale() { document.documentElement.style.setProperty('--ui', String(uiScale())); }
applyUiScale();
let resizeT = 0;
addEventListener('resize', () => {
  // debounce: dragging a window edge fires dozens of these
  clearTimeout(resizeT);
  resizeT = window.setTimeout(() => { quality.apply(); applyUiScale(); }, 120);
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  cine.uniforms.res.value.set(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

Object.assign(G, { scene, camera, renderer, quality, hitstop: 0, running: false });
// moving the window to a screen with another pixel density
matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener?.('change', () => quality.apply());
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); G.running = false; save(); document.body.insertAdjacentHTML('beforeend', '<div class="g-fail g-lost">' + LOGO + '<h3>The graphics driver reset</h3><p>Your progress was saved</p><button class="pill solid" onclick="location.reload()">Reload</button></div>'); });
document.addEventListener('visibilitychange', () => { const c = G.audio.ctx; if (!c) return; if (document.hidden) c.suspend(); else if (G.audio.master.gain.value > 0) c.resume(); });
Input.init(canvas);
if (import.meta.env.DEV) (window as unknown as { G: typeof G }).G = G;
G.audio = new Sfx();
G.ui = new UI();
G.explored = new Uint8Array(64 * 64);

canvas.addEventListener('mousedown', () => {
  G.audio.init();
  if (G.running && !G.titleMode && !Input.locked && !G.ui.menu) Input.lock();
});
document.addEventListener('pointerlockchange', () => {
  if (G.running && !Input.locked && !G.ui.menu && !G.build.active) G.ui.open('pause');
  if (G.running && !Input.locked && G.build.active) { G.build.end(); G.ui.open('pause'); }
});

// ---------- gate + title ----------
// The world is built behind the title and the camera orbits the real Stronghold until you enter.
const gate = document.getElementById('gate')!;
const title = document.getElementById('title')!;
const btnC = document.getElementById('btn-continue')!;
const btnN = document.getElementById('btn-new')!;
const btnH = document.getElementById('btn-controls')!;
const restart = sessionStorage.getItem('tls-restart');
sessionStorage.removeItem('tls-restart');

// Boot: the world loads behind the gate while a percentage counts up. At 100% the visitor
// picks sound or silence; if they don't, the gate enters with music by itself.
let lineup: Lineup | null = null;
let intro: Intro | null = null;
let skirmish: Skirmish | null = null;
let gateOpen = true;
let entered = false;
const pctEl = gate.querySelector('.g-pct') as HTMLElement;
const barEl = gate.querySelector('.g-load-bar i') as HTMLElement;
const loadT = gate.querySelector('.g-load-t') as HTMLElement;
const autoEl = gate.querySelector('.g-auto') as HTMLElement;
const btnSound = document.getElementById('btn-sound') as HTMLButtonElement;
const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
let shown = 0, target = 0;
const AUTO = 5;

function setPct(v: number, text?: string) {
  target = Math.max(target, v);
  if (text) loadT.textContent = text;
}
function tickLoad(dt: number) {
  shown += (target - shown) * Math.min(1, dt * 4) + dt * 6;
  shown = Math.min(shown, target);
  pctEl.textContent = String(Math.floor(shown)).padStart(3, '0');
  barEl.style.width = `${shown}%`;
}

function boot() {
  setPct(18, 'Raising the castles');
  requestAnimationFrame(() => setTimeout(() => {
    try { startGame(TRAILER ? null : load()); }
    catch (e) { console.error(e); clearSave(); location.reload(); return; }
    G.titleMode = true;
    document.body.classList.add('titling');
    setPct(72, 'Arming the clans');
    lineup = new Lineup(camera, gate.querySelector('.g-tags') as HTMLElement);
    renderer.compile(scene, camera);
    setPct(100, 'Ready');
  }, 30));
}

let readyAt = -1;
function gateTick(dt: number) {
  tickLoad(dt);
  if (shown >= 99.5 && readyAt < 0) {
    readyAt = performance.now();
    gate.classList.add('ready');
    btnSound.disabled = btnMute.disabled = false;
    (gate.querySelector('.g-load') as HTMLElement).style.opacity = '0';
      }
  if (TRAILER) { if (readyAt >= 0 && !entered) { autoEl.textContent = 'Trailer: click Enter with sound to record'; } return; }
  if (readyAt >= 0 && !entered) {
    const left = AUTO - (performance.now() - readyAt) / 1000;
    autoEl.textContent = left > 0 ? `Entering with music in ${Math.ceil(left)}s` : '';
    if (left <= 0) enterGate(false, true);
  }
}

function enterGate(muted: boolean, auto = false) {
  if (entered) return;
  entered = true;
  G.audio.init();
  G.audio.master.gain.value = muted ? 0 : 0.8;
  if (auto) {
    // browsers hold sound until the first gesture: resume on whatever comes first
    const wake = () => { G.audio.init(); ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => removeEventListener(ev, wake)); };
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => addEventListener(ev, wake, { passive: true }));
  }
  gate.classList.add('gone');
  gateOpen = false;
  lineup?.dispose(); lineup = null;
  title.classList.remove('hidden');
  intro = new Intro(title, camera);
  skirmish = new Skirmish();
  intro.mountButtons(document.getElementById('t-actions')!);
  title.querySelector('.t-help')?.remove();
  btnC.textContent = hasSave() ? `Continue · Day ${G.time.day}` : 'Begin';
  btnN.classList.toggle('hidden', !hasSave());
}
btnSound.onclick = () => (TRAILER ? startTrailer() : enterGate(false));
async function startTrailer() {
  if (entered) return;
  entered = true;
  (window as unknown as { __trailer: boolean }).__trailer = true;
  G.audio.init();
  gate.classList.add('gone'); gateOpen = false;
  lineup?.dispose(); lineup = null;
  G.quality.mode = 'high'; G.quality.apply();
  const pr = 1920 / innerWidth; renderer.setPixelRatio(pr); composer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  const lang = new URLSearchParams(location.search).get('trailer') === 'ja' ? 'ja' : 'en';
  trailer = new Trailer(canvas, camera, lang);
  await document.fonts.ready;
  await trailer.preload();
  await trailer.start();
  const blob = await trailer.done;
  const r = await fetch(`/__trailer?lang=${lang}`, { method: 'POST', body: blob });
  console.log('[trailer] saved', blob.size, r.status);
  document.title = 'TRAILER SAVED';
}
// scrolling the landing screen carries straight on into the scroll story
gate.addEventListener('wheel', (e) => { if (readyAt >= 0 && e.deltaY > 0) enterGate(false, true); }, { passive: true });
btnMute.onclick = () => enterGate(true);
boot();

btnC.onclick = () => {
  if (!G.running || !G.titleMode) return;
  G.titleMode = false;
  intro?.destroy();
  skirmish = null; Skirmish.end();
  document.body.classList.remove('titling');
  title.classList.add('gone');
  Input.lock();
  G.ui.cinematic('The Last Stronghold', G.time.elapsed > 1 && G.time.day > 1 ? `Day ${G.time.day}. The walls remember you.` : 'Takamine still stands. Nine clan castles surround it. Take them back.', 4.5);
};
btnN.onclick = () => {
  clearSave();
  G.running = false;
  sessionStorage.setItem('tls-restart', G.audio.master.gain.value === 0 ? 'muted' : 'sound');
  location.reload();
};
btnH.onclick = () => { G.ui.open('help'); };

function startGame(data: SaveData | null) {
  makeMaterials();
  initHeights();
  G.flags = data ? { ...newFlags(), ...data.flags } : newFlags();
  G.res = data ? { ...data.res } : { wood: 60, stone: 70, iron: 10, food: 40, gold: 60, aether: 0 };
  G.time = data ? { ...data.time } : { t: 0.13, day: 1, elapsed: 0 };
  if (data?.explored) { const s = atob(data.explored); for (let i = 0; i < s.length && i < G.explored.length; i++) G.explored[i] = s.charCodeAt(i); }

  G.nav = new Nav(); G.nav.init();
  scene.add(buildTerrain(detailTexture()));
  motes = new Motes(scene);
  G.sky = new Sky(scene);
  G.sky.attach(renderer);
  G.fx = new Effects(scene, M.rubble);
  G.proj = new Projectiles(scene);
  G.interact = new Interactions();
  G.cam = new CamRig(camera);
  G.enemies = []; G.soldiers = []; G.workers = [];
  G.structures = new Structures(scene);
  G.build = new BuildMode(scene);
  G.siege = new Siege();
  G.quests = new Quests();
  G.world = new World(scene);
  G.world.build();
  G.forts = new Forts();
  G.forts.build(data?.flags.forts);
  const refs = buildKeep();
  G.siege.heartRefs = refs;
  G.interact.add({
    id: 'heart', x: HEART.x, y: refs.heart.position.y - 1.5, z: HEART.z, r: 4.2, marker: 'quest',
    label: () => 'Inspect the Heartstone', enabled: () => G.flags.owner === 'player',
    use: () => {
      G.flags.heartSeen = true;
      G.audio.heartbeat();
      G.ui.showLore('The Heartstone', 'It is warm, and it beats — slowly, like a sleeper. The old wardens wrote that while it beats in this keep, the land holds together. Whoever stands upon this dais commands the Stronghold. If the enemy holds it, the walls are theirs.');
    },
  });

  if (data) {
    for (const s of data.structures) {
      const st = G.structures.add(s.key, s.x, s.z, s.rot, { id: s.id, level: s.level, progress: s.progress, destroyed: s.destroyed, hpFrac: 1 });
      st.hp = s.destroyed ? 0 : s.hp; st.enemyHeld = s.enemyHeld;
      G.structures.refresh(st, true);
    }
  } else presetStructures();

  G.flowGround = new Flow('ground');
  G.flowClimb = new Flow('climber');
  G.flowGround.compute(HEART.x, HEART.z, 4);
  G.flowClimb.compute(HEART.x, HEART.z, 4);
  G.capture = new Capture();
  G.capture.rebuild();

  G.player = new Player();
  scene.add(G.player.h.root);
  if (data) {
    G.player.spawnAt(data.player.x, data.player.z);
    G.player.hp = data.player.hp;
    G.player.weapon = data.player.weapon; G.player.h.setWeapon(['sword', 'axe', 'spear', 'bow'][data.player.weapon] as never);
    G.quests.step = data.quest;
    for (const s of data.soldiers) {
      const so = new Soldier(s.kind, s.x, s.z, s.maxHp / (s.hp > 0 ? s.hp : 1) > 0 ? 1 : 1);
      so.maxHp = s.maxHp; so.hp = s.hp; so.order = s.order; so.postX = s.px ?? 0; so.postZ = s.pz ?? 0;
      G.soldiers.push(so);
    }
    assignSlots(); assignTowers();
    for (const g of data.garrison) {
      const e = spawnEnemy(g.kind, g.x, g.z, 'guard');
      e.hp = g.hp; e.setGuard(g.homeX, g.homeZ); e.tag = 'garrison';
      const t = g.tower >= 0 ? G.structures.get(g.tower) : undefined;
      if (t) { e.stationed = t; e.pos.set(t.x - 0.4, t.top, t.z - 0.4); }
    }
    for (const n of G.world.nodes) if (data.nodes[n.id]) { n.respawnAt = data.nodes[n.id]; n.obj.visible = false; }
    for (const p of G.capture.points) if (p.tower) { p.owner = p.tower.enemyHeld ? 'enemy' : 'player'; p.progress = p.owner === 'player' ? 1 : -1; }
    G.capture.heart.owner = G.flags.owner; G.capture.heart.progress = G.flags.owner === 'player' ? 1 : -1;
  } else {
    G.player.spawnAt(0, 18);
    G.cam.yaw = 0;
    recruit('infantry', -3, 20);
    recruit('infantry', 3, 20);
    recruit('archer', 0, 16);
  }
  for (const id of G.flags.survivors) G.siege.addWorker(id);
  G.siege.applyOwnerVisuals();
  G.siege.spawnWorldGuards();
  G.forts.garrisonAll();
  G.siege.lastT = G.time.t;
  G.ui.build();
  G.running = true;
}

// ---------- loop ----------
const clock = new THREE.Clock();
let flowT = 0, saveT = 0, regionT = 0;

function frame() {
  requestAnimationFrame(frame);
  const raw = Math.min(0.05, clock.getDelta());
  quality.tick(raw);
  if (G.running) {
    const paused = G.ui.paused();
    if (!paused) step(raw);
    if (gateOpen) { gateTick(raw); lineup?.update(raw); }
    else if (G.titleMode) { intro?.update(performance.now()); if (!paused) skirmish?.update(raw); trailer?.update(raw); }
    cine.uniforms.time.value = performance.now() / 1000;
    const hurt = G.player ? Math.max(0, 1 - G.player.hp / G.player.maxHp - 0.5) * 1.6 : 0;
    cine.uniforms.danger.value = Math.min(1, (G.sky?.dangerTint ?? 0) * 0.5 + hurt);
    G.ui.update(raw);
    composer.render();
    trailer?.capture(raw);
  }
  Input.endFrame();
}

function step(raw: number) {
  let dt = raw;
  if (G.hitstop > 0) { G.hitstop -= raw; dt = raw * 0.12; }
  G.time.elapsed += dt;
  G.time.t += dt / DAY_LENGTH;
  if (G.time.t >= 1) { G.time.t -= 1; G.time.day++; }

  // flow fields follow the state of the walls
  flowT -= dt;
  if ((G.flowGround.dirty || G.flowClimb.dirty) && flowT <= 0) {
    flowT = 1.0;
    G.flowGround.compute(HEART.x, HEART.z, 4);
    G.flowClimb.compute(HEART.x, HEART.z, 4);
  }

  G.player.update(dt);
  const cx = G.titleMode ? camera.position.x : G.player.pos.x, cz = G.titleMode ? camera.position.z : G.player.pos.z;
  for (const e of G.enemies) {
    // idle castle garrisons far from the action sleep
    const far = e.state === 'guard' && e.tag.startsWith('fort') && Math.hypot(e.pos.x - cx, e.pos.z - cz) > 110;
    e.h.root.visible = !far;
    if (!far) e.update(dt);
  }
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    const e = G.enemies[i];
    const far = Math.hypot(e.pos.x - G.player.pos.x, e.pos.z - G.player.pos.z);
    if (e.removed || (e.tag === 'withdraw' && e.alive && (far > 70 || e.retreatT < -30))) { e.dispose(); G.enemies.splice(i, 1); }
    else if (e.tag === 'withdraw' && e.alive && e.retreatT <= 0) e.retreatT -= dt;
  }
  for (const s of G.soldiers) s.update(dt);
  for (let i = G.soldiers.length - 1; i >= 0; i--) if (G.soldiers[i].removed) { G.soldiers[i].dispose(); G.soldiers.splice(i, 1); }
  for (const w of G.workers) w.update(dt);
  G.proj.update(dt);
  G.structures.update(dt);
  G.capture.update(dt);
  G.siege.update(dt);
  G.forts.update(dt);
  if (Math.floor(G.time.elapsed) % 3 === 0) G.forts.tidyRaids();
  G.quests.update();
  G.interact.update();
  G.build.update();
  const night = G.sky.night;
  G.world.update(dt, night);
  G.fx.update(dt);
  const p = G.player.pos;
  const nearFort = Math.hypot(p.x, p.z) < 90;
  G.sky.dangerTint += (((G.flags.owner === 'enemy' && nearFort) ? 1 : G.siege.active ? 0.5 : 0) - G.sky.dangerTint) * dt * 0.5;
  G.sky.update(dt, G.time.t, p, G.time.elapsed);
  if (!G.titleMode) G.cam.update(dt);
  const ember = G.siege.active ? 0.45 : G.flags.owner === 'enemy' && nearFort ? 0.8 : 0.06;
  motes!.update(dt, camera.position, G.titleMode ? 60 : G.cam.cur, G.time.elapsed, night, ember, 0.6 + G.sky.rainAmt);
  G.audio.setListener(camera.position.x, camera.position.z, G.cam.yaw);
  G.audio.update(night);
  G.audio.setRain(G.sky.rainAmt);

  // healing chambers
  for (const s of G.structures.list) {
    if (s.def.key !== 'healing' || !s.built) continue;
    const rate = (3 + 2 * s.level) * dt;
    if (G.player.alive && Math.hypot(p.x - s.x, p.z - s.z) < 11) G.player.hp = Math.min(G.player.maxHp, G.player.hp + rate);
    for (const so of G.soldiers) if (so.alive && Math.hypot(so.pos.x - s.x, so.pos.z - s.z) < 11) so.hp = Math.min(so.maxHp, so.hp + rate);
  }
  // slow natural regeneration out of combat
  if (G.player.alive && G.player.act === 'none') G.player.hp = Math.min(G.player.maxHp, G.player.hp + dt * 0.8);
  // survivors bring in food and a little gold
  G.res.food += dt * G.workers.length * 0.05;

  // Heartstone glow
  const refs = G.siege.heartRefs!;
  refs.heart.rotation.y += dt * 0.6;
  const beat = 1 + Math.max(0, Math.sin(G.time.elapsed * (G.capture.heart.enemies > 0 ? 7 : 2.5))) * 0.12;
  refs.heart.scale.setScalar(beat);
  refs.heartLight.intensity = 8 + beat * 6 + (isNight() ? 4 : 0);
  if (Math.random() < dt * 6) G.fx.magic(HEART.x, refs.heart.position.y, HEART.z, ...((G.flags.owner === 'player' ? [0.4, 0.8, 1] : [1, 0.3, 0.2]) as [number, number, number]));

  // discovery + fog of war
  regionT -= dt;
  if (regionT <= 0) {
    regionT = 0.5;
    const r = regionAt(p.x, p.z);
    if (r && !G.flags.discovered.includes(r.id)) {
      G.flags.discovered.push(r.id);
      if (r.id !== 'fortress' || G.time.elapsed > 8) G.ui.cinematic(r.name, r.sub, 3.2);
      G.audio.chime();
    }
    const E = 64, cs = (HALF * 2) / E;
    const ci = Math.floor((p.x + HALF) / cs), cj = Math.floor((p.z + HALF) / cs);
    for (let j = cj - 5; j <= cj + 5; j++) for (let i = ci - 5; i <= ci + 5; i++) {
      if (i < 0 || j < 0 || i >= E || j >= E) continue;
      if (Math.hypot(i - ci, j - cj) <= 5) G.explored[j * E + i] = 1;
    }
  }
  saveT += dt;
  if (saveT > 30) { saveT = 0; save(); }
}

addEventListener('beforeunload', () => { if (G.running) save(); });
requestAnimationFrame(frame);
