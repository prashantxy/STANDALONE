import * as THREE from 'three';
import { G } from '../state';
import { Humanoid } from './humanoid';
import { floorAt, moveXZ, astar, cellX, cellZ } from '../nav';
import { dampAngle, rand, yawTo } from '../core/util';

/** Rescued survivors: they live in the courtyard and help with construction. */
export class Worker {
  h: Humanoid;
  pos = new THREE.Vector3();
  yaw = 0;
  goal = new THREE.Vector3();
  wait = 0;
  path: number[] | null = null;
  pathI = 0;
  busy = false;
  constructor(public name: string, x: number, z: number, look: number) {
    this.h = new Humanoid({ armor: 0x4a4038, cloth: look, helm: 'jingasa', skin: 0x9a7b66 });
    this.h.setWeapon(Math.random() < 0.5 ? 'torch' : 'none');
    this.pos.set(x, floorAt(x, z, 'player'), z);
    G.scene.add(this.h.root);
    this.pickGoal();
  }
  pickGoal() {
    const site = G.structures.list.find((s) => !s.destroyed && s.progress < 1);
    if (site && G.flags.owner === 'player') { this.goal.set(site.x + rand(-3, 3), 0, site.z + rand(-3, 3)); this.busy = true; }
    else if (G.flags.owner === 'player') { this.goal.set(rand(-18, 18), 0, rand(-4, 20)); this.busy = false; }
    else { this.goal.set(G.world.campX + rand(-5, 5), 0, G.world.campZ + rand(-5, 5)); this.busy = false; }
    this.path = astar(this.pos.x, this.pos.z, this.goal.x, this.goal.z, 'player', 3000);
    this.pathI = 0;
  }
  update(dt: number) {
    let speed = 0;
    if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait <= 0) this.pickGoal();
    } else if (this.path && this.pathI < this.path.length) {
      const k = this.path[this.pathI];
      const x = cellX(k), z = cellZ(k);
      const dx = x - this.pos.x, dz = z - this.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.8) this.pathI++;
      else {
        speed = 2.4;
        this.yaw = dampAngle(this.yaw, yawTo(dx, dz), 6, dt);
        if (!moveXZ(this.pos, dx / d * speed * dt, dz / d * speed * dt, 'player', 0.35)) this.pathI++;
      }
    } else this.wait = this.busy ? rand(4, 8) : rand(3, 10);
    this.pos.y = floorAt(this.pos.x, this.pos.z, 'player');
    this.h.update(dt, this.busy && speed === 0 ? 'gather' : speed > 0 ? 'move' : 'idle', (G.time.elapsed * 0.3) % 1, speed);
    this.h.root.position.copy(this.pos);
    this.h.root.rotation.y = this.yaw;
  }
}
