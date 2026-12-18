import { CLANS, type Clan } from './forts';
import { G, RES_KEYS } from '../state';
import { Enemy, EKind, spawnEnemy } from '../actors/enemy';
import { Worker } from '../actors/worker';
import { orderAll, assignTowers } from '../actors/soldier';
import { Structure } from '../fortress/structures';
import { HEART } from '../fortress/fortress';
import { M } from '../world/materials';
import { idxOf, cellX, cellZ, N, inGrid, cellOf } from '../nav';
import { rand, pick } from '../core/util';
import { save } from './save';

type Dir = 'north' | 'east' | 'west';
const SPAWN: Record<Dir, [number, number]> = { north: [22, -188], east: [176, 36], west: [-176, 8] };
const DIR_TEXT: Record<Dir, string> = { north: 'through Wolfjaw Pass', east: 'from the east road', west: 'out of the western hills' };
interface Phase { name: string; dir: Dir; units: [EKind, number][] }

const PATROL_ROUTE: [number, number][] = [[18, -140], [-30, -118], [-62, -62], [-46, -20], [-60, 62], [-115, 70], [-60, 62], [-46, -20], [-62, -62], [-30, -118]];

export class Siege {
  active = false;
  id = 0;
  phase = -1;
  phases: Phase[] = [];
  phaseT = 0;
  phaseSpawned = 0;
  queue: { kind: EKind; x: number; z: number; t: number }[] = [];
  lastT = 0;
  patrolT = 60;
  heartRefs: { heart: THREE.Mesh; heartLight: THREE.PointLight } | null = null;
  /** Clan leading the current siege (the strongest one). */
  clan: Clan = 'kurenai';

  phaseText() {
    if (!this.active) return '';
    const p = this.phases[Math.min(this.phase, this.phases.length - 1)];
    return `Siege ${G.flags.sieges} · Wave ${Math.min(this.phase + 1, this.phases.length)}/${this.phases.length}: ${p.name}`;
  }
  get alive() { return G.enemies.filter((e) => e.alive && e.siegeId === this.id).length + this.queue.length; }

  /** Find a spawn cell that the flow field can actually reach. */
  private spawnPoint(dir: Dir): [number, number] {
    const [x, z] = SPAWN[dir];
    const ci = cellOf(x), cj = cellOf(z);
    for (let r = 0; r < 30; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = ci + di, j = cj + dj;
      if (!inGrid(i, j)) continue;
      const k = j * N + i;
      if (G.flowGround.dist[k] < Infinity && !G.nav.block[k]) return [cellX(k), cellZ(k)];
    }
    return [x * 0.6, z * 0.6];
  }

  start(early = false) {
    if (this.active || G.flags.owner !== 'player') return;
    G.flags.sieges++;
    G.flags.siegeTonight = false;
    const n = G.flags.sieges;
    const dirs: Dir[] = n === 1 ? ['north', 'east', 'north'] : n === 2 ? ['east', 'north', 'west'] : [pick<Dir>(['north', 'east', 'west']), pick<Dir>(['north', 'east', 'west']), pick<Dir>(['north', 'east', 'west'])];
    this.phases = [
      { name: 'The Vanguard', dir: dirs[0], units: [['raider', 5 + 2 * n], ['shield', 1 + n]] },
      { name: 'The Rams', dir: dirs[1], units: [['brute', 1 + Math.floor(n / 2)], ['raider', 3 + n], ['archer', 2 + n]] },
      { name: 'The Crawlers', dir: dirs[2], units: [['climber', 3 + n], ['raider', 2 + n], ['archer', 1 + n], ['brute', Math.floor(n / 2)]] },
    ];
    this.clan = G.forts.strongest();
    this.id++;
    this.active = true;
    this.phase = -1;
    G.audio.battle = 1;
    G.ui.cinematic(`The ${['first', 'second', 'third', 'fourth', 'fifth'][n - 1] ?? `${n}th`} siege`, `${CLANS[this.clan].name} banners in the dark. ${early ? 'You sounded the horn. They answered.' : 'They are coming.'}`, 3.2);
    this.nextPhase();
  }

  private nextPhase() {
    this.phase++;
    this.phaseT = 0;
    if (this.phase >= this.phases.length) return;
    const ph = this.phases[this.phase];
    const [sx, sz] = this.spawnPoint(ph.dir);
    let t = 0;
    this.phaseSpawned = 0;
    for (const [kind, count] of ph.units) for (let i = 0; i < count; i++) {
      this.queue.push({ kind, x: sx + rand(-4, 4), z: sz + rand(-4, 4), t });
      t += kind === 'brute' ? 1.6 : 0.55;
      this.phaseSpawned++;
    }
    G.audio.horn(sx * 0.4, sz * 0.4);
    G.ui.alert(`Wave ${this.phase + 1}: ${ph.name} approach ${DIR_TEXT[ph.dir]}`, true);
  }

  update(dt: number) {
    const t = G.time.t;
    // nightfall triggers
    if (this.lastT < 0.55 && t >= 0.55) this.onDusk();
    if (this.lastT > 0.9 && t < 0.1) this.onDawn();
    this.lastT = t;

    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      q.t -= dt;
      if (q.t > 0) continue;
      this.queue.splice(i, 1);
      if (G.enemies.filter((e) => e.alive).length > 70) continue;
      const e = spawnEnemy(q.kind, q.x, q.z, 'march');
      e.siegeId = this.id;
      e.spawnX = q.x; e.spawnZ = q.z;
    }

    if (this.active) {
      this.phaseT += dt;
      const alive = this.alive;
      if (this.phase < this.phases.length - 1) {
        const thisPhase = G.enemies.filter((e) => e.alive && e.siegeId === this.id).length + this.queue.length;
        if ((thisPhase <= Math.max(2, this.phaseSpawned * 0.3) && this.phaseT > 15) || this.phaseT > 110) this.nextPhase();
      } else if (alive === 0) this.victory();
      G.audio.battle = 1;
    } else G.audio.battle = G.flags.owner === 'enemy' ? 0.35 : 0;

    // night patrols on the roads
    this.patrolT -= dt;
    if (this.patrolT <= 0) {
      this.patrolT = 120;
      const night = t > 0.55 && t < 0.95;
      const patrols = G.enemies.filter((e) => e.alive && e.tag === 'patrol').length;
      if ((night || G.flags.owner === 'enemy') && G.time.day >= 2 && patrols < (G.flags.owner === 'enemy' ? 6 : 3)) {
        for (let i = 0; i < 3; i++) {
          const e = spawnEnemy(i === 2 ? 'archer' : 'raider', PATROL_ROUTE[0][0] + rand(-2, 2), PATROL_ROUTE[0][1] + rand(-2, 2), 'patrol');
          e.setPatrol(PATROL_ROUTE); e.tag = 'patrol';
        }
      }
    }
  }

  onDusk() {
    if (G.flags.owner === 'player' && (G.time.day >= 2 || G.flags.siegeTonight)) this.start();
    if (G.flags.owner === 'enemy') {
      const gar = G.enemies.filter((e) => e.alive && e.tag === 'garrison').length;
      if (gar < 16) { this.garrison(2); G.ui.alert('Reinforcements reach the occupied Stronghold', true); }
    }
  }
  onDawn() {
    G.ui.alert(`Dawn of day ${G.time.day}`);
    if (this.active) {
      // stragglers withdraw with the light
      for (const e of G.enemies) if (e.alive && e.siegeId === this.id) { e.state = 'retreat'; e.retreatT = 40; e.baseState = 'retreat'; e.tag = 'withdraw'; }
      this.victory(true);
    }
    this.spawnWorldGuards();
    save();
  }

  private victory(dawn = false) {
    this.active = false;
    G.flags.siegesWon++;
    const n = G.flags.sieges;
    const reward = { gold: 40 + 20 * n, iron: 8 + 4 * n, stone: 20 };
    for (const k of RES_KEYS) G.res[k] += (reward as Record<string, number>)[k] ?? 0;
    G.audio.battle = 0;
    G.ui.cinematic(dawn ? 'They withdraw at dawn' : 'The siege is broken', `Spoils: ${reward.gold} gold, ${reward.iron} iron, ${reward.stone} stone`, 3.5);
    G.audio.chime();
    G.quests.onSiegeWon();
    save();
  }

  // ---------- capture ----------
  fortressFalls() {
    if (G.flags.owner === 'enemy') return;
    G.flags.owner = 'enemy';
    G.flags.falls++;
    this.active = false;
    this.queue = [];
    G.build.end();
    const storeLv = G.structures.best('storehouse');
    const protect = [0, 0.3, 0.45, 0.6][Math.min(3, storeLv)];
    const lost: string[] = [];
    for (const k of RES_KEYS) {
      const before = G.res[k];
      G.res[k] = Math.floor(before * (1 - 0.5 * (1 - protect)));
      if (before - G.res[k] > 0) lost.push(`${before - G.res[k]} ${k}`);
    }
    // soldiers caught inside are cut down or scatter
    for (const s of G.soldiers) {
      if (s.dead) continue;
      if (s.station) s.unstation();
      if (Math.max(Math.abs(s.pos.x), Math.abs(s.pos.z)) < 33 && Math.random() < 0.5) s.die();
    }
    orderAll('camp');
    for (const s of G.soldiers) if (!s.dead) { s.pos.set(G.world.campX + rand(-4, 4), 0, G.world.campZ + rand(-2, 6)); s.vy = 0; }
    // the attackers hold what they took
    const attackers = G.enemies.filter((e) => e.alive && e.siegeId === this.id);
    attackers.forEach((e, i) => { if (i >= 10) { e.state = 'retreat'; e.baseState = 'retreat'; e.retreatT = 60; e.tag = 'withdraw'; } });
    this.garrison(Math.max(0, 8 - Math.min(10, attackers.length)), attackers.slice(0, 10));
    G.capture.setAll('enemy');
    for (const t of G.structures.list) if (t.def.key === 'tower' && t.built) this.occupyTower(t);
    this.applyOwnerVisuals();
    // escape
    const p = G.player;
    if (p.alive && Math.max(Math.abs(p.pos.x), Math.abs(p.pos.z)) < 36) {
      G.ui.fade(() => { p.respawn(G.world.campX + 2, G.world.campZ + 4); for (const w of G.workers) w.pickGoal(); });
    }
    G.ui.cinematic('The Stronghold has fallen', `You escape to the ruins with what you can carry. Lost: ${lost.join(', ') || 'nothing'}`, 5);
    G.audio.horn(0, 0);
    G.quests.onFall();
    save();
  }

  fortressReclaimed() {
    if (G.flags.owner === 'player') return;
    G.flags.owner = 'player';
    G.flags.reclaims++;
    for (const e of G.enemies) if (e.alive && e.tag === 'garrison' && !e.stationed) { e.state = 'retreat'; e.baseState = 'retreat'; e.retreatT = 60; e.tag = 'withdraw'; e.spawnX = 22; e.spawnZ = -188; }
    for (const p of G.capture.points) if (p.tower && p.enemies === 0) { p.owner = 'player'; p.progress = 1; p.tower.enemyHeld = false; G.structures.applyBanner(p.tower); }
    G.capture.heart.progress = 1;
    this.applyOwnerVisuals();
    orderAll('gate');
    assignTowers();
    G.res.gold += 60;
    G.ui.cinematic('The Stronghold is reclaimed', 'The Heartstone burns blue again. Rebuild what they broke.', 4.5);
    G.audio.chime();
    G.quests.onReclaim();
    save();
  }

  applyOwnerVisuals() {
    const enemy = G.flags.owner === 'enemy';
    for (const b of G.world.playerBanners) b.material = enemy ? M.bannerEnemy : M.banner;
    if (this.heartRefs) {
      this.heartRefs.heart.material = enemy ? M.heartEnemy : M.heart;
      this.heartRefs.heartLight.color.setHex(enemy ? 0xff3a20 : 0x5fc8ff);
    }
    G.world.setExile(enemy);
    for (const g of G.structures.list) if (g.def.key === 'gate') g.enemyHeld = enemy;
    G.structures.navChanged();
  }

  occupyTower(t: Structure) {
    if (G.enemies.some((e) => e.alive && e.stationed === t)) return;
    const e = spawnEnemy('archer', t.x, t.z, 'guard');
    e.stationed = t;
    e.pos.set(t.x - 0.4, t.top, t.z - 0.4);
    e.homeX = t.x; e.homeZ = t.z;
    e.tag = 'garrison';
  }

  /** Station enemies around the captured keep. */
  garrison(extra: number, existing: Enemy[] = []) {
    const posts: [number, number][] = [[0, -13], [3, -17], [-3, -17], [0, -6], [-6, 4], [6, 4], [0, 22], [-14, 16], [14, 16], [-18, -4], [18, -4], [0, 12]];
    const held = G.enemies.filter((e) => e.alive && e.tag === 'garrison' && !e.stationed).length;
    const list = [...existing];
    for (let i = 0; i < extra; i++) {
      const kind: EKind = pick(['raider', 'raider', 'shield', 'archer', 'brute']);
      const [x, z] = posts[(held + i) % posts.length];
      list.push(spawnEnemy(kind, x + rand(-1, 1), z + rand(-1, 1), 'guard'));
    }
    list.forEach((e, i) => {
      const [x, z] = posts[(held + i) % posts.length];
      e.setGuard(x + rand(-1, 1), z + rand(-1, 1));
      e.tag = 'garrison'; e.siegeId = -1; e.target = null;
    });
  }

  /** Camp guards, ruin wardens, pass sentries: respawned at dawn if cleared. */
  spawnWorldGuards() {
    const have = (tag: string) => G.enemies.filter((e) => e.alive && e.tag === tag).length;
    if (have('camp') < 3) {
      const posts: [EKind, number, number][] = [['raider', 112, 116], ['raider', 128, 118], ['shield', 118, 110], ['archer', 104, 128], ['archer', 134, 132], ['raider', 122, 136], ['brute', 126, 124]];
      for (const [k, x, z] of posts.slice(0, G.time.day >= 3 ? 7 : 6)) { const e = spawnEnemy(k, x, z, 'guard', 'kurenai'); e.setGuard(x, z); e.tag = 'camp'; }
    }
    if (!G.flags.artefact && have('ruins') === 0) {
      for (const [k, x, z] of [['climber', -144, -30], ['climber', -156, -40], ['raider', -150, -26]] as [EKind, number, number][]) { const e = spawnEnemy(k, x, z, 'guard'); e.setGuard(x, z); e.tag = 'ruins'; }
    }
    if (have('pass') < 2) {
      for (const [x, z] of [[14, -128], [28, -132]] as [number, number][]) { const e = spawnEnemy('archer', x, z, 'guard'); e.setGuard(x, z); e.tag = 'pass'; }
    }
  }

  onEnemyDeath(_e: Enemy) {}

  onPlayerRespawn() {
    const lost = Math.floor(G.res.gold * 0.1);
    G.res.gold -= lost;
    G.ui.fade(() => {
      if (G.flags.owner === 'player') G.player.respawn(0, -4);
      else G.player.respawn(G.world.campX + 2, G.world.campZ + 4);
      if (lost) G.ui.alert(`You lost ${lost} gold`);
    });
    G.player.deathT = -99; // wait for the fade
  }

  addWorker(name: string) {
    const enemy = G.flags.owner === 'enemy';
    const w = new Worker(name, enemy ? G.world.campX : rand(-6, 6), enemy ? G.world.campZ : rand(14, 20), pick([0x4a3c30, 0x3a4a3a, 0x5a4a3a, 0x3c3a4a]));
    G.workers.push(w);
  }
}

export function hearthDist() { return Math.hypot(G.player.pos.x - HEART.x, G.player.pos.z - HEART.z); }
export { idxOf };
import type * as THREE from 'three';
