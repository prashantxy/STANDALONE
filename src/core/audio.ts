/**
 * Procedural audio: every sound is synthesised with WebAudio, so the game ships no audio files.
 * Positional sounds are attenuated and panned against the listener (camera).
 */
export class Sfx {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  musicBus!: GainNode;
  ambBus!: GainNode;
  noise!: AudioBuffer;
  lx = 0; lz = 0; lyaw = 0;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private rainGain!: GainNode;
  private nextPad = 0;
  private nextBeat = 0;
  private beat = 0;
  battle = 0; // 0..1 battle intensity target
  private battleCur = 0;
  private padChord = 0;

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.32; this.musicBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = 0.5; this.ambBus.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Wind bed: looping noise through a slowly wandering band-pass.
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise; wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 380; this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.18;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.ambBus);
    wind.start();
    // Rain bed (silent until weather turns).
    const rain = ctx.createBufferSource();
    rain.buffer = this.noise; rain.loop = true; rain.playbackRate.value = 0.7;
    const rf = ctx.createBiquadFilter(); rf.type = 'highpass'; rf.frequency.value = 2400;
    this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0;
    rain.connect(rf).connect(this.rainGain).connect(this.ambBus);
    rain.start();
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  setListener(x: number, z: number, yaw: number) { this.lx = x; this.lz = z; this.lyaw = yaw; }

  /** Gain + pan for a world position. Returns null when inaudible. */
  private spatial(x?: number, z?: number, range = 60): { g: number; pan: number } | null {
    if (x === undefined || z === undefined) return { g: 1, pan: 0 };
    const dx = x - this.lx, dz = z - this.lz;
    const d = Math.hypot(dx, dz);
    if (d > range * 2.2) return null;
    const g = 1 / (1 + (d / range) * (d / range) * 4);
    // camera right vector = (cos yaw, -sin yaw)
    const rx = Math.cos(this.lyaw), rz = -Math.sin(this.lyaw);
    const pan = d > 0.01 ? Math.max(-0.85, Math.min(0.85, (dx * rx + dz * rz) / d)) : 0;
    return { g, pan };
  }

  private out(g: number, pan: number) {
    const ctx = this.ctx!;
    const gain = ctx.createGain(); gain.gain.value = g;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    gain.connect(p).connect(this.sfx);
    return gain;
  }

  private burst(o: { dur: number; type: BiquadFilterType; f: number; f2?: number; q?: number; gain: number; attack?: number; x?: number; z?: number; range?: number; rate?: number; delay?: number }) {
    if (!this.ready) return;
    const s = this.spatial(o.x, o.z, o.range); if (!s) return;
    const ctx = this.ctx!, t = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = o.rate ?? 1;
    const f = ctx.createBiquadFilter(); f.type = o.type; f.frequency.setValueAtTime(o.f, t); f.Q.value = o.q ?? 1;
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.005));
    env.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f).connect(env).connect(this.out(s.g, s.pan));
    src.start(t, Math.random() * 1.5); src.stop(t + o.dur + 0.05);
  }

  private tone(o: { f: number; f2?: number; dur: number; type?: OscillatorType; gain: number; attack?: number; x?: number; z?: number; range?: number; lp?: number; delay?: number }) {
    if (!this.ready) return;
    const s = this.spatial(o.x, o.z, o.range); if (!s) return;
    const ctx = this.ctx!, t = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator(); osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.005));
    env.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    let node: AudioNode = osc;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; node.connect(f); node = f; }
    node.connect(env).connect(this.out(s.g, s.pan));
    osc.start(t); osc.stop(t + o.dur + 0.05);
  }

  swing(x?: number, z?: number, heavy = false) {
    this.burst({ dur: heavy ? 0.32 : 0.2, type: 'bandpass', f: heavy ? 300 : 600, f2: heavy ? 1400 : 2400, q: 1.4, gain: heavy ? 0.35 : 0.22, attack: 0.04, x, z, range: 25 });
  }
  hit(x?: number, z?: number) {
    this.burst({ dur: 0.14, type: 'lowpass', f: 1400, gain: 0.55, x, z, range: 30 });
    this.tone({ f: 120, f2: 50, dur: 0.15, gain: 0.5, x, z, range: 30 });
  }
  clang(x?: number, z?: number) {
    for (const [f, g] of [[620, 0.16], [1470, 0.1], [2390, 0.07], [3310, 0.04]] as const)
      this.tone({ f: f * (0.95 + Math.random() * 0.1), dur: 0.5, gain: g, x, z, range: 35 });
    this.burst({ dur: 0.06, type: 'highpass', f: 3000, gain: 0.3, x, z, range: 35 });
  }
  thud(x?: number, z?: number) {
    this.burst({ dur: 0.35, type: 'lowpass', f: 320, gain: 0.7, x, z, range: 50 });
    this.tone({ f: 70, f2: 38, dur: 0.3, gain: 0.5, x, z, range: 50 });
  }
  collapse(x?: number, z?: number) {
    this.burst({ dur: 2.2, type: 'lowpass', f: 500, f2: 120, gain: 0.9, attack: 0.02, x, z, range: 120, rate: 0.6 });
    for (let i = 0; i < 5; i++) this.tone({ f: 60 + Math.random() * 30, f2: 30, dur: 0.4, gain: 0.5, x, z, range: 120, delay: i * 0.18 + Math.random() * 0.1 });
  }
  step(x?: number, z?: number, soft = 0.07) {
    this.burst({ dur: 0.07, type: 'bandpass', f: 260 + Math.random() * 160, q: 0.8, gain: soft, x, z, range: 14 });
  }
  arrow(x?: number, z?: number) {
    this.burst({ dur: 0.18, type: 'highpass', f: 2500, f2: 5000, gain: 0.18, x, z, range: 30 });
    this.tone({ f: 180, f2: 90, dur: 0.12, gain: 0.12, x, z, range: 30 });
  }
  thunk(x?: number, z?: number) {
    this.burst({ dur: 0.08, type: 'bandpass', f: 900, q: 2, gain: 0.3, x, z, range: 25 });
  }
  horn(x?: number, z?: number) {
    if (!this.ready) return;
    const s = this.spatial(x, z, 400); if (!s) return;
    const ctx = this.ctx!, t = ctx.currentTime;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.5, t + 0.6);
    env.gain.setValueAtTime(0.5, t + 2.2);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 3.6);
    f.connect(env).connect(this.out(Math.max(0.35, s.g), s.pan));
    for (const fr of [98, 147, 98.6]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(fr * 0.94, t); o.frequency.linearRampToValueAtTime(fr, t + 0.5);
      o.connect(f); o.start(t); o.stop(t + 3.7);
    }
  }
  build(x?: number, z?: number) {
    for (let i = 0; i < 3; i++) this.tone({ f: 180 + Math.random() * 90, f2: 90, dur: 0.09, gain: 0.3, x, z, range: 30, delay: i * 0.16, type: 'triangle' });
  }
  chop(x?: number, z?: number) {
    this.tone({ f: 260, f2: 120, dur: 0.1, gain: 0.35, x, z, range: 25, type: 'triangle' });
    this.burst({ dur: 0.08, type: 'bandpass', f: 1200, gain: 0.25, x, z, range: 25 });
  }
  groan(x?: number, z?: number) {
    this.tone({ f: 150 + Math.random() * 40, f2: 55, dur: 0.6, type: 'sawtooth', gain: 0.16, lp: 700, x, z, range: 30, attack: 0.04 });
  }
  roar(x?: number, z?: number) {
    this.tone({ f: 90, f2: 50, dur: 0.9, type: 'sawtooth', gain: 0.22, lp: 500, x, z, range: 40, attack: 0.1 });
    this.burst({ dur: 0.8, type: 'bandpass', f: 400, gain: 0.2, x, z, range: 40, attack: 0.1 });
  }
  ui() { this.tone({ f: 1100, f2: 900, dur: 0.05, gain: 0.08, type: 'triangle' }); }
  deny() { this.tone({ f: 220, f2: 160, dur: 0.15, gain: 0.12, type: 'square', lp: 900 }); }
  chime() {
    for (const [f, d] of [[523, 0], [659, 0.12], [784, 0.24]] as const) this.tone({ f, dur: 1.4, gain: 0.1, delay: d, type: 'triangle' });
  }
  pickup() { this.tone({ f: 660, f2: 990, dur: 0.18, gain: 0.08, type: 'triangle' }); }
  heartbeat() { this.tone({ f: 55, f2: 40, dur: 0.25, gain: 0.5 }); this.tone({ f: 50, f2: 35, dur: 0.25, gain: 0.35, delay: 0.25 }); }

  setRain(v: number) { if (this.ready) this.rainGain.gain.setTargetAtTime(v * 0.12, this.ctx!.currentTime, 1); }

  /** Called every frame: wind movement + music scheduling. */
  update(night: number) {
    if (!this.ready) return;
    const ctx = this.ctx!, t = ctx.currentTime;
    this.windFilter.frequency.setTargetAtTime(300 + Math.sin(t * 0.13) * 140 + Math.sin(t * 0.41) * 60, t, 0.5);
    this.windGain.gain.setTargetAtTime(0.13 + 0.07 * Math.sin(t * 0.21) + night * 0.05, t, 0.8);
    this.battleCur += (this.battle - this.battleCur) * 0.01;
    // Ambient pad: slow minor chords.
    if (t > this.nextPad) {
      const chords = [[146.8, 174.6, 220], [130.8, 155.6, 196], [116.5, 146.8, 174.6], [110, 130.8, 164.8]];
      const ch = chords[this.padChord++ % chords.length];
      const dur = 9;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520 + this.battleCur * 300;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.14, t + 3);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 1.5);
      f.connect(env).connect(this.musicBus);
      for (const fr of ch) for (const det of [-4, 4]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr / 2; o.detune.value = det;
        o.connect(f); o.start(t); o.stop(t + dur + 1.6);
      }
      this.nextPad = t + dur - 1;
    }
    // War drums during sieges.
    if (this.battleCur > 0.15) {
      if (this.nextBeat < t) this.nextBeat = t + 0.05;
      while (this.nextBeat < t + 0.2) {
        const b = this.beat++ % 8;
        const bt = this.nextBeat;
        const vol = this.battleCur * 0.55;
        if (b === 0 || b === 3 || b === 4 || b === 6) this.drum(bt, b === 0 ? 62 : 75, vol);
        if (b === 7) this.drum(bt, 95, vol * 0.6);
        this.nextBeat += 0.32;
      }
    }
  }
  private drum(t: number, f: number, g: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.3);
    const env = ctx.createGain(); env.gain.setValueAtTime(g, t); env.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(env).connect(this.musicBus); o.start(t); o.stop(t + 0.5);
  }
}
