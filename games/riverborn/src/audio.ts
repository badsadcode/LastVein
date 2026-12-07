// Every sound in M0 is synthesized with Web Audio, so there is nothing to download:
// a river bed (filtered noise that swells with speed), a jungle bed (insects, distant birds),
// paddle splashes, hull scrapes and bumps, and a soft kalimba note for each well-timed stroke.

export class RiverAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private riverGain!: GainNode;
  private riverFilter!: BiquadFilterNode;
  private insectGain!: GainNode;
  private nextBird = 2;
  private nextNote = 0;
  private volume = 0.8;
  // A pentatonic scale for the kalimba; the rhythm streak climbs it.
  private static SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99];

  /** Must be called from a user gesture (browser autoplay rules). */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    // Brownish noise: warmer than white, like moving water.
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; d[i] = last * 3.2; }

    const river = this.loop();
    this.riverFilter = ctx.createBiquadFilter();
    this.riverFilter.type = 'lowpass';
    this.riverFilter.frequency.value = 600;
    this.riverGain = ctx.createGain();
    this.riverGain.gain.value = 0.25;
    river.connect(this.riverFilter).connect(this.riverGain).connect(this.master);

    // Insects: band-passed noise, gently pulsing.
    const ins = this.loop();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 5200;
    bp.Q.value = 6;
    this.insectGain = ctx.createGain();
    this.insectGain.gain.value = 0.05;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7.5;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.025;
    lfo.connect(lfoGain).connect(this.insectGain.gain);
    lfo.start();
    ins.connect(bp).connect(this.insectGain).connect(this.master);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  suspend(on: boolean) {
    if (!this.ctx) return;
    if (on) void this.ctx.suspend(); else void this.ctx.resume();
  }

  /** Per frame: the river's voice follows the canoe's speed through the water. */
  update(dt: number, speed: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.riverGain.gain.setTargetAtTime(0.18 + Math.min(0.25, speed * 0.08), t, 0.3);
    this.riverFilter.frequency.setTargetAtTime(420 + speed * 260, t, 0.3);
    this.nextBird -= dt;
    if (this.nextBird <= 0) {
      this.nextBird = 3 + Math.random() * 9;
      this.bird();
    }
  }

  splash(strength = 1) {
    this.burst(0.18 * strength, 900 + Math.random() * 500, 0.22, 'bandpass', 1.2);
  }

  scrape() {
    this.burst(0.22, 250, 0.5, 'lowpass', 0.7);
  }

  bump() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.25);
    const g = this.env(t, 0.35, 0.005, 0.3);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.35);
    this.burst(0.15, 400, 0.15, 'lowpass', 0.8);
  }

  /** A soft kalimba tine for a well-timed stroke; the streak climbs the scale. */
  kalimba(streak: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.currentTime < this.nextNote) return;
    this.nextNote = ctx.currentTime + 0.2;
    const t = ctx.currentTime;
    const f = RiverAudio.SCALE[Math.min(RiverAudio.SCALE.length - 1, streak + (Math.random() < 0.3 ? 1 : 0))];
    for (const [mul, amp, decay] of [[1, 0.09, 1.1], [5.4, 0.02, 0.18], [2, 0.015, 0.4]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * mul;
      const g = this.env(t, amp, 0.004, decay);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
  }

  /** Arrival: a little rising phrase. */
  fanfare() {
    const ctx = this.ctx;
    if (!ctx) return;
    [0, 2, 4, 5].forEach((i, k) => setTimeout(() => { this.nextNote = 0; this.kalimba(i); }, k * 220));
  }

  /** An axe biting wood: a hollow knock, brighter for a clean stroke. */
  chop(quality: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220 + quality * 120, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.12);
    const g = this.env(t, 0.35 * (0.5 + quality * 0.5), 0.003, 0.16);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.2);
    this.burst(0.25 * quality + 0.05, 1800 + quality * 1500, 0.06, 'bandpass', 1.5);
  }

  /** A tree starting to go: a slow, groaning creak. */
  creak(dur = 1.6) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t);
    o.frequency.linearRampToValueAtTime(48, t + dur);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 420;
    f.Q.value = 4;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 13;
    const lg = ctx.createGain();
    lg.gain.value = 18;
    lfo.connect(lg).connect(o.frequency);
    const g = this.env(t, 0.22, 0.4, dur);
    o.connect(f).connect(g).connect(this.master);
    o.start(t); lfo.start(t);
    o.stop(t + dur + 0.5); lfo.stop(t + dur + 0.5);
  }

  /** The crash of a big tree landing: a deep boom and a long rustle of leaves. */
  crash() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.8);
    const g = this.env(t, 0.7, 0.01, 0.9);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 1);
    this.burst(0.4, 300, 0.8, 'lowpass', 0.5);
    this.burst(0.18, 3000, 2.2, 'highpass', 0.5);
    for (let k = 0; k < 4; k++) setTimeout(() => this.bird(), 150 + k * 260);
  }

  /** A log hitting the water: a deep plunge and spray. */
  plunge(strength = 1) {
    this.burst(0.35 * strength, 500, 0.7, 'lowpass', 0.8);
    this.burst(0.2 * strength, 1400, 0.45, 'bandpass', 0.9);
  }

  thud(strength = 1) {
    this.burst(0.3 * strength, 180, 0.25, 'lowpass', 1);
  }

  /** Rope pulled tight round wood. */
  lash(quality: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(300, t);
    o.frequency.exponentialRampToValueAtTime(600 + quality * 400, t + 0.15);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900;
    f.Q.value = 3;
    const g = this.env(t, 0.06, 0.01, 0.18);
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.25);
    if (quality >= 1) { this.nextNote = 0; this.kalimba(3); }
  }

  /** Talking drums from the village: the welcome home. */
  drums() {
    const ctx = this.ctx;
    if (!ctx) return;
    const pattern = [0, 0.25, 0.5, 0.62, 0.75, 1.0, 1.25, 1.5, 1.62, 1.75, 2.0, 2.25, 2.5, 2.62, 2.75, 3.0];
    const t0 = ctx.currentTime + 0.05;
    pattern.forEach((p, i) => {
      const t = t0 + p * 0.9;
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f = i % 3 === 0 ? 95 : i % 3 === 1 ? 140 : 120;
      o.frequency.setValueAtTime(f * 1.4, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
      const g = this.env(t, i % 4 === 0 ? 0.5 : 0.3, 0.004, 0.3);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.4);
    });
  }

  private bird() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const base = 1800 + Math.random() * 1600;
    const notes = 2 + Math.floor(Math.random() * 4);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    pan.connect(this.master);
    for (let i = 0; i < notes; i++) {
      const t0 = t + i * (0.13 + Math.random() * 0.08);
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(base, t0);
      o.frequency.exponentialRampToValueAtTime(base * (Math.random() < 0.5 ? 1.35 : 0.75), t0 + 0.1);
      const g = this.env(t0, 0.025, 0.01, 0.12);
      o.connect(g).connect(pan);
      o.start(t0);
      o.stop(t0 + 0.16);
    }
  }

  private loop(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopStart = Math.random();
    src.start(0, Math.random() * 1.5);
    return src;
  }

  private burst(amp: number, freq: number, dur: number, type: BiquadFilterType, q: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.env(t, amp, 0.01, dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  private env(t: number, amp: number, attack: number, decay: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(amp, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }
}
