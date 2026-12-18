import * as THREE from 'three';
import { clamp, lerp, smooth } from '../core/util';

const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }`;
const SKY_FS = `
uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 moonDir; uniform float stars; uniform float cloud; uniform float time;
varying vec3 vDir;
float h(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n3(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  vec3 col = mix(horizon, top, pow(y, 0.55));
  if (d.y < 0.0) col = horizon * 0.8;
  float s = max(dot(d, sunDir), 0.0);
  col += sunCol * (pow(s, 600.0) * 3.0 + pow(s, 12.0) * 0.35 + pow(s, 3.0) * 0.12);
  float m = max(dot(d, moonDir), 0.0);
  col += vec3(0.75,0.8,0.9) * (smoothstep(0.9993, 0.9996, m) * 1.4 + pow(m, 40.0) * 0.08) * stars;
  vec3 sp = floor(d * 380.0);
  float st = step(0.9965, h(sp)) * stars * smoothstep(0.0, 0.25, d.y);
  col += vec3(st) * (0.6 + 0.4*sin(time*2.0 + h(sp)*40.0));
  // drifting cloud banks
  vec2 uv = d.xz / (d.y + 0.15);
  float c = n3(vec3(uv*1.2 + time*0.01, time*0.005)) * 0.6 + n3(vec3(uv*3.0 - time*0.02, 1.0)) * 0.4;
  c = smoothstep(0.45 - cloud*0.25, 0.85, c) * smoothstep(0.0, 0.3, d.y);
  col = mix(col, horizon * 0.7 + sunCol * 0.05, c * 0.85);
  gl_FragColor = vec4(col, 1.0);
}`;

type Key = { t: number; top: number; hor: number; sun: number; sunI: number; amb: number; fog: number };
// t: 0 dawn, .25 noon, .5 dusk, .75 midnight
const KEYS: Key[] = [
  { t: 0.0, top: 0x2b3446, hor: 0x8a6a58, sun: 0xffa070, sunI: 0.9, amb: 0.42, fog: 0x5a5250 },
  { t: 0.1, top: 0x40546c, hor: 0x9aa0a0, sun: 0xffd7aa, sunI: 2.4, amb: 0.6, fog: 0x7c8286 },
  { t: 0.3, top: 0x4a5e78, hor: 0xa3a9ab, sun: 0xfff1dc, sunI: 3.0, amb: 0.68, fog: 0x868d92 },
  { t: 0.44, top: 0x3a4660, hor: 0xa07f68, sun: 0xffb27a, sunI: 2.2, amb: 0.55, fog: 0x7a6a62 },
  { t: 0.52, top: 0x1a1f30, hor: 0x6a3f36, sun: 0xff7040, sunI: 0.6, amb: 0.35, fog: 0x3c2f30 },
  { t: 0.6, top: 0x080b14, hor: 0x1d2330, sun: 0x8aa0d0, sunI: 0.45, amb: 0.22, fog: 0x161b24 },
  { t: 0.75, top: 0x05070d, hor: 0x141a26, sun: 0x8aa0d0, sunI: 0.5, amb: 0.2, fog: 0x10141c },
  { t: 0.92, top: 0x0b1020, hor: 0x2a2a34, sun: 0x8aa0d0, sunI: 0.4, amb: 0.24, fog: 0x1c1e26 },
  { t: 1.0, top: 0x2b3446, hor: 0x8a6a58, sun: 0xffa070, sunI: 0.9, amb: 0.42, fog: 0x5a5250 },
];

const ca = new THREE.Color(), cb = new THREE.Color();
function mixHex(a: number, b: number, t: number, out: THREE.Color) { return out.copy(ca.setHex(a)).lerp(cb.setHex(b), t); }

export class Sky {
  dome: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  sun = new THREE.DirectionalLight(0xffffff, 2);
  hemi = new THREE.HemisphereLight(0x8090a0, 0x2a2420, 0.5);
  fog: THREE.FogExp2;
  weather: 'clear' | 'overcast' | 'rain' | 'mist' = 'overcast';
  weatherT = 120;
  rainAmt = 0;
  mistAmt = 0;
  rain: THREE.LineSegments;
  private rainPos: Float32Array;
  night = 0;
  dangerTint = 0;

  constructor(private scene: THREE.Scene) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() },
        sunCol: { value: new THREE.Color() }, moonDir: { value: new THREE.Vector3() }, stars: { value: 0 }, cloud: { value: 0.5 }, time: { value: 0 },
      },
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), this.mat);
    this.dome.renderOrder = -1;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.fog = new THREE.FogExp2(0x777777, 0.008);
    scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target, this.hemi);
    // rain streaks around the camera
    const n = 1400;
    this.rainPos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60;
      this.rainPos.set([x, y, z, x + 0.1, y - 0.9, z], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x9aa4b0, transparent: true, opacity: 0 }));
    this.rain.frustumCulled = false;
    scene.add(this.rain);
  }

  update(dt: number, t: number, focus: THREE.Vector3, elapsed: number) {
    // weather state machine
    this.weatherT -= dt;
    if (this.weatherT <= 0) {
      const r = Math.random();
      this.weather = r < 0.3 ? 'clear' : r < 0.6 ? 'overcast' : r < 0.82 ? 'rain' : 'mist';
      this.weatherT = 90 + Math.random() * 150;
    }
    this.rainAmt += ((this.weather === 'rain' ? 1 : 0) - this.rainAmt) * dt * 0.2;
    this.mistAmt += ((this.weather === 'mist' ? 1 : 0) - this.mistAmt) * dt * 0.15;
    const cloudTarget = this.weather === 'clear' ? 0.2 : this.weather === 'overcast' ? 0.75 : 0.95;
    this.mat.uniforms.cloud.value += (cloudTarget - this.mat.uniforms.cloud.value) * dt * 0.1;

    let a = KEYS[0], b = KEYS[1];
    for (let i = 0; i < KEYS.length - 1; i++) if (t >= KEYS[i].t && t <= KEYS[i + 1].t) { a = KEYS[i]; b = KEYS[i + 1]; break; }
    const k = (t - a.t) / Math.max(0.0001, b.t - a.t);
    const u = this.mat.uniforms;
    const gloom = this.rainAmt * 0.35 + this.mistAmt * 0.15;
    mixHex(a.top, b.top, k, u.top.value).multiplyScalar(1 - gloom);
    mixHex(a.hor, b.hor, k, u.horizon.value).multiplyScalar(1 - gloom * 0.6);
    mixHex(a.sun, b.sun, k, u.sunCol.value);
    const fogC = mixHex(a.fog, b.fog, k, new THREE.Color()).multiplyScalar(1 - gloom * 0.5);
    if (this.dangerTint > 0) fogC.lerp(new THREE.Color(0x4a1c14), this.dangerTint * 0.35);
    this.fog.color.copy(fogC);
    u.horizon.value.lerp(fogC, 0.5);

    const ang = t * Math.PI * 2; // 0 = sunrise (east), .25 = zenith
    const sunDir = new THREE.Vector3(Math.cos(ang), Math.sin(ang), 0.35).normalize();
    const moonDir = sunDir.clone().multiplyScalar(-1);
    u.sunDir.value.copy(sunDir);
    u.moonDir.value.copy(moonDir);
    this.night = smooth(0.02, -0.18, sunDir.y);
    u.stars.value = this.night * (1 - this.mat.uniforms.cloud.value * 0.6);
    u.time.value = elapsed;
    // the key light is the sun by day, the moon by night
    const lightDir = sunDir.y > -0.05 ? sunDir : moonDir;
    this.sun.position.copy(focus).addScaledVector(lightDir.clone().setY(Math.max(lightDir.y, 0.25)).normalize(), 160);
    this.sun.target.position.copy(focus);
    this.sun.color.copy(u.sunCol.value);
    this.sun.intensity = lerp(a.sunI, b.sunI, k) * (1 - gloom * 0.6);
    this.hemi.intensity = lerp(a.amb, b.amb, k) * 1.7;
    this.hemi.color.copy(u.top.value).lerp(new THREE.Color(0x9aa8b8), 0.5);
    this.hemi.groundColor.setHex(0x2a241e).multiplyScalar(1 - this.night * 0.6);
    this.fog.density = 0.0065 + this.night * 0.004 + this.rainAmt * 0.006 + this.mistAmt * 0.014 + this.dangerTint * 0.003;
    this.dome.position.copy(focus);

    // rain
    const rm = this.rain.material as THREE.LineBasicMaterial;
    rm.opacity = clamp(this.rainAmt, 0, 1) * 0.35;
    this.rain.visible = this.rainAmt > 0.02;
    if (this.rain.visible) {
      const p = this.rainPos;
      for (let i = 0; i < p.length; i += 6) {
        p[i + 1] -= 32 * dt; p[i + 4] -= 32 * dt;
        if (p[i + 1] < -2) { const y = 26 + Math.random() * 4; p[i + 1] = y; p[i + 4] = y - 0.9; }
      }
      this.rain.position.set(focus.x, focus.y - 4, focus.z);
      (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
