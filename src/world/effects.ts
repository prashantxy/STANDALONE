import * as THREE from 'three';
import { rand } from '../core/util';
import { heightAt } from './terrain';

const VS = `
attribute float size; attribute float alpha; attribute vec3 color;
varying float vA; varying vec3 vC;
void main(){ vA = alpha; vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_PointSize = size * (420.0 / -mv.z); gl_Position = projectionMatrix * mv; }`;
const FS = `
varying float vA; varying vec3 vC;
void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if(r>0.5) discard;
  float a = smoothstep(0.5, 0.0, r) * vA; gl_FragColor = vec4(vC, a); }`;

class Pool {
  max: number;
  pos: Float32Array; vel: Float32Array; col: Float32Array; size: Float32Array; alpha: Float32Array;
  life: Float32Array; maxLife: Float32Array; grav: Float32Array; drag: Float32Array; grow: Float32Array; size0: Float32Array;
  geo = new THREE.BufferGeometry();
  points: THREE.Points;
  head = 0;
  constructor(max: number, additive: boolean) {
    this.max = max;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max); this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    this.grow = new Float32Array(max); this.size0 = new Float32Array(max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, r: number, g: number, b: number, grav = 0, drag = 0, grow = 0) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
    this.life[i] = life; this.maxLife[i] = life; this.size0[i] = size; this.size[i] = size;
    this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow; this.alpha[i] = 1;
  }
  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = 1 - this.drag[i] * dt;
      this.vel[i * 3] *= k; this.vel[i * 3 + 2] *= k;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, t * 2.5);
      this.size[i] = this.size0[i] * (1 + this.grow[i] * (1 - t));
    }
    for (const n of ['position', 'color', 'size', 'alpha']) (this.geo.attributes[n] as THREE.BufferAttribute).needsUpdate = true;
  }
}

interface Debris { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; life: number }

export class Effects {
  add = new Pool(2600, true);
  norm = new Pool(2600, false);
  debris: Debris[] = [];
  debrisGeo = new THREE.DodecahedronGeometry(0.3, 0);
  shake = 0;
  flash = 0;
  constructor(public scene: THREE.Scene, private stoneMat: THREE.Material) {
    scene.add(this.add.points, this.norm.points);
  }
  sparks(x: number, y: number, z: number, n = 14) {
    for (let i = 0; i < n; i++) this.add.spawn(x, y, z, rand(-5, 5), rand(1, 6), rand(-5, 5), rand(0.15, 0.4), rand(0.08, 0.16), 1, rand(0.6, 0.85), 0.3, 14, 1);
  }
  blood(x: number, y: number, z: number, n = 12) {
    for (let i = 0; i < n; i++) this.norm.spawn(x, y, z, rand(-2.5, 2.5), rand(0.5, 3.5), rand(-2.5, 2.5), rand(0.3, 0.7), rand(0.1, 0.22), rand(0.28, 0.4), 0.02, 0.02, 12, 1);
  }
  dust(x: number, y: number, z: number, n = 10, spread = 1, col = 0.42) {
    for (let i = 0; i < n; i++) this.norm.spawn(x + rand(-spread, spread), y + rand(0, spread * 0.6), z + rand(-spread, spread), rand(-1.5, 1.5), rand(0.3, 1.8), rand(-1.5, 1.5), rand(0.8, 2.2), rand(0.6, 1.4), col, col * 0.95, col * 0.88, -0.2, 1.4, 2.2);
  }
  smoke(x: number, y: number, z: number, s = 1) {
    this.norm.spawn(x + rand(-0.4, 0.4), y, z + rand(-0.4, 0.4), rand(-0.3, 0.3), rand(1.2, 2.4), rand(-0.3, 0.3), rand(2.5, 4.5), rand(0.8, 1.5) * s, 0.09, 0.085, 0.08, -0.15, 0.3, 3);
  }
  fire(x: number, y: number, z: number, s = 1) {
    this.add.spawn(x + rand(-0.12, 0.12) * s, y, z + rand(-0.12, 0.12) * s, rand(-0.2, 0.2), rand(1, 2.2) * s, rand(-0.2, 0.2), rand(0.25, 0.5), rand(0.25, 0.45) * s, 1, rand(0.35, 0.55), 0.1, -1, 0.5, -0.6);
    if (Math.random() < 0.08) this.add.spawn(x, y + 0.3, z, rand(-0.6, 0.6), rand(2, 4), rand(-0.6, 0.6), rand(0.8, 1.6), 0.06, 1, 0.5, 0.15, -0.3, 0.2);
  }
  magic(x: number, y: number, z: number, r: number, g: number, b: number) {
    this.add.spawn(x + rand(-0.6, 0.6), y + rand(-0.3, 0.3), z + rand(-0.6, 0.6), 0, rand(0.4, 1.2), 0, rand(0.8, 1.6), rand(0.12, 0.25), r, g, b, -0.2, 0.3);
  }
  burst(x: number, y: number, z: number, n: number, r: number, g: number, b: number) {
    for (let i = 0; i < n; i++) this.add.spawn(x, y, z, rand(-6, 6), rand(0, 7), rand(-6, 6), rand(0.4, 1.2), rand(0.15, 0.35), r, g, b, 3, 1.5);
  }
  /** Stone chunks that fly, fall and settle. */
  rubble(x: number, y: number, z: number, n: number, spread = 2) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.stoneMat);
      m.position.set(x + rand(-spread, spread), y + rand(0, 2), z + rand(-spread, spread));
      m.scale.setScalar(rand(0.5, 1.8));
      m.castShadow = true;
      this.scene.add(m);
      this.debris.push({ mesh: m, v: new THREE.Vector3(rand(-5, 5), rand(2, 8), rand(-5, 5)), spin: new THREE.Vector3(rand(-6, 6), rand(-6, 6), rand(-6, 6)), life: rand(4, 7) });
    }
    this.dust(x, y, z, 26, spread + 1);
  }
  update(dt: number) {
    this.add.update(dt); this.norm.update(dt);
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      const p = d.mesh.position;
      const gh = heightAt(p.x, p.z) + 0.15;
      if (p.y > gh || d.v.y > 0) {
        d.v.y -= 20 * dt;
        p.addScaledVector(d.v, dt);
        d.mesh.rotation.x += d.spin.x * dt; d.mesh.rotation.y += d.spin.y * dt;
      }
      if (p.y < gh) { p.y = gh; d.v.multiplyScalar(0.3); d.v.y = Math.abs(d.v.y) * 0.3; d.spin.multiplyScalar(0.5); }
      if (d.life < 1) d.mesh.scale.multiplyScalar(1 - dt * 2);
      if (d.life <= 0) { this.scene.remove(d.mesh); this.debris.splice(i, 1); }
    }
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.flash = Math.max(0, this.flash - dt * 2);
  }
}
