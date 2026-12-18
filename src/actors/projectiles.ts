import * as THREE from 'three';
import { G } from '../state';
import { MB, box } from '../world/builder';
import { M } from '../world/materials';
import { floorAt } from '../nav';
import { heightAt } from '../world/terrain';

export interface Unit {
  pos: THREE.Vector3;
  alive: boolean;
  radius: number;
  height: number;
  team: 'player' | 'enemy';
  takeDamage(dmg: number, fx: number, fz: number, knock: number, ranged?: boolean): void;
}

interface Arrow { mesh: THREE.Object3D; pos: THREE.Vector3; vel: THREE.Vector3; team: 'player' | 'enemy'; dmg: number; life: number; stuck: boolean; knock: number }

let arrowGeo: THREE.Object3D | null = null;
function arrowMesh() {
  if (!arrowGeo) {
    const mb = new MB();
    mb.add(M.wood, new THREE.CylinderGeometry(0.018, 0.018, 0.85, 4), 0, 0, 0, Math.PI / 2, 0, 0);
    mb.add(M.iron, new THREE.ConeGeometry(0.035, 0.12, 4), 0, 0, 0.47, Math.PI / 2, 0, 0);
    mb.add(M.bone, box(0.005, 0.07, 0.15), 0, 0, -0.36);
    mb.add(M.bone, box(0.07, 0.005, 0.15), 0, 0, -0.36);
    arrowGeo = mb.build(false, false);
  }
  return arrowGeo.clone();
}

export class Projectiles {
  list: Arrow[] = [];
  constructor(private scene: THREE.Scene) {}

  fire(from: THREE.Vector3, vel: THREE.Vector3, team: 'player' | 'enemy', dmg: number, knock = 1) {
    const mesh = arrowMesh();
    mesh.position.copy(from);
    this.scene.add(mesh);
    this.list.push({ mesh, pos: from.clone(), vel: vel.clone(), team, dmg, life: 6, stuck: false, knock });
    G.audio.arrow(from.x, from.z);
  }

  /** Lob an arrow at a moving target, leading it a little. */
  fireAt(from: THREE.Vector3, target: THREE.Vector3, tv: THREE.Vector3 | null, team: 'player' | 'enemy', dmg: number, speed = 32, spread = 0.03) {
    const aim = target.clone();
    let d = aim.distanceTo(from);
    let t = d / speed;
    if (tv) aim.addScaledVector(tv, t * 0.8);
    d = aim.distanceTo(from); t = d / speed;
    const dir = aim.sub(from).normalize();
    const v = dir.multiplyScalar(speed);
    v.y += 0.5 * 18 * t;
    v.x += (Math.random() - 0.5) * spread * speed; v.y += (Math.random() - 0.5) * spread * speed; v.z += (Math.random() - 0.5) * spread * speed;
    this.fire(from, v, team, dmg);
  }

  update(dt: number) {
    const targets: Unit[] = [];
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      a.life -= dt;
      if (a.life <= 0) { this.scene.remove(a.mesh); this.list.splice(i, 1); continue; }
      if (a.stuck) continue;
      const steps = 3;
      let done = false;
      for (let s = 0; s < steps && !done; s++) {
        const h = dt / steps;
        a.vel.y -= 18 * h;
        a.pos.addScaledVector(a.vel, h);
        targets.length = 0;
        if (a.team === 'player') { for (const e of G.enemies) if (e.alive) targets.push(e); }
        else { if (G.player.alive) targets.push(G.player); for (const so of G.soldiers) if (so.alive) targets.push(so); }
        for (const u of targets) {
          const dy = a.pos.y - u.pos.y;
          if (dy < 0 || dy > u.height) continue;
          if (Math.hypot(a.pos.x - u.pos.x, a.pos.z - u.pos.z) < u.radius + 0.2) {
            u.takeDamage(a.dmg, a.pos.x - a.vel.x, a.pos.z - a.vel.z, a.knock, true);
            this.scene.remove(a.mesh); this.list.splice(i, 1);
            done = true; break;
          }
        }
        if (done) break;
        const fl = Math.max(heightAt(a.pos.x, a.pos.z), floorAt(a.pos.x, a.pos.z, 'enemy'));
        if (a.pos.y < fl) {
          a.stuck = true; a.life = Math.min(a.life, 8);
          a.pos.addScaledVector(a.vel, -0.01);
          G.audio.thunk(a.pos.x, a.pos.z);
          G.fx.dust(a.pos.x, a.pos.y, a.pos.z, 2, 0.1);
          done = true;
        }
      }
      if (this.list[i] === a) {
        a.mesh.position.copy(a.pos);
        if (!a.stuck) a.mesh.lookAt(a.pos.x + a.vel.x, a.pos.y + a.vel.y, a.pos.z + a.vel.z);
      }
    }
  }
}
