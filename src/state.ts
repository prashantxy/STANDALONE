import type * as THREE from 'three';
import type { Player } from './actors/player';
import type { Enemy } from './actors/enemy';
import type { Soldier } from './actors/soldier';
import type { Worker } from './actors/worker';
import type { Projectiles } from './actors/projectiles';
import type { Structures } from './fortress/structures';
import type { Capture } from './fortress/capture';
import type { Nav, Flow } from './nav';
import type { Effects } from './world/effects';
import type { Sky } from './world/sky';
import type { World } from './world/props';
import type { Sfx } from './core/audio';
import type { CamRig } from './game/camera';
import type { Siege } from './game/siege';
import type { Quests } from './game/quests';
import type { Interactions } from './game/interact';
import type { BuildMode } from './game/build';
import type { UI } from './ui/ui';

export const RES_KEYS = ['wood', 'stone', 'iron', 'food', 'gold', 'aether'] as const;
export type ResKey = (typeof RES_KEYS)[number];
export type Res = Record<ResKey, number>;
export const RES_NAMES: Record<ResKey, string> = { wood: 'Wood', stone: 'Stone', iron: 'Iron', food: 'Rice', gold: 'Gold', aether: 'Sunstone' };

export interface Flags {
  owner: 'player' | 'enemy';
  survivors: string[];
  crates: string[];
  notes: string[];
  discovered: string[];
  artefact: boolean;
  campScouted: boolean;
  heartSeen: boolean;
  sieges: number;
  siegesWon: number;
  falls: number;
  reclaims: number;
  weaponTier: number;
  armorTier: number;
  bowUnlocked: boolean;
  siegeTonight: boolean;
  forts?: string[];
}

export interface Game {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  time: { t: number; day: number; elapsed: number };
  res: Res;
  flags: Flags;
  player: Player;
  enemies: Enemy[];
  soldiers: Soldier[];
  workers: Worker[];
  proj: Projectiles;
  structures: Structures;
  capture: Capture;
  nav: Nav;
  flowGround: Flow;
  flowClimb: Flow;
  fx: Effects;
  sky: Sky;
  world: World;
  audio: Sfx;
  cam: CamRig;
  siege: Siege;
  quests: Quests;
  interact: Interactions;
  build: BuildMode;
  ui: UI;
  explored: Uint8Array;
  hitstop: number;
  running: boolean;
  titleMode?: boolean;
  forts: import('./game/forts').Forts;
  quality: import('./core/quality').Quality;
}

export const G = {} as Game;

export function canAfford(cost: Partial<Res>) {
  return RES_KEYS.every((k) => (cost[k] ?? 0) <= G.res[k]);
}
export function spend(cost: Partial<Res>) {
  if (!canAfford(cost)) return false;
  for (const k of RES_KEYS) G.res[k] -= cost[k] ?? 0;
  return true;
}
export function gain(r: Partial<Res>) {
  for (const k of RES_KEYS) G.res[k] += r[k] ?? 0;
}
export function costText(cost: Partial<Res>) {
  return RES_KEYS.filter((k) => cost[k]).map((k) => `${cost[k]} ${RES_NAMES[k]}`).join(' · ');
}
export const isNight = () => G.time.t > 0.54 && G.time.t < 0.96;

export function newFlags(): Flags {
  return {
    owner: 'player', survivors: [], crates: [], notes: [], discovered: [], artefact: false, campScouted: false, heartSeen: false,
    sieges: 0, siegesWon: 0, falls: 0, reclaims: 0, weaponTier: 0, armorTier: 0, bowUnlocked: true, siegeTonight: false,
  };
}
