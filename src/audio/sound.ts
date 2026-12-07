// Procedural audio: every sound is synthesised with WebAudio. No samples, all original.
// Ambient beds (wind, water, lantern, cave drips, insects) are continuous loops whose levels
// the game sets; one-shots (steps, pick strikes, shots, thunder...) are short synthesised voices.
// Music is a sparse plucked-string (Karplus-Strong) generator with long silences.

type Bed = 'wind' | 'water' | 'lantern' | 'cave' | 'night' | 'crowd';

export type Sfx =
  | 'step' | 'stepRock' | 'pick' | 'pickRich' | 'coin' | 'splash' | 'shot' | 'rattle' | 'thunder' | 'tack'
  | 'click' | 'swish' | 'page' | 'hurt' | 'rockfall' | 'creak' | 'bird' | 'bray' | 'reel' | 'bite' | 'dice' | 'door' | 'success';

class SoundSystem {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private musicGain!: GainNode;
  private beds = new Map<Bed, { gain: GainNode; target: number }>();
  private noiseBuf!: AudioBuffer;
  private musicTimer = 0;
  private musicMood: 'none' | 'desert' | 'town' | 'mine' | 'triumph' = 'none';
  private volume = 0.8;
  private musicVolume = 0.5;
  private birdTimer = 0;

  /** Must be called from a user gesture. Safe to call repeatedly. */
  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.musicVolume * 0.6;
    this.musicGain.connect(this.master);
    // 2 s of white noise shared by everything.
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.makeBeds();
    window.setInterval(() => this.tick(), 250);
  }

  setVolume(v: number, music: number) {
    this.volume = v;
    this.musicVolume = music;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
    this.musicGain.gain.setTargetAtTime(music * 0.6, this.ctx.currentTime, 0.1);
  }

  suspend(on: boolean) {
    if (!this.ctx) return;
    if (on) this.ctx.suspend(); else this.ctx.resume();
  }

  private noise(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.loopStart = Math.random();
    return src;
  }

  private makeBeds() {
    const ctx = this.ctx!;
    const mk = (name: Bed, build: (out: GainNode) => void) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.master);
      build(g);
      this.beds.set(name, { gain: g, target: 0 });
    };
    // Wind: low-passed noise with a slow, wandering filter.
    mk('wind', (out) => {
      const n = this.noise();
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.7;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
      const lg = ctx.createGain(); lg.gain.value = 260;
      lfo.connect(lg).connect(f.frequency);
      const amp = ctx.createGain(); amp.gain.value = 0.55;
      const alfo = ctx.createOscillator(); alfo.frequency.value = 0.13;
      const ag = ctx.createGain(); ag.gain.value = 0.3;
      alfo.connect(ag).connect(amp.gain);
      n.connect(f).connect(amp).connect(out);
      n.start(); lfo.start(); alfo.start();
    });
    // Running water: band-passed noise with fast shimmer.
    mk('water', (out) => {
      const n = this.noise();
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.5;
      const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 3500;
      const amp = ctx.createGain(); amp.gain.value = 0.35;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 5.3;
      const lg = ctx.createGain(); lg.gain.value = 0.12;
      lfo.connect(lg).connect(amp.gain);
      n.connect(f).connect(f2).connect(amp).connect(out);
      n.start(); lfo.start();
    });
    // Lantern hiss: quiet high-passed noise.
    mk('lantern', (out) => {
      const n = this.noise();
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 5000;
      const amp = ctx.createGain(); amp.gain.value = 0.05;
      n.connect(f).connect(amp).connect(out);
      n.start();
    });
    // Cave room tone: very low rumble.
    mk('cave', (out) => {
      const n = this.noise();
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 160;
      const amp = ctx.createGain(); amp.gain.value = 0.5;
      n.connect(f).connect(amp).connect(out);
      n.start();
    });
    // Night insects: pulsed high tone.
    mk('night', (out) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 4300;
      const amp = ctx.createGain(); amp.gain.value = 0;
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 18;
      const lg = ctx.createGain(); lg.gain.value = 0.012;
      lfo.connect(lg).connect(amp.gain);
      const slow = ctx.createOscillator(); slow.frequency.value = 0.4;
      const sg = ctx.createGain(); sg.gain.value = 0.008;
      slow.connect(sg).connect(amp.gain);
      o.connect(amp).connect(out);
      o.start(); lfo.start(); slow.start();
    });
    // Saloon murmur: several band-passed noise "voices".
    mk('crowd', (out) => {
      for (let i = 0; i < 3; i++) {
        const n = this.noise();
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 300 + i * 220; f.Q.value = 3;
        const amp = ctx.createGain(); amp.gain.value = 0.15;
        const lfo = ctx.createOscillator(); lfo.frequency.value = 2 + i * 1.3;
        const lg = ctx.createGain(); lg.gain.value = 0.12;
        lfo.connect(lg).connect(amp.gain);
        n.connect(f).connect(amp).connect(out);
        n.start(); lfo.start();
      }
    });
  }

  setBeds(levels: Partial<Record<Bed, number>>) {
    if (!this.ctx) return;
    for (const [name, bed] of this.beds) {
      const v = levels[name] ?? 0;
      if (Math.abs(v - bed.target) < 0.001) continue;
      bed.target = v;
      bed.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.8);
    }
  }

  birdsEnabled = false;

  private tick() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.birdsEnabled && --this.birdTimer <= 0) {
      this.birdTimer = 12 + Math.random() * 40;
      this.play('bird', 0.25 + Math.random() * 0.3);
    }
  }

  /** Play a synthesised one-shot. */
  play(name: Sfx, vol = 1, pan = 0): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = vol;
    let dest: AudioNode = out;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(p); p.connect(this.sfx);
    } else out.connect(this.sfx);
    const env = (g: GainNode, a: number, peak: number, d: number) => {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    };
    const noiseHit = (type: BiquadFilterType, freq: number, q: number, a: number, peak: number, d: number, dst: AudioNode = dest) => {
      const n = this.noise();
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); env(g, a, peak, d);
      n.connect(f).connect(g).connect(dst);
      n.start(t); n.stop(t + a + d + 0.05);
      return f;
    };
    const tone = (type: OscillatorType, freq: number, a: number, peak: number, d: number, endFreq?: number, delay = 0) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t + delay);
      if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + delay + a + d);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(peak, t + delay + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + a + d);
      o.connect(g).connect(dest);
      o.start(t + delay); o.stop(t + delay + a + d + 0.05);
    };
    switch (name) {
      case 'step': noiseHit('bandpass', 900 + Math.random() * 500, 1.2, 0.005, 0.35, 0.09); noiseHit('lowpass', 300, 1, 0.005, 0.3, 0.06); break;
      case 'stepRock': noiseHit('bandpass', 2200, 2, 0.002, 0.25, 0.05); break;
      case 'pick':
        noiseHit('bandpass', 2600, 1.5, 0.001, 0.9, 0.12);
        tone('square', 1800 + Math.random() * 300, 0.001, 0.12, 0.25);
        tone('sine', 3700, 0.001, 0.08, 0.4);
        noiseHit('lowpass', 500, 1, 0.01, 0.4, 0.3);
        break;
      case 'pickRich': this.play('pick', vol); tone('sine', 2637, 0.002, 0.12, 0.6, undefined, 0.05); tone('sine', 3520, 0.002, 0.1, 0.7, undefined, 0.12); break;
      case 'coin': for (let i = 0; i < 3; i++) tone('sine', 2093 + i * 600, 0.002, 0.15, 0.25, undefined, i * 0.07); break;
      case 'splash': noiseHit('bandpass', 1200, 0.8, 0.01, 0.6, 0.45); noiseHit('highpass', 3000, 0.5, 0.005, 0.3, 0.25); break;
      case 'shot': noiseHit('lowpass', 1800, 0.5, 0.001, 1.4, 0.35); noiseHit('lowpass', 200, 1, 0.01, 1, 1.2); tone('sine', 90, 0.001, 0.7, 0.3, 40); break;
      case 'rattle': {
        const n = this.noise();
        const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 4000;
        const g = ctx.createGain(); g.gain.value = 0;
        const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 45;
        const lg = ctx.createGain(); lg.gain.value = 0.35;
        lfo.connect(lg).connect(g.gain);
        const env2 = ctx.createGain(); env(env2, 0.05, 1, 1.2);
        n.connect(f).connect(g).connect(env2).connect(dest);
        n.start(t); lfo.start(t); n.stop(t + 1.4); lfo.stop(t + 1.4);
        break;
      }
      case 'thunder': noiseHit('lowpass', 120, 0.7, 0.3, 1.5, 3.5); noiseHit('lowpass', 400, 0.5, 0.05, 0.6, 1.2); break;
      case 'tack': for (let i = 0; i < 2; i++) tone('triangle', 2400 + Math.random() * 600, 0.001, 0.05, 0.15, undefined, i * 0.08); break;
      case 'click': tone('square', 1200, 0.001, 0.08, 0.04); break;
      case 'swish': noiseHit('bandpass', 700, 0.6, 0.15, 0.25, 0.5); break;
      case 'page': noiseHit('highpass', 2500, 0.4, 0.05, 0.3, 0.25); noiseHit('bandpass', 4000, 1, 0.2, 0.15, 0.2); break;
      case 'hurt': tone('sawtooth', 220, 0.01, 0.25, 0.3, 120); noiseHit('lowpass', 800, 1, 0.005, 0.4, 0.2); break;
      case 'rockfall': for (let i = 0; i < 8; i++) { const f = noiseHit('bandpass', 400 + Math.random() * 1600, 1, 0.003, 0.5, 0.15); f.frequency.setValueAtTime(400 + Math.random() * 1600, t + i * 0.09); } noiseHit('lowpass', 150, 1, 0.05, 1.2, 1.5); break;
      case 'creak': tone('sawtooth', 140, 0.3, 0.06, 0.8, 110); break;
      case 'bird': { const base = 2400 + Math.random() * 1600; for (let i = 0; i < 3; i++) tone('sine', base, 0.01, 0.12, 0.12, base * (1.2 + Math.random() * 0.4), i * 0.18); break; }
      case 'bray': tone('sawtooth', 520, 0.05, 0.18, 0.35, 300); tone('sawtooth', 300, 0.05, 0.2, 0.5, 520, 0.42); break;
      case 'reel': for (let i = 0; i < 6; i++) tone('square', 3000, 0.001, 0.03, 0.02, undefined, i * 0.04); break;
      case 'bite': noiseHit('bandpass', 600, 2, 0.005, 0.5, 0.2); tone('sine', 300, 0.005, 0.3, 0.2, 150); break;
      case 'dice': for (let i = 0; i < 5; i++) noiseHit('bandpass', 2500 + Math.random() * 2000, 3, 0.001, 0.4, 0.04 + i * 0.01); break;
      case 'door': tone('sawtooth', 180, 0.05, 0.08, 0.5, 120); noiseHit('lowpass', 300, 1, 0.01, 0.5, 0.15); break;
      case 'success': [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone('triangle', f, 0.01, 0.18, 0.8, undefined, i * 0.12)); break;
    }
  }

  // ---------- Music ----------

  setMusic(mood: 'none' | 'desert' | 'town' | 'mine' | 'triumph') {
    if (mood === this.musicMood) return;
    this.musicMood = mood;
    clearTimeout(this.musicTimer);
    if (mood !== 'none') this.musicTimer = window.setTimeout(() => this.phrase(), mood === 'triumph' ? 100 : 2500);
  }

  /** One Karplus-Strong plucked note. */
  private pluck(freq: number, when: number, vol = 0.3, decay = 0.996) {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const dur = 2.6;
    const buf = ctx.createBuffer(1, Math.floor(sr * dur), sr);
    const d = buf.getChannelData(0);
    const period = Math.max(2, Math.floor(sr / freq));
    const ring = new Float32Array(period);
    for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;
    let idx = 0;
    for (let i = 0; i < d.length; i++) {
      const next = (idx + 1) % period;
      const v = (ring[idx] + ring[next]) * 0.5 * decay;
      d[i] = ring[idx];
      ring[idx] = v;
      idx = next;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = vol;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
    src.connect(f).connect(g).connect(this.musicGain);
    src.start(when);
  }

  private phrase() {
    if (!this.ctx || this.musicMood === 'none') return;
    if (this.ctx.state !== 'running') { this.musicTimer = window.setTimeout(() => this.phrase(), 2000); return; }
    const t = this.ctx.currentTime + 0.1;
    // A-minor-ish / D-dorian palette, open-string feel.
    const A = 110;
    const scale = [0, 3, 5, 7, 10, 12, 15, 17, 19]; // minor pentatonic + octave
    const st = (n: number) => A * Math.pow(2, n / 12);
    const mood = this.musicMood;
    const chords = mood === 'town' ? [[0, 7, 12, 16], [5, 12, 17, 21], [7, 14, 19, 23], [0, 7, 12, 15]] : [[0, 7, 12, 15], [-2, 5, 10, 14], [-4, 3, 8, 12], [-5, 2, 7, 12]];
    const beat = mood === 'town' ? 0.38 : 0.62;
    let time = t;
    const bars = mood === 'triumph' ? 4 : mood === 'town' ? 4 : 2 + Math.floor(Math.random() * 2);
    if (mood === 'triumph') {
      [[0, 7, 12, 16], [5, 9, 12, 17], [7, 11, 14, 19], [12, 16, 19, 24]].forEach((ch, i) => ch.forEach((n, j) => this.pluck(st(n + 12), t + i * 0.6 + j * 0.05, 0.25)));
      this.musicMood = 'desert';
      this.musicTimer = window.setTimeout(() => this.phrase(), 9000);
      return;
    }
    for (let b = 0; b < bars; b++) {
      const ch = chords[(b + Math.floor(Math.random() * 2)) % chords.length];
      // Arpeggiate the chord.
      ch.forEach((n, i) => this.pluck(st(n), time + i * beat * 0.5, 0.22));
      // A few melody notes above it.
      const notes = mood === 'mine' ? 1 : 2 + Math.floor(Math.random() * 3);
      for (let k = 0; k < notes; k++) {
        if (Math.random() < 0.3) continue;
        this.pluck(st(scale[Math.floor(Math.random() * scale.length)] + 12), time + beat * (2 + k), 0.18, 0.997);
      }
      time += beat * 4;
    }
    // Long silences: let the desert breathe.
    const rest = mood === 'town' ? 4000 + Math.random() * 6000 : 14000 + Math.random() * 22000;
    this.musicTimer = window.setTimeout(() => this.phrase(), (time - t) * 1000 + rest);
  }
}

export const sound = new SoundSystem();
