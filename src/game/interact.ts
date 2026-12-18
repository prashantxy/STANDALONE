import { G, canAfford, costText } from '../state';
import { Input } from '../core/input';
import type { Interactable } from '../world/props';
import { Structure } from '../fortress/structures';

/** Proximity interactions: [E] use / repair / rebuild, [U] upgrade. */
export class Interactions {
  list: Interactable[] = [];
  focus: Interactable | null = null;
  focusStruct: Structure | null = null;
  prompt = '';
  sub = '';

  add(i: Interactable) {
    this.list = this.list.filter((x) => x.id !== i.id);
    this.list.push(i);
  }

  update() {
    const p = G.player.pos;
    this.focus = null; this.focusStruct = null; this.prompt = ''; this.sub = '';
    if (!G.player.alive || G.build.active || G.ui.blocking()) return;
    let bd = 1e9;
    for (const i of this.list) {
      const d = Math.hypot(i.x - p.x, i.z - p.z);
      if (d > i.r || Math.abs(i.y - (p.y + 1)) > 3.5 || !i.enabled()) continue;
      if (d < bd) { bd = d; this.focus = i; }
    }
    if (this.focus) {
      this.prompt = this.focus.label();
      if (Input.hit('KeyE') && G.player.act === 'none') this.focus.use();
      return;
    }
    // nearby structures (only your own, inside the Stronghold's reach)
    let best: Structure | null = null; bd = 3.2;
    for (const s of G.structures.list) {
      if (Math.max(Math.abs(s.x), Math.abs(s.z)) > 90) continue;
      const d = s.distTo(p.x, p.z);
      if (d < bd && Math.abs(p.y - s.baseY) < s.def.height + 2) { bd = d; best = s; }
    }
    if (!best || G.flags.owner !== 'player') return;
    this.focusStruct = best;
    const s = best;
    if (s.destroyed) {
      const c = G.structures.rebuildCost(s);
      this.prompt = `Rebuild ${s.def.name}`;
      this.sub = costText(c) + (canAfford(c) ? '' : '  (not enough)');
      if (Input.hit('KeyE')) { if (!G.structures.rebuild(s)) { G.audio.deny(); G.ui.alert(`Needs ${costText(c)}`); } else G.quests.onBuild(); }
      return;
    }
    if (s.progress < 1) { this.prompt = `${s.def.name}: under construction ${Math.round(s.progress * 100)}%`; this.sub = 'Stay close to speed it up'; return; }
    const parts: string[] = [];
    let ePrompt = '';
    if (s.def.key === 'blacksmith') ePrompt = '[E] Forge';
    else if (s.def.key === 'barracks') ePrompt = '[E] Muster troops';
    else if (s.hp < s.maxHp - 1) ePrompt = `[E] Repair (${costText(G.structures.repairCost(s))})`;
    if (ePrompt) parts.push(ePrompt);
    const up = G.structures.upgradeCost(s);
    if (up) parts.push(`[U] Upgrade to Lv ${s.level + 1} (${costText(up)})`);
    if (s.def.key === 'blacksmith' && s.hp < s.maxHp - 1) parts.push(`[R] Repair (${costText(G.structures.repairCost(s))})`);
    this.prompt = `${s.label}  ·  ${Math.ceil(s.hp)}/${s.maxHp}`;
    this.sub = parts.join('    ');
    if (Input.hit('KeyE')) {
      if (s.def.key === 'blacksmith') G.ui.open('smith');
      else if (s.def.key === 'barracks') G.ui.open('troops');
      else if (s.hp < s.maxHp - 1 && !G.structures.repair(s)) { G.audio.deny(); G.ui.alert('Not enough resources to repair'); }
    }
    if (Input.hit('KeyR') && s.def.key === 'blacksmith' && s.hp < s.maxHp - 1) G.structures.repair(s);
    if (Input.hit('KeyU') && up) {
      if (G.structures.upgrade(s)) G.ui.alert(`${s.def.name} upgraded to level ${s.level}`);
      else { G.audio.deny(); G.ui.alert(`Needs ${costText(up)}`); }
    }
  }
}
