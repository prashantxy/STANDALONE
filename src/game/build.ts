import * as THREE from 'three';
import { G } from '../state';
import { Input } from '../core/input';
import { DEFS, SKey } from '../fortress/structures';
import { CELL } from '../nav';
import { heightAt } from '../world/terrain';
import { M } from '../world/materials';

/** Placement mode: aim with the camera, ghost turns green/red, LMB places, R rotates. */
export class BuildMode {
  active = false;
  key: SKey = 'wall';
  rot = 0;
  ghost = new THREE.Group();
  box: THREE.Mesh;
  arrow: THREE.Mesh;
  ok = false;
  reason = '';
  aim = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), M.ghostOk);
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1, 4), M.ghostOk);
    this.arrow.rotation.x = -Math.PI / 2;
    this.ghost.add(this.box, this.arrow);
    this.ghost.visible = false;
    scene.add(this.ghost);
  }

  begin(key: SKey) {
    this.key = key; this.active = true; this.ghost.visible = true;
    if (key === 'wall' || key === 'palisade' || key === 'gate') this.rot = this.rot % 2;
    G.ui.close();
    G.ui.alert(`Placing ${DEFS[key].name}: [LMB] place  [R] rotate  [RMB] cancel`);
  }
  end() { this.active = false; this.ghost.visible = false; }

  update() {
    if (!this.active) return;
    if (Input.rmbP || Input.hit('Escape') || Input.hit('KeyB')) { this.end(); return; }
    if (Input.hit('KeyR')) this.rot = (this.rot + 1) % 4;
    // aim: march the camera ray until it meets the ground
    const cam = G.camera.position;
    const dir = G.cam.dir();
    let hit = false;
    for (let t = 2; t < 70; t += 0.5) {
      const x = cam.x + dir.x * t, y = cam.y + dir.y * t, z = cam.z + dir.z * t;
      if (y <= heightAt(x, z)) { this.aim.set(x, y, z); hit = true; break; }
    }
    if (!hit) {
      const p = G.player.pos;
      this.aim.set(p.x + Math.sin(G.player.yaw) * 6, 0, p.z + Math.cos(G.player.yaw) * 6);
    }
    const s = G.structures.snap(this.key, this.aim.x, this.aim.z, this.rot);
    const def = DEFS[this.key];
    const chk = G.structures.canPlace(this.key, this.aim.x, this.aim.z, this.rot);
    this.ok = chk.ok; this.reason = chk.reason;
    const h = def.height;
    const base = heightAt(s.x, s.z);
    this.box.scale.set(s.wc * CELL - 0.1, h, s.dc * CELL - 0.1);
    this.box.position.set(0, h / 2, 0);
    this.box.material = this.ok ? M.ghostOk : M.ghostBad;
    this.arrow.material = this.box.material;
    this.ghost.position.set(s.x, base, s.z);
    // arrow shows facing (stairs rise toward it)
    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const [dx, dz] = dirs[this.rot];
    this.arrow.position.set(dx * (s.wc + 0.8), h + 0.6, dz * (s.dc + 0.8));
    this.arrow.rotation.set(0, 0, 0);
    this.arrow.lookAt(this.ghost.position.x + dx * 10, h + 0.6 + base, this.ghost.position.z + dz * 10);
    this.arrow.rotateX(Math.PI / 2);
    this.arrow.visible = this.key === 'stairs';
    if (Input.lmbP) {
      if (!this.ok) { G.audio.deny(); G.ui.alert(this.reason); return; }
      const st = G.structures.place(this.key, this.aim.x, this.aim.z, this.rot);
      if (st) {
        G.ui.alert(`${def.name} under construction`);
        G.quests.onBuild();
        if (!Input.key('ShiftLeft')) this.end();
      }
    }
  }
}
