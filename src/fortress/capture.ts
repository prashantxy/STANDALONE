import { G } from '../state';
import { HEART } from './fortress';
import { Structure } from './structures';

export interface CPoint { id: string; name: string; x: number; z: number; r: number; owner: 'player' | 'enemy'; progress: number; tower?: Structure; contested: boolean; enemies: number; friends: number }

/**
 * Capture points: the Heartstone and every watchtower. Enemies standing on a point with no defenders take it.
 * progress runs -1 (enemy) .. +1 (player).
 */
export class Capture {
  points: CPoint[] = [];
  t = 0;
  heart!: CPoint;

  rebuild() {
    const old = new Map(this.points.map((p) => [p.id, p]));
    this.heart = old.get('heart') ?? { id: 'heart', name: 'the Heartstone', x: HEART.x, z: HEART.z, r: 6.5, owner: G.flags.owner, progress: G.flags.owner === 'player' ? 1 : -1, contested: false, enemies: 0, friends: 0 };
    this.points = [this.heart];
    for (const s of G.structures.list) {
      if (s.def.key !== 'tower' || Math.max(Math.abs(s.x), Math.abs(s.z)) > 90) continue;
      const id = `tower${s.id}`;
      const prev = old.get(id);
      this.points.push(prev ?? { id, name: `${s.def.name}`, x: s.x, z: s.z, r: 6, owner: s.enemyHeld ? 'enemy' : 'player', progress: s.enemyHeld ? -1 : 1, tower: s, contested: false, enemies: 0, friends: 0 });
    }
  }

  update(dt: number) {
    this.t -= dt;
    if (this.t > 0) return;
    const step = 0.25;
    this.t = step;
    if (this.points.length - 1 !== G.structures.list.filter((s) => s.def.key === 'tower' && Math.max(Math.abs(s.x), Math.abs(s.z)) <= 90).length) this.rebuild();
    for (const p of this.points) {
      if (p.tower && p.tower.destroyed) { p.enemies = p.friends = 0; continue; }
      let e = 0, f = 0;
      const top = p.tower ? p.tower.top + 1 : 99;
      for (const en of G.enemies) if (en.alive && Math.hypot(en.pos.x - p.x, en.pos.z - p.z) < p.r && en.pos.y < top + 1) e++;
      if (G.player.alive && Math.hypot(G.player.pos.x - p.x, G.player.pos.z - p.z) < p.r) f++;
      for (const s of G.soldiers) if (s.alive && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < p.r) f++;
      p.enemies = e; p.friends = f;
      p.contested = e > 0 && f > 0;
      const heart = p.id === 'heart';
      if (e > 0 && f === 0) p.progress -= step * (heart ? 1 / 14 : 1 / 8) * Math.min(2, Math.sqrt(e));
      else if (f > 0 && e === 0) p.progress += step * (heart ? 1 / 9 : 1 / 5);
      else if (e === 0 && f === 0) p.progress += step * (p.owner === 'player' ? 0.05 : -0.05);
      p.progress = Math.max(-1, Math.min(1, p.progress));
      if (p.owner === 'player' && p.progress <= -1) this.flip(p, 'enemy');
      else if (p.owner === 'enemy' && p.progress >= 1) this.flip(p, 'player');
    }
  }

  private flip(p: CPoint, to: 'player' | 'enemy') {
    p.owner = to;
    if (p.id === 'heart') {
      if (to === 'enemy') G.siege.fortressFalls();
      else G.siege.fortressReclaimed();
      return;
    }
    if (p.tower) {
      p.tower.enemyHeld = to === 'enemy';
      G.structures.applyBanner(p.tower);
      if (to === 'enemy') {
        if (p.tower.stationed >= 0) { const s = G.soldiers.find((x) => x.id === p.tower!.stationed); s?.unstation(); }
        G.siege.occupyTower(p.tower);
        G.ui.alert('A watchtower has been captured', true);
        G.ui.cinematic('WATCHTOWER LOST', 'Its archers now fire on your people', 2.2);
      } else {
        G.ui.alert('Watchtower retaken');
        G.audio.chime();
      }
    }
  }

  /** Force a state (used on load/fall/reclaim). */
  setAll(owner: 'player' | 'enemy') {
    for (const p of this.points) { p.owner = owner; p.progress = owner === 'player' ? 1 : -1; if (p.tower) { p.tower.enemyHeld = owner === 'enemy'; G.structures.applyBanner(p.tower); } }
  }
}
