import * as THREE from 'three';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export type QualityMode = 'auto' | 'high' | 'balanced' | 'low';
const MODES: QualityMode[] = ['auto', 'high', 'balanced', 'low'];
const KEY = 'tls-quality';

/** Pixels rendered per frame at most, whatever the screen: about 1440p at full scale. */
const BUDGET: Record<Exclude<QualityMode, 'auto'>, number> = { high: 4.4e6, balanced: 2.6e6, low: 1.4e6 };

/**
 * Keeps the frame rate steady across desktop screens. The render resolution follows a
 * pixel budget (so 4K and Retina screens don't render 30M pixels a frame), and in Auto
 * the scale steps down when frames run long and back up when there is headroom.
 */
export class Quality {
  mode: QualityMode = (localStorage.getItem(KEY) as QualityMode) || 'auto';
  scale = 1;
  private acc = 0;
  private frames = 0;
  private slowSpells = 0;

  constructor(private renderer: THREE.WebGLRenderer, private composer: EffectComposer, private bloom: UnrealBloomPass, private sun: () => THREE.DirectionalLight | undefined) {
    if (!MODES.includes(this.mode)) this.mode = 'auto';
    this.apply();
  }

  get label() { return { auto: 'Auto', high: 'High', balanced: 'Balanced', low: 'Low' }[this.mode]; }

  cycle() {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
    localStorage.setItem(KEY, this.mode);
    this.scale = 1;
    this.apply();
  }

  private tier(): Exclude<QualityMode, 'auto'> {
    if (this.mode !== 'auto') return this.mode;
    return this.scale > 0.85 ? 'high' : this.scale > 0.65 ? 'balanced' : 'low';
  }

  /** Device pixel ratio that fits the budget for the current window. */
  pixelRatio() {
    const t = this.tier();
    const px = innerWidth * innerHeight;
    const fit = Math.sqrt(BUDGET[t] / px);
    const base = Math.min(devicePixelRatio || 1, 2, fit);
    return Math.max(0.5, base * (this.mode === 'auto' ? Math.max(0.75, this.scale) : 1));
  }

  apply() {
    const pr = this.pixelRatio();
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.renderer.setSize(innerWidth, innerHeight);
    this.composer.setSize(innerWidth, innerHeight);
    const t = this.tier();
    this.bloom.enabled = t !== 'low';
    this.renderer.shadowMap.type = t === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    const sun = this.sun();
    if (sun) {
      const size = t === 'high' ? 2048 : 1024;
      if (sun.shadow.mapSize.x !== size) {
        sun.shadow.mapSize.set(size, size);
        sun.shadow.map?.dispose();
        sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
      }
    }
  }

  /** Feed raw frame times; adjusts only in Auto. */
  tick(raw: number) {
    if (this.mode !== 'auto' || document.hidden) return;
    this.acc += raw; this.frames++;
    if (this.acc < 2) return;
    const ms = (this.acc / this.frames) * 1000;
    this.acc = 0; this.frames = 0;
    if (ms > 21) {
      // two slow spells in a row before stepping down, so a single hitch doesn't cost resolution
      if (++this.slowSpells >= 2 && this.scale > 0.55) { this.scale = Math.max(0.55, this.scale - 0.12); this.slowSpells = 0; this.apply(); }
    } else {
      this.slowSpells = 0;
      if (ms < 13 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.06); this.apply(); }
    }
  }
}

/** Interface scale from the window size: 1 at 1440×860, smaller on laptops, larger on 4K. */
export function uiScale() {
  const s = Math.min(innerWidth / 1440, innerHeight / 860);
  return Math.max(0.8, Math.min(1.8, s));
}
