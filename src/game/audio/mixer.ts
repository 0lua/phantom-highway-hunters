/** Áudio original sintetizado, ativado somente por gesto do jogador. */
class RoadAudio {
  context: AudioContext | null = null;
  master: GainNode | null = null;
  music: GainNode | null = null;
  sfx: GainNode | null = null;
  engine: OscillatorNode | null = null;
  engineGain: GainNode | null = null;
  analyser: AnalyserNode | null = null;
  nextNote = 0; nextEmf = 0; nextAmbient = 0; beat = 0;
  start() {
    if (this.context) { void this.context.resume(); return; }
    this.context = new AudioContext(); const c = this.context;
    this.master = c.createGain(); this.master.gain.value = .38;
    const limiter = c.createDynamicsCompressor(); limiter.threshold.value = -12; limiter.ratio.value = 12;
    this.analyser = c.createAnalyser(); this.master.connect(limiter); limiter.connect(this.analyser); this.analyser.connect(c.destination);
    this.music = c.createGain(); this.music.gain.value = .16; this.music.connect(this.master);
    this.sfx = c.createGain(); this.sfx.gain.value = .32; this.sfx.connect(this.master);
    this.engine = c.createOscillator(); this.engine.type = 'sawtooth'; this.engine.frequency.value = 38;
    const filter = c.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 240;
    this.engineGain = c.createGain(); this.engineGain.gain.value = 0;
    this.engine.connect(filter); filter.connect(this.engineGain); this.engineGain.connect(this.sfx); this.engine.start();
  }
  tone(freq: number, duration: number, type: OscillatorType = 'sine', gain = .15, bus: GainNode | null = this.sfx) {
    const c = this.context; if (!c || !bus || c.state !== 'running') return;
    const o = c.createOscillator(); const g = c.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, c.currentTime); g.gain.exponentialRampToValueAtTime(.001, c.currentTime + duration);
    o.connect(g); g.connect(bus); o.start(); o.stop(c.currentTime + duration);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  }
  noise(duration: number, gain: number, cutoff: number) {
    const c = this.context; if (!c || !this.sfx) return;
    const buffer = c.createBuffer(1, Math.floor(c.sampleRate * duration), c.sampleRate); const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2);
    const source = c.createBufferSource(); const g = c.createGain(); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
    source.buffer = buffer; g.gain.value = gain; source.connect(f); f.connect(g); g.connect(this.sfx); source.start();
    source.onended = () => { source.disconnect(); f.disconnect(); g.disconnect(); };
  }
  shot(weapon: string) { this.noise(weapon === 'sal' ? .28 : .12, .8, 2200); this.tone(weapon === 'prata' ? 450 : 65, .18, 'triangle', .25); }
  update(time: number, emf: number, driving: boolean, speed: number, muted: boolean, active: boolean, rain: boolean) {
    const c = this.context; if (!c || !this.master || !this.engineGain || !this.engine || document.hidden) return;
    this.master.gain.setTargetAtTime(muted || !active ? 0 : .38, c.currentTime, .2);
    this.engineGain.gain.setTargetAtTime(driving ? .22 : 0, c.currentTime, .1);
    this.engine.frequency.setTargetAtTime(38 + Math.abs(speed) * 3, c.currentTime, .08);
    if (!active) return;
    if (time > this.nextNote) {
      this.nextNote = time + .65; const riff = [82.4, 82.4, 98, 73.4, 82.4, 110, 98, 73.4];
      this.tone(riff[this.beat++ % riff.length] ?? 82.4, .7, 'sawtooth', .2, this.music);
      this.tone(41.2, 1.2, 'triangle', .15, this.music);
    }
    if (emf > .12 && time > this.nextEmf) { this.nextEmf = time + Math.max(.12, 1.6 - emf * 1.4); this.tone(650 + emf * 1300, .055, 'square', .1 + emf * .1); }
    if (time > this.nextAmbient) {
      this.nextAmbient = time + 4;
      this.noise(2.5, rain ? .15 : .045, rain ? 3200 : 450);
      this.tone(4200, .15, 'sine', .07); this.tone(3800, .18, 'sine', .05);
      if (Math.floor(time) % 16 < 4) { this.tone(540, .35, 'sawtooth', .09); this.tone(390, .4, 'sawtooth', .06); }
      if (rain && Math.floor(time) % 24 < 4) this.noise(2, .25, 180);
    }
  }
  get levels() {
    if (!this.analyser) return { peak: 0, rms: 0 };
    const samples = new Float32Array(this.analyser.fftSize); this.analyser.getFloatTimeDomainData(samples);
    let sum = 0; let peak = 0; for (const n of samples) { sum += n * n; peak = Math.max(peak, Math.abs(n)); }
    return { peak, rms: Math.sqrt(sum / samples.length) };
  }
}
export const roadAudio = new RoadAudio();
