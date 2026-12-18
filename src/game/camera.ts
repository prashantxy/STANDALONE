import * as THREE from 'three';
import { G } from '../state';
import { Input } from '../core/input';
import { clamp, damp } from '../core/util';
import { heightAt } from '../world/terrain';
import { idxOf } from '../nav';

/** Third-person orbit camera that never passes through terrain, walls or the keep. */
export class CamRig {
  yaw = 0;
  pitch = 0.3;
  dist = 6.2;
  cur = 6.2;
  pivot = new THREE.Vector3();
  private v = new THREE.Vector3();
  sens = 1;
  cinematic: { from: THREE.Vector3; look: THREE.Vector3; t: number; dur: number } | null = null;

  constructor(public camera: THREE.PerspectiveCamera) {}

  /** Yaw a character should face to look where the camera looks. */
  forwardYaw() { return this.yaw + Math.PI; }
  dir() { return this.camera.getWorldDirection(this.v.clone()); }

  private collides(x: number, y: number, z: number) {
    if (y < heightAt(x, z) + 0.35) return true;
    const k = idxOf(x, z);
    if (k < 0) return true;
    const nav = G.nav;
    if (nav.block[k] === 1 && nav.blockTop[k] > 0 && y < nav.blockTop[k] + 0.3) return true;
    if (nav.ceil[k] > 0 && y > nav.ceil[k] && y < nav.ceil[k] + 6) return true;
    const id = nav.sid[k];
    if (id >= 0) {
      const s = G.structures.get(id);
      if (s && !s.destroyed && s.def.solid && s.def.key !== 'stairs' && y < s.top + 1.3) {
        // gates are open in the middle when friendly
        if (!(s.def.key === 'gate' && !s.solidFor('player') && y < s.top - 1.4)) return true;
      }
    }
    return false;
  }

  update(dt: number) {
    if (Input.locked && !G.ui.blocking()) {
      this.yaw -= Input.mdx * 0.0024 * this.sens;
      this.pitch = clamp(this.pitch + Input.mdy * 0.0022 * this.sens, -0.55, 1.25);
      if (Input.wheel && !G.build.active) this.dist = clamp(this.dist + Input.wheel * 0.6, 2.6, 13);
    }
    const p = G.player.pos;
    const ry = this.yaw;
    const rightX = Math.cos(ry), rightZ = -Math.sin(ry);
    const aiming = G.player.act === 'draw';
    const shoulder = aiming ? 0.8 : 0.5;
    this.pivot.set(p.x + rightX * shoulder, p.y + (aiming ? 1.65 : 1.7), p.z + rightZ * shoulder);
    if (this.collides(this.pivot.x, this.pivot.y, this.pivot.z)) this.pivot.set(p.x, p.y + 1.6, p.z);
    const cp = Math.cos(this.pitch);
    const bx = Math.sin(ry) * cp, by = Math.sin(this.pitch), bz = Math.cos(ry) * cp;
    const want = aiming ? Math.min(this.dist, 3.4) : this.dist;
    let free = want;
    for (let t = 0.4; t <= want; t += 0.2) {
      if (this.collides(this.pivot.x + bx * t, this.pivot.y + by * t, this.pivot.z + bz * t)) { free = Math.max(0.6, t - 0.35); break; }
    }
    this.cur = free < this.cur ? free : damp(this.cur, free, 3, dt);
    const sh = G.fx.shake;
    const t = performance.now() * 0.03;
    this.camera.position.set(
      this.pivot.x + bx * this.cur + Math.sin(t * 1.3) * sh * 0.15,
      this.pivot.y + by * this.cur + Math.sin(t * 1.7) * sh * 0.15,
      this.pivot.z + bz * this.cur + Math.cos(t * 1.1) * sh * 0.15,
    );
    this.camera.lookAt(this.pivot.x - bx, this.pivot.y - by * 0.6 + 0.05, this.pivot.z - bz);
    const fovT = aiming ? 52 : G.player.speed > 7 ? 70 : 62;
    this.camera.fov = damp(this.camera.fov, fovT, 6, dt);
    this.camera.updateProjectionMatrix();
  }
}
