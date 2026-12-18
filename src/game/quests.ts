import { G, ResKey } from '../state';
import type { Enemy } from '../actors/enemy';
import { REGIONS } from '../world/terrain';
import { save } from './save';

interface Step { id: string; title: string; desc: () => string; target: () => [number, number] | null; done: () => boolean; onDone?: () => void }

const region = (id: string): [number, number] => { const r = REGIONS.find((x) => x.id === id)!; return [r.x, r.z]; };

export class Quests {
  step = 0;
  steps: Step[] = [
    { id: 'heart', title: 'The Heart of the Keep', desc: () => 'Enter the keep and inspect the Heartstone.', target: () => [0, -16], done: () => G.flags.heartSeen },
    { id: 'supplies', title: 'Ashford\'s Stores', desc: () => `Search the supply caches in the ruined village of Ashford (${G.flags.crates.filter((c) => c.startsWith('cache')).length}/3). Follow the west road.`, target: () => {
      const left = [['cache_a', -126, 60], ['cache_b', -99, 81], ['cache_c', -136, 81]].find(([id]) => !G.flags.crates.includes(id as string));
      return left ? [left[1] as number, left[2] as number] : region('village');
    }, done: () => G.flags.crates.filter((c) => c.startsWith('cache')).length >= 3 },
    { id: 'survivors', title: 'The Scattered', desc: () => `Find survivors (${G.flags.survivors.length}/3). Someone hid in Ashford. Another fled to the quarry. The Hollow Banner keeps prisoners.`, target: () => {
      if (!G.flags.survivors.includes('edda')) return [-114, 92];
      if (!G.flags.survivors.includes('bran')) return [-64, -93];
      if (!G.flags.survivors.includes('tamsin')) return [108, 133];
      return null;
    }, done: () => G.flags.survivors.length >= 3 },
    { id: 'camp', title: 'Know Your Enemy', desc: () => 'Infiltrate the Hollow Banner warcamp to the south-east and read their war orders.', target: () => [126, 121], done: () => G.flags.campScouted },
    { id: 'artefact', title: 'The Sunstone', desc: () => 'Recover the Sunstone Fragment from the Sunken Ruins in the far west before the enemy does.', target: () => [-150, -35], done: () => G.flags.artefact },
    { id: 'siege', title: 'Hold the Line', desc: () => G.siege.active ? 'Survive the siege. Defend the gate and the Heartstone.' : 'Prepare. Rebuild the breaches, raise towers, muster troops. They attack at nightfall (or sound the war horn).', target: () => (G.siege.active ? [0, -16] : [9, 15]), done: () => G.flags.siegesWon >= 1, onDone: () => {} },
    { id: 'endless', title: 'The Long Night', desc: () => `Hold the Stronghold. Every siege is larger than the last. Sieges broken: ${G.flags.siegesWon}.`, target: () => null, done: () => false },
  ];
  reclaim: Step = { id: 'reclaim', title: 'Take It Back', desc: () => 'The Stronghold is lost. Rally your survivors at the ruins camp, muster troops, then retake the Heartstone: clear the keep and hold the dais.', target: () => [0, -16], done: () => false };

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
        G.ui.cinematic('Hold the line', 'Scouts report the Hollow Banner massing. They will come at nightfall.', 4);
      }
    }
    if (changed) save();
  }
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
