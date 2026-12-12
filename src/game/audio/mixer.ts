/** Áudio original sintetizado, ativado somente por gesto do jogador. */
class RoadAudio {
  context: AudioContext | null = null;
  master: GainNode | null = null;
  music: GainNode | null = null;
  sfx: GainNode | null = null;
  engine: OscillatorNode | null = null;
  engineSub: OscillatorNode | null = null;
  engineFilter: BiquadFilterNode | null = null;
  engineGain: GainNode | null = null;
  analyser: AnalyserNode | null = null;
  nextNote = 0; nextEmf = 0; nextAmbient = 0; beat = 0;
  start() {
    if (this.context) { void this.context.resume(); return; }
    this.context = new AudioContext(); const c = this.context;
    this.master = c.createGain(); this.master.gain.value = .30;
    const limiter = c.createDynamicsCompressor(); limiter.threshold.value = -12; limiter.ratio.value = 12;
    this.analyser = c.createAnalyser(); this.master.connect(limiter); limiter.connect(this.analyser); this.analyser.connect(c.destination);
    this.music = c.createGain(); this.music.gain.value = .07; this.music.connect(this.master);
    this.sfx = c.createGain(); this.sfx.gain.value = .32; this.sfx.connect(this.master);
    // Motor V8 sintetizado: dente-de-serra + sub-oscilador uma oitava abaixo,
    // com filtro que abre conforme rotação/acelerador (update()).
    this.engine = c.createOscillator(); this.engine.type = 'sawtooth'; this.engine.frequency.value = 42;
    this.engineSub = c.createOscillator(); this.engineSub.type = 'square'; this.engineSub.frequency.value = 21;
    const subGain = c.createGain(); subGain.gain.value = .55;
    this.engineFilter = c.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 240;
    this.engineGain = c.createGain(); this.engineGain.gain.value = 0;
    this.engine.connect(this.engineFilter); this.engineSub.connect(subGain); subGain.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain); this.engineGain.connect(this.sfx);
    this.engine.start(); this.engineSub.start();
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
  /** Batida do carro: baque grave + ruído de lata. */
  crash() { this.noise(.35, .9, 520); this.tone(52, .32, 'triangle', .45); }
  update(time: number, emf: number, driving: boolean, speed: number, muted: boolean, active: boolean, rain: boolean, throttle = 0) {
    const c = this.context; if (!c || !this.master || !this.engineGain || !this.engine || document.hidden) return;
    this.master.gain.setTargetAtTime(muted || !active ? 0 : .30, c.currentTime, .2);
    // Rotação acompanha velocidade E pé no acelerador (subir de giro ao
    // acelerar/frear com o pedal), filtro abre junto; marcha lenta audível.
    const load = driving ? Math.abs(throttle) : 0;
    const rpm = 42 + Math.abs(speed) * 3.4 + load * 20;
    this.engineGain.gain.setTargetAtTime(driving ? .15 + Math.min(.13, Math.abs(speed) * .004) + load * .05 : 0, c.currentTime, .1);
    this.engine.frequency.setTargetAtTime(rpm, c.currentTime, .08);
    if (this.engineSub) this.engineSub.frequency.setTargetAtTime(rpm / 2, c.currentTime, .08);
    if (this.engineFilter) this.engineFilter.frequency.setTargetAtTime(230 + Math.abs(speed) * 24 + load * 320, c.currentTime, .1);
    if (!active) return;
    // Sem riff repetitivo (irritante, feedback do Paulo): silêncio e
    // ambiente mandam. Só dirigindo entra um baixo de rock bem discreto
    // e espaçado; tensão grave só quando o EMF está alto.
    if (time > this.nextNote) {
      this.nextNote = time + (driving ? 2.4 : 6);
      if (driving) {
        const riff = [82.4, 98, 73.4, 110];
        this.tone(riff[this.beat++ % riff.length] ?? 82.4, 1.6, 'triangle', .10, this.music);
      } else if (emf > .55) {
        this.tone(55, 2.2, 'sine', .08, this.music);
      }
    }
    if (emf > .12 && time > this.nextEmf) { this.nextEmf = time + Math.max(.12, 1.6 - emf * 1.4); this.tone(650 + emf * 1300, .055, 'square', .1 + emf * .1); }
    if (time > this.nextAmbient) {
      this.nextAmbient = time + 5;
      this.noise(3.2, rain ? .12 : .035, rain ? 3200 : 380); // vento/chuva suaves
      // grilos discretos e espaçados, volume baixo
      if (!rain && Math.floor(time) % 8 < 3) { this.tone(4300, .09, 'sine', .018); this.tone(3950, .11, 'sine', .014); }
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
