import * as THREE from 'three';

/** Final display-space pass: chromatic aberration, grade, contrast, vignette, film grain. */
export const CinematicShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    res: { value: new THREE.Vector2(1, 1) },
    grain: { value: 0.07 },
    ca: { value: 0.9 },
    vig: { value: 0.75 },
    sat: { value: 0.82 },
    lift: { value: new THREE.Vector3(0.012, 0.01, 0.014) },
    gain: { value: new THREE.Vector3(1.02, 0.99, 0.96) },
    danger: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, grain, ca, vig, sat, danger; uniform vec2 res; uniform vec3 lift, gain;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * ca * r2 * 0.03;
      vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, sat);
      c = c * gain + lift * (1.0 - c);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.28);
      c *= 1.0 - vig * smoothstep(0.08, 0.62, r2 * 1.5);
      c = mix(c, c * vec3(1.35, 0.45, 0.4), danger * smoothstep(0.05, 0.5, r2 * 1.5));
      float n = hash(floor(vUv * res) + fract(time * 7.13) * 91.7);
      c += (n - 0.5) * grain * (1.0 - l * 0.6);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

const MOTE_VS = `
attribute float size; attribute float seed; attribute vec3 tint;
uniform float time; uniform float focus;
varying float vA; varying vec3 vC;
void main(){
  vec3 p = position;
  p.x += sin(time * 0.3 + seed * 6.28) * 0.6;
  p.y += sin(time * 0.21 + seed * 12.0) * 0.4;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float z = -mv.z;
  float blur = abs(z - focus) / focus;            // out-of-focus motes grow and fade, like bokeh
  gl_PointSize = size * (1.0 + blur * 5.0) * (300.0 / z);
  vA = (0.75 / (1.0 + blur * 4.0)) * smoothstep(0.5, 2.5, z) * (0.6 + 0.4 * sin(time * 1.3 + seed * 40.0));
  vC = tint;
  gl_Position = projectionMatrix * mv;
}`;
const MOTE_FS = `
varying float vA; varying vec3 vC;
void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard;
  float a = smoothstep(0.5, 0.15, r) * vA; gl_FragColor = vec4(vC, a); }`;

/** Dust, pollen and embers drifting around the camera. */
export class Motes {
  points: THREE.Points;
  private pos: Float32Array;
  private tint: Float32Array;
  private mat: THREE.ShaderMaterial;
  private n = 1600;
  private box = new THREE.Vector3(70, 26, 70);
  constructor(scene: THREE.Scene) {
    const n = this.n;
    this.pos = new Float32Array(n * 3);
    this.tint = new Float32Array(n * 3);
    const size = new Float32Array(n), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * this.box.x;
      this.pos[i * 3 + 1] = Math.random() * this.box.y;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * this.box.z;
      size[i] = 0.04 + Math.random() * 0.09;
      seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('tint', new THREE.BufferAttribute(this.tint, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(size, 1));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: MOTE_VS, fragmentShader: MOTE_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, focus: { value: 7 } },
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    scene.add(this.points);
  }
  /** ember: 0..1 how much of the air is burning embers (sieges, occupation). */
  update(dt: number, cam: THREE.Vector3, focus: number, time: number, night: number, ember: number, wind: number) {
    this.mat.uniforms.time.value = time;
    this.mat.uniforms.focus.value = Math.max(2, focus);
    const p = this.pos, bx = this.box.x, by = this.box.y, bz = this.box.z;
    const day = new THREE.Color(0.55, 0.5, 0.42), nite = new THREE.Color(0.32, 0.38, 0.5), emb = new THREE.Color(1.0, 0.32, 0.12);
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      const isEmber = (i % 10) / 10 < ember * 0.7;
      p[k] += (wind * 0.8 + (isEmber ? 0.3 : 0)) * dt;
      p[k + 1] += (isEmber ? 1.1 : -0.05) * dt;
      p[k + 2] += wind * 0.3 * dt;
      // wrap around the camera
      let x = p[k] - cam.x, y = p[k + 1] - (cam.y - 8), z = p[k + 2] - cam.z;
      if (x > bx / 2) p[k] -= bx; else if (x < -bx / 2) p[k] += bx;
      if (z > bz / 2) p[k + 2] -= bz; else if (z < -bz / 2) p[k + 2] += bz;
      if (y > by) p[k + 1] -= by; else if (y < 0) p[k + 1] += by;
      x = y = z = 0;
      const c = isEmber ? emb : night > 0.5 ? nite : day;
      const b = isEmber ? 1.6 : 0.5 + (1 - night) * 0.3;
      this.tint[k] = c.r * b; this.tint[k + 1] = c.g * b; this.tint[k + 2] = c.b * b;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.attributes.tint as THREE.BufferAttribute).needsUpdate = true;
  }
}
