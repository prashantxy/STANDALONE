import { G, Res, Flags } from '../state';
import type { SKey } from '../fortress/structures';
import type { SoldierKind, Order } from '../actors/soldier';
import type { EKind } from '../actors/enemy';

const KEY = 'last-stronghold-save-v2';

export interface SaveData {
  v: 2;
  time: { t: number; day: number; elapsed: number };
  res: Res;
  flags: Flags;
  quest: number;
  player: { x: number; z: number; hp: number; weapon: number };
  structures: { id: number; key: SKey; x: number; z: number; rot: number; level: number; hp: number; progress: number; destroyed: boolean; enemyHeld: boolean }[];
  soldiers: { kind: SoldierKind; hp: number; order: Order; x: number; z: number; maxHp: number; px?: number; pz?: number }[];
  garrison: { kind: EKind; x: number; z: number; hp: number; homeX: number; homeZ: number; tower: number }[];
  nodes: Record<string, number>;
  explored: string;
}

export function hasSave() { return !!localStorage.getItem(KEY); }
export function clearSave() { localStorage.removeItem(KEY); }

export function save() {
  if (!G.running || !G.player || (window as unknown as { __trailer?: boolean }).__trailer) return;
  const p = G.player;
  const data: SaveData = {
    v: 2,
    time: { ...G.time },
    res: { ...G.res },
    flags: JSON.parse(JSON.stringify({ ...G.flags, forts: G.forts?.owners() })),
    quest: G.quests.step,
    player: { x: p.pos.x, z: p.pos.z, hp: Math.max(1, p.hp), weapon: p.weapon },
    structures: G.structures.list.map((s) => ({ id: s.id, key: s.def.key, x: s.x, z: s.z, rot: s.rot, level: s.level, hp: s.hp, progress: s.progress, destroyed: s.destroyed, enemyHeld: s.enemyHeld })),
    soldiers: G.soldiers.filter((s) => !s.dead && !s.intro).map((s) => ({ kind: s.kind, hp: s.hp, maxHp: s.maxHp, order: s.order, x: s.pos.x, z: s.pos.z, px: s.postX, pz: s.postZ })),
    garrison: G.enemies.filter((e) => e.alive && e.tag === 'garrison').map((e) => ({ kind: e.kind, x: e.pos.x, z: e.pos.z, hp: e.hp, homeX: e.homeX, homeZ: e.homeZ, tower: e.stationed ? e.stationed.id : -1 })),
    nodes: Object.fromEntries(G.world.nodes.filter((n) => n.respawnAt > G.time.elapsed).map((n) => [n.id, n.respawnAt - G.time.elapsed])),
    explored: btoa(String.fromCharCode(...G.explored)),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    G.ui?.saved();
  } catch { /* storage full or blocked: keep playing */ }
}

export function load(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    return d.v === 2 ? d : null;
  } catch { return null; }
}
