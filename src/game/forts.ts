import * as THREE from 'three';
import { G, gain } from '../state';
import { FORT_SITES, FORT_HALF, FortSite } from '../world/terrain';
import { ClanKey } from '../world/materials';
import { buildCastle, CastleParts } from '../world/castle';
import { spawnEnemy, EKind } from '../actors/enemy';
import { recruit } from '../actors/soldier';
import { rand, pick } from '../core/util';
import { save } from './save';

export type Clan = Exclude<ClanKey, 'player'>;
export const CLANS: Record<Clan, { name: string; color: string; line: string }> = {
  kurenai: { name: 'Kurenai', color: '#d2402e', line: 'Crimson banners. Many ashigaru, fast to march.' },
  aoba: { name: 'Aoba', color: '#5fa37c', line: 'Green leaves. Archers on every wall.' },
  kageyama: { name: 'Kageyama', color: '#9d8fc0', line: 'The crescent. Shinobi in the dark.' },
};

/** What a castle's garrison looks like at each tier. Clans lean on their speciality. */
function garrisonFor(clan: Clan, tier: number): EKind[] {
  const g: EKind[] = ['raider', 'raider', 'raider', 'archer', 'shield'];
  if (tier >= 2) g.push('raider', 'archer', 'brute');
  if (tier >= 3) g.push('shield', 'raider', 'brute');
  if (clan === 'aoba') g.push('archer', 'archer');
  if (clan === 'kageyama') g.push('climber', 'climber', 'climber');
  if (clan === 'kurenai') g.push('raider', 'raider');
  return g;
}

export interface Fort extends FortSite {
  owner: ClanKey;
  /** How firmly the current owner holds it: 1 secure, 0 taken. */
  hold: number;
  parts: CastleParts;
  enemies: number;
  friends: number;
  contested: boolean;
  raidBy: Clan | null;
}

/**
 * Nine rival castles held by three clans. Kill a castle's defenders and stand in its
 * courtyard to take it. Clans send war parties to take back what you hold.
 */
export class Forts {
  list: Fort[] = [];
  t = 0;
  raidT: Record<Clan, number> = { kurenai: 260, aoba: 330, kageyama: 400 };
  lastDay = -1;

  build(owners?: string[]) {
    for (const site of FORT_SITES) {
      const parts = buildCastle(site);
      G.scene.add(parts.root);
      const owner = (owners?.[site.id - 1] as ClanKey | undefined) ?? site.clan;
      const f: Fort = { ...site, owner, hold: 1, parts, enemies: 0, friends: 0, contested: false, raidBy: null };
      parts.flagMat(owner);
      this.list.push(f);
    }
    this.lastDay = G.time.day;
  }

  owners() { return this.list.map((f) => f.owner); }
  held() { return this.list.filter((f) => f.owner === 'player').length; }
  clanForts(c: Clan) { return this.list.filter((f) => f.owner === c); }
  at(x: number, z: number, pad = 2) {
    return this.list.find((f) => Math.hypot(x - f.x, z - f.z) < FORT_HALF + pad) ?? null;
  }
  private inside(f: Fort, x: number, z: number) { return Math.hypot(x - f.x, z - f.z) < FORT_HALF + 1; }

  /** Fill clan castles with defenders. Skips castles the player is standing near. */
  garrisonAll(full = true) {
    for (const f of this.list) {
      if (f.owner === 'player') continue;
      if (G.player && Math.hypot(G.player.pos.x - f.x, G.player.pos.z - f.z) < 70) continue;
      this.garrison(f, full);
    }
  }
  garrison(f: Fort, full = true) {
    const tag = `fort${f.id}`;
    const have = G.enemies.filter((e) => e.alive && e.tag === tag).length;
    const want = garrisonFor(f.owner as Clan, f.tier);
    if (!full && have > 0) return;
    const c = Math.cos(f.rot), s = Math.sin(f.rot);
    for (let i = have; i < want.length; i++) {
      // posts spread over the courtyard, archers toward the gate
      const k = want[i];
      const lx = k === 'archer' ? rand(-8, 8) : rand(-10, 10);
      const lz = k === 'archer' ? rand(6, 12) : rand(-0, 11);
      const x = f.x + lx * c + lz * s, z = f.z - lx * s + lz * c;
      const e = spawnEnemy(k, x, z, 'guard', f.owner as Clan);
      e.setGuard(x, z);
      e.tag = tag;
      e.hp = e.maxHp * (1 + (f.tier - 1) * 0.15);
    }
  }

  update(dt: number) {
    // dawn: tribute from held castles, clans re-garrison
    if (G.time.day !== this.lastDay) {
      this.lastDay = G.time.day;
      const n = this.held();
      if (n > 0) {
        gain({ gold: 14 * n, food: 10 * n, wood: 6 * n, stone: 6 * n });
        G.ui.alert(`Tribute from ${n} castle${n > 1 ? 's' : ''}: ${14 * n} gold, ${10 * n} rice`);
      }
      this.garrisonAll(false);
    }

    // clan war parties
    const night = G.sky?.night ?? 0;
    for (const c of Object.keys(this.raidT) as Clan[]) {
      this.raidT[c] -= dt * (night > 0.5 ? 1.6 : 1);
      if (this.raidT[c] <= 0) { this.raidT[c] = rand(260, 380); this.launchRaid(c); }
    }

    this.t -= dt;
    if (this.t > 0) return;
    const step = 0.25;
    this.t = step;
    for (const f of this.list) {
      let e = 0, fr = 0;
      for (const en of G.enemies) if (en.alive && this.inside(f, en.pos.x, en.pos.z)) e++;
      if (G.player.alive && this.inside(f, G.player.pos.x, G.player.pos.z)) fr++;
      for (const s of G.soldiers) if (s.alive && this.inside(f, s.pos.x, s.pos.z)) fr++;
      f.enemies = e; f.friends = fr;
      f.contested = e > 0 && fr > 0;
      if (f.owner !== 'player') {
        // take it: every defender inside must be dead, and you must stand in the courtyard
        if (fr > 0 && e === 0) f.hold -= step / 6;
        else if (e > 0) f.hold = Math.min(1, f.hold + step / 4);
        if (f.hold <= 0) this.capture(f, 'player');
      } else {
        if (e > 0 && fr === 0) f.hold -= (step / 14) * Math.min(2, Math.sqrt(e));
        else if (e === 0) f.hold = Math.min(1, f.hold + step / 8);
        if (f.hold <= 0) this.capture(f, f.raidBy ?? this.nearestClan(f));
      }
    }
  }

  private nearestClan(f: Fort): Clan {
    let best: Clan = f.clan as Clan, bd = 1e9;
    for (const o of this.list) {
      if (o.owner === 'player') continue;
      const d = Math.hypot(o.x - f.x, o.z - f.z);
      if (d < bd) { bd = d; best = o.owner as Clan; }
    }
    return best;
  }

  capture(f: Fort, to: ClanKey) {
    const from = f.owner;
    f.owner = to;
    f.hold = 1;
    f.raidBy = null;
    f.parts.flagMat(to);
    if (to === 'player') {
      const r = { gold: 50 + f.tier * 35, iron: 8 * f.tier, food: 25, wood: 20 };
      gain(r);
      G.audio.chime();
      // two of the castle's former retainers swear to you and hold it
      const c = Math.cos(f.rot), s = Math.sin(f.rot);
      for (const [k, lx, lz] of [['infantry', -2, 9], ['spear', 2, 9], ['archer', 0, 4]] as const) {
        const x = f.x + lx * c + lz * s, z = f.z - lx * s + lz * c;
        const sd = recruit(k, x, z, 'post');
        sd.postX = f.x + 7 * s; sd.postZ = f.z + 7 * c;
      }
      const left = this.clanForts(from as Clan).length;
      const held = this.held();
      if (held === this.list.length) {
        G.ui.cinematic('The valley is yours', 'Nine castles. Every banner bears your crest.', 6);
      } else if (left === 0) {
        G.ui.cinematic(`The ${CLANS[from as Clan].name} clan is broken`, `${f.name} was their last castle. ${held} of 9 castles are yours.`, 4.5);
      } else {
        G.ui.cinematic(`${f.name} taken`, `${r.gold} gold, ${r.iron} iron. Three retainers hold it for you.`, 3.4);
      }
      G.quests.check();
    } else {
      // the war party becomes the new garrison
      for (const e of G.enemies) if (e.alive && this.inside(f, e.pos.x, e.pos.z)) { e.tag = `fort${f.id}`; e.patrolOnce = false; e.setGuard(e.pos.x, e.pos.z); }
      for (const s of G.soldiers) if (s.alive && s.order === 'post' && Math.hypot(s.postX - f.x, s.postZ - f.z) < FORT_HALF + 4) s.die();
      G.ui.alert(`${f.name} has fallen to the ${CLANS[to as Clan].name}`, true);
      G.ui.cinematic(`${f.name} lost`, `The ${CLANS[to as Clan].name} banners go up again.`, 3);
      G.audio.horn();
    }
    save();
  }

  /** A clan marches on a castle you hold, from its own nearest castle. */
  launchRaid(c: Clan) {
    const mine = this.list.filter((f) => f.owner === 'player' && !f.raidBy);
    const theirs = this.clanForts(c);
    if (!mine.length || !theirs.length) return;
    let best: [Fort, Fort] | null = null, bd = 1e9;
    for (const t of mine) for (const o of theirs) {
      const d = Math.hypot(t.x - o.x, t.z - o.z);
      if (d < bd) { bd = d; best = [o, t]; }
    }
    if (!best) return;
    const [src, dst] = best;
    const size = 4 + Math.min(5, G.time.day) + (src.tier - 1);
    const kinds: EKind[] = c === 'aoba' ? ['raider', 'archer', 'shield', 'archer'] : c === 'kageyama' ? ['raider', 'climber', 'climber', 'brute'] : ['raider', 'raider', 'shield', 'brute'];
    for (let i = 0; i < size; i++) {
      const e = spawnEnemy(pick(kinds), src.gx + rand(-3, 3), src.gz + rand(-3, 3), 'patrol', c);
      e.setPatrol([[src.gx, src.gz], [(src.gx + dst.gx) / 2, (src.gz + dst.gz) / 2], [dst.gx, dst.gz], [dst.x, dst.z]]);
      e.patrolOnce = true;
      e.pace = 0.95;
      e.tag = `raid${dst.id}`;
    }
    dst.raidBy = c;
    G.ui.alert(`${CLANS[c].name} war party marching on ${dst.name}`, true);
    G.audio.horn();
  }

  /** Clear finished raids so a castle can be targeted again. */
  tidyRaids() {
    for (const f of this.list) {
      if (!f.raidBy) continue;
      const tag = `raid${f.id}`;
      if (!G.enemies.some((e) => e.alive && e.tag === tag)) f.raidBy = null;
    }
  }

  /** The clan with the most castles leads the night sieges on your home castle. */
  strongest(): Clan {
    const counts: Record<Clan, number> = { kurenai: 0, aoba: 0, kageyama: 0 };
    for (const f of this.list) if (f.owner !== 'player') counts[f.owner as Clan]++;
    return (Object.keys(counts) as Clan[]).sort((a, b) => counts[b] - counts[a])[0];
  }

  nearest(x: number, z: number, filter: (f: Fort) => boolean = () => true) {
    let best: Fort | null = null, bd = 1e9;
    for (const f of this.list) { if (!filter(f)) continue; const d = Math.hypot(f.x - x, f.z - z); if (d < bd) { bd = d; best = f; } }
    return best;
  }
}

export const _v = new THREE.Vector3();
