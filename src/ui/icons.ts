import { TreePine, Mountain, Pickaxe, Wheat, Coins, Gem, Volume2, VolumeX, X, Play, Save, Keyboard, MonitorCog, TriangleAlert, Castle, Swords, Hammer, Users, Map, CircleHelp, RotateCcw, Flag } from 'lucide';

type Node = [string, Record<string, string | number>][];
const SET: Record<string, Node> = {
  wood: TreePine, stone: Mountain, iron: Pickaxe, food: Wheat, gold: Coins, aether: Gem,
  sound: Volume2, mute: VolumeX, close: X, resume: Play, save: Save, controls: Keyboard, graphics: MonitorCog,
  alert: TriangleAlert, castle: Castle, troops: Swords, build: Hammer, squad: Users, map: Map, help: CircleHelp, restart: RotateCcw, flag: Flag,
} as unknown as Record<string, Node>;

/** Lucide line icon as an SVG string: one size, one stroke, colour from the text role. */
export function icon(name: keyof typeof SET | string, size = 16) {
  const n = SET[name];
  if (!n) return '';
  const body = n.map(([tag, a]) => `<${tag} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** The game's mark: a vermilion seal holding a three-roof tenshu. */
export const LOGO = `<svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="6" fill="#c8452e"/><g fill="#f6eee2"><path d="M11 9.5h10l2.5 2.5h-15z"/><rect x="12.5" y="12" width="7" height="2.6"/><path d="M8.5 15.8h15l2.5 2.6h-20z"/><rect x="10.5" y="18.4" width="11" height="2.8"/><path d="M6 22.2h20l2 2.4H4z"/><rect x="14.6" y="5.6" width="2.8" height="3.9"/></g></svg>`;
