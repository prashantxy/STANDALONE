import { G, ResKey } from '../state';
import type { Enemy } from '../actors/enemy';
import { REGIONS } from '../world/terrain';
import { save } from './save';
import { CLANS } from './forts';

interface Step { id: string; title: string; desc: () => string; target: () => [number, number] | null; done: () => boolean; onDone?: () => void }

const region = (id: string): [number, number] => { const r = REGIONS.find((x) => x.id === id)!; return [r.x, r.z]; };

export class Quests {
  step = 0;
  steps: Step[] = [
    { id: 'heart', title: 'The Heart of the Keep', desc: () => 'Enter the keep and inspect the Heartstone.', target: () => [0, -16], done: () => G.flags.heartSeen },
    { id: 'first', title: 'First Blood', desc: () => 'Yamigawa Castle lies north-west. Lead your squad there (F to have them follow), cut down every defender, then stand in the courtyard until its banners fall.', target: () => { const f = G.forts.list.find((x) => x.id === 7)!; return [f.x, f.z]; }, done: () => G.forts.held() >= 1 },
    { id: 'survivors', title: 'The Scattered', desc: () => `Find survivors to swell your ranks (${G.flags.survivors.length}/3). One hides in Kiriyama Village, one fled to the quarry, the Kurenai keep a prisoner in their war camp.`, target: () => {
      if (!G.flags.survivors.includes('edda')) return [-114, 92];
      if (!G.flags.survivors.includes('bran')) return [-64, -93];
      if (!G.flags.survivors.includes('tamsin')) return [108, 133];
      return null;
    }, done: () => G.flags.survivors.length >= 3 },
    { id: 'siege', title: 'Hold the Line', desc: () => G.siege.active ? `Survive the ${CLANS[G.siege.clan].name} siege. Defend the gate and the Heartstone.` : 'Prepare. Rebuild the breaches, raise towers, muster troops. They attack at nightfall (or sound the war horn).', target: () => (G.siege.active ? [0, -16] : [9, 15]), done: () => G.flags.siegesWon >= 1, onDone: () => {} },
    { id: 'conquest', title: 'Nine Castles', desc: () => `Take every clan castle (${G.forts.held()}/9). Kurenai ${G.forts.clanForts('kurenai').length} · Aoba ${G.forts.clanForts('aoba').length} · Kageyama ${G.forts.clanForts('kageyama').length}. Clans will march on what you take.`, target: () => { const f = G.forts.nearest(G.player.pos.x, G.player.pos.z, (x) => x.owner !== 'player'); return f ? [f.x, f.z] : null; }, done: () => G.forts.held() >= 9 },
    { id: 'endless', title: 'Shogun of the Valley', desc: () => `All nine castles fly your crest. Hold them. Sieges broken: ${G.flags.siegesWon}.`, target: () => null, done: () => false },
  ];
  reclaim: Step = { id: 'reclaim', title: 'Take It Back', desc: () => 'The Stronghold is lost. Rally your survivors at the shrine camp, muster troops, then retake the Heartstone: clear the keep and hold the dais.', target: () => [0, -16], done: () => false };

  get current(): Step { return G.flags.owner === 'enemy' ? this.reclaim : this.steps[Math.min(this.step, this.steps.length - 1)]; }

  update() {
    if (G.flags.owner === 'enemy') return;
    let changed = false;
    while (this.step < this.steps.length - 1 && this.steps[this.step].done()) {
      const s = this.steps[this.step];
      s.onDone?.();
      this.step++;
      changed = true;
      G.audio.chime();
      G.ui.alert(`Objective complete: ${s.title}`);
      if (this.steps[this.step].id === 'siege') {
        G.flags.siegeTonight = true;
        G.ui.cinematic('Hold the line', `Scouts report the ${CLANS[G.forts.strongest()].name} massing. They will come at nightfall.`, 4);
      }
    }
    if (changed) save();
  }
  check() { this.update(); }
  onKill(_e: Enemy) {}
  onGather(_r: ResKey) {}
  onCrate(_id: string) {}
  onSurvivor(_id: string) {}
  onNote(_id: string) {}
  onArtefact() {}
  onBuild() {}
  onSiegeWon() {}
  onFall() { G.ui.alert('New objective: Take It Back', true); }
  onReclaim() {}
}
