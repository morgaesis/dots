type Track = "organ" | "prism";
type RegistrationName = "glass" | "principal" | "flute" | "tutti" | "pluck";
type ChordName = "Am" | "F" | "C" | "G" | "Dm" | "Em";

type Chord = {
  sub: number;
  pad: number[];
  arp: number[];
  next: ChordName[];
};

const REGISTRATIONS: Record<RegistrationName, Array<[number, number]>> = {
  glass: [[1, 1], [2.01, 0.20], [3.98, 0.08]],
  principal: [[1, 1], [2, 0.45], [3, 0.22], [4, 0.3], [6, 0.1], [8, 0.13]],
  flute: [[1, 1], [2, 0.3], [4, 0.1]],
  tutti: [[1, 1], [2, 0.55], [3, 0.35], [4, 0.4], [6, 0.2], [8, 0.22]],
  pluck: [[1, 1], [2, 0.5], [3, 0.28], [4, 0.2], [6, 0.09]],
};

const CHORDS: Record<ChordName, Chord> = {
  Am: { sub: 33, pad: [57, 60, 64], arp: [69, 72, 76, 81], next: ["F", "C", "Dm", "Em", "Am"] },
  F: { sub: 29, pad: [57, 60, 65], arp: [69, 72, 77, 81], next: ["C", "Am", "G", "Dm"] },
  C: { sub: 36, pad: [55, 60, 64], arp: [67, 72, 76, 79], next: ["G", "Am", "F", "Em"] },
  G: { sub: 31, pad: [55, 59, 62], arp: [67, 71, 74, 79], next: ["Am", "C", "Em", "F"] },
  Dm: { sub: 38, pad: [57, 62, 65], arp: [69, 74, 77, 81], next: ["Am", "G", "C", "F"] },
  Em: { sub: 40, pad: [59, 64, 67], arp: [71, 76, 79, 83], next: ["Am", "F", "C", "Dm"] },
};

const BAR_OPTIONS = [2, 3, 4];
const PATTERNS = [
  [0, 1, 2, 3, 2, 1, 2, 0],
  [0, 2, 1, 3, 1, 2, 0, 1],
  [3, 2, 1, 0, 1, 2, 3, 2],
  [0, 1, 2, 1, 3, 2, 1, 0],
];

const midiToFrequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const pick = <Value,>(values: Value[]) => values[Math.floor(Math.random() * values.length)];
const clamp = (value: number) => Math.min(1, Math.max(0, value));

type VoiceOptions = {
  midi: number;
  at: number;
  hold: number;
  registration: RegistrationName;
  peak: number;
  attack: number;
  release: number;
  detune?: number;
  pan?: number;
};

export class AmbientOrgan {
  private static readonly autoplayResumeTimeoutMilliseconds = 400;
  private context: AudioContext | null = null;
  private bus: GainNode | null = null;
  private tone: BiquadFilterNode | null = null;
  private wet: GainNode | null = null;
  private timer: number | null = null;
  private oscillators = new Set<OscillatorNode>();
  private running = false;
  private intensity = 0.35;
  private volume = 0.38;
  private phaseIndex = 0;
  private nextBarTime = 0;
  private chord: ChordName = "Am";
  private barsLeft = 2;
  private accentBars = 0;
  private forceChordChange = false;
  private readonly barSeconds = 4;
  private track: Track = "organ";
  private prismBar = 0;

  setTrack(track: Track) {
    if (track === this.track) return;
    this.track = track;
    this.prismBar = 0;
    if (!this.running || !this.context || !this.bus) return;
    const now = this.context.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(0, now, 0.025);
    for (const oscillator of this.oscillators) oscillator.stop(now + 0.15);
    this.bus.gain.setTargetAtTime(this.volume, now + 0.16, 0.18);
    this.nextBarTime = now + 0.2;
    this.tick();
  }

  get isRunning() {
    return this.running && this.context?.state === "running";
  }

  async start({ autoplay = false }: { autoplay?: boolean } = {}): Promise<boolean> {
    if (!this.context) {
      const AudioContextConstructor = window.AudioContext ??
        (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextConstructor) throw new Error("Web Audio is unavailable");
      this.context = new AudioContextConstructor();
      this.buildGraph();
    }

    const resumed = await this.resumeContext(autoplay);
    if (!resumed) return false;
    if (this.running) return true;

    this.running = true;
    this.chord = "Am";
    this.barsLeft = pick(BAR_OPTIONS);
    this.nextBarTime = this.context.currentTime + 0.18;
    this.bus?.gain.cancelScheduledValues(this.context.currentTime);
    this.bus?.gain.setValueAtTime(0.0001, this.context.currentTime);
    this.bus?.gain.setTargetAtTime(this.volume, this.context.currentTime, 0.8);
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 250);
    return true;
  }

  stop() {
    if (!this.running || !this.context || !this.bus) return;
    this.running = false;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.bus.gain.cancelScheduledValues(this.context.currentTime);
    this.bus.gain.setValueAtTime(0.0001, this.context.currentTime);
    for (const oscillator of this.oscillators) {
      try {
        oscillator.stop();
      } catch {
        // The oscillator has already stopped.
      }
    }
    this.oscillators.clear();
  }

  setVolume(volume: number) {
    this.volume = clamp(volume);
    if (this.running && this.context && this.bus) {
      this.bus.gain.setTargetAtTime(this.volume, this.context.currentTime, 0.08);
    }
  }

  setIntensity(intensity: number) {
    this.intensity = clamp(intensity);
  }

  accent() {
    this.forceChordChange = true;
    this.accentBars = 2;
  }

  async dispose() {
    this.stop();
    const context = this.context;
    this.context = null;
    this.bus = null;
    this.tone = null;
    this.wet = null;
    if (context && context.state !== "closed") await context.close();
  }

  private async resumeContext(autoplay: boolean): Promise<boolean> {
    const context = this.context;
    if (!context) return false;
    if (context.state === "running") return true;

    const resumed = context.resume().then(
      () => context.state === "running",
      () => false,
    );
    if (!autoplay) return resumed;

    let timeout: number | null = null;
    const blocked = new Promise<false>((resolve) => {
      timeout = window.setTimeout(() => resolve(false), AmbientOrgan.autoplayResumeTimeoutMilliseconds);
    });
    const result = await Promise.race([resumed, blocked]);
    if (timeout !== null) window.clearTimeout(timeout);
    return result;
  }

  private buildGraph() {
    const context = this.context;
    if (!context) return;

    this.bus = context.createGain();
    this.bus.gain.value = 0.0001;
    this.tone = context.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.frequency.value = 1200;
    this.tone.Q.value = 0.4;

    const dry = context.createGain();
    dry.gain.value = 0.62;
    const convolver = context.createConvolver();
    convolver.buffer = this.createImpulse(3.2, 2.8);
    this.wet = context.createGain();
    this.wet.gain.value = 0.72;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 1;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.25;

    this.bus.connect(this.tone);
    this.tone.connect(dry).connect(limiter);
    this.tone.connect(convolver).connect(this.wet).connect(limiter);
    limiter.connect(context.destination);
  }

  private createImpulse(seconds: number, decay: number) {
    const context = this.context;
    if (!context) throw new Error("Audio context is unavailable");
    const sampleCount = Math.floor(context.sampleRate * seconds);
    const buffer = context.createBuffer(2, sampleCount, context.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const samples = buffer.getChannelData(channel);
      let lowpass = 0;
      for (let index = 0; index < sampleCount; index += 1) {
        const progress = index / sampleCount;
        lowpass += 0.22 * (Math.random() * 2 - 1 - lowpass);
        samples[index] = lowpass * (1 - progress) ** decay * Math.exp(-progress * 3.2);
      }
    }
    return buffer;
  }

  private voice(options: VoiceOptions) {
    const context = this.context;
    const bus = this.bus;
    if (!context || !bus) return;
    const partials = REGISTRATIONS[options.registration];
    const normalization = partials.reduce((sum, partial) => sum + partial[1], 0) * 2;
    const start = Math.max(context.currentTime + 0.01, options.at);
    const detune = options.detune ?? 1.5;

    const envelope = context.createGain();
    const panner = context.createStereoPanner();
    panner.pan.value = options.pan ?? 0;
    envelope.connect(panner).connect(bus);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.linearRampToValueAtTime(options.peak, start + options.attack);
    envelope.gain.setTargetAtTime(options.peak * 0.8, start + options.attack, 0.35);
    envelope.gain.setTargetAtTime(
      0.0001,
      start + options.attack + options.hold,
      options.release / 4,
    );

    const stop = start + options.attack + options.hold + options.release + 0.1;
    const frequency = midiToFrequency(options.midi);
    let oscillatorsLeft = partials.length * 2;
    for (const [harmonic, amplitude] of partials) {
      for (const direction of [-1, 1]) {
        const oscillator = context.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.value = frequency * harmonic;
        this.phaseIndex += 1;
        const phaseSpread = ((this.phaseIndex * 0.61803398875) % 1) * 0.6 - 0.3;
        oscillator.detune.value = direction * detune + phaseSpread;
        const partialGain = context.createGain();
        partialGain.gain.value = amplitude / normalization;
        oscillator.connect(partialGain).connect(envelope);
        this.oscillators.add(oscillator);
        oscillator.start(start);
        oscillator.stop(stop);
        oscillator.onended = () => {
          this.oscillators.delete(oscillator);
          partialGain.disconnect();
          oscillatorsLeft -= 1;
          if (oscillatorsLeft === 0) {
            envelope.disconnect();
            panner.disconnect();
          }
        };
      }
    }
  }

  private scheduleBar(chordName: ChordName, at: number) {
    const chord = CHORDS[chordName];
    const intensity = clamp(this.intensity + (this.accentBars > 0 ? 0.2 : 0));
    const bar = this.barSeconds;

    this.voice({
      midi: chord.sub,
      at: at - 0.3,
      hold: bar,
      registration: "flute",
      peak: 0.3 + 0.1 * intensity,
      attack: 0.9,
      release: 1.2,
      detune: 0.8,
    });

    const registration: RegistrationName = intensity > 0.6 ? "tutti" : "principal";
    const makeup = registration === "tutti" ? 1.9 : 1;
    chord.pad.forEach((midi, index) => {
      if (index === 2 && intensity < 0.25) return;
      this.voice({
        midi,
        at: at - 0.35,
        hold: bar,
        registration,
        peak: (0.1 - 0.012 * index) * makeup * (0.5 + 0.7 * intensity),
        attack: 1.1 - 0.5 * intensity,
        release: 1.4,
        pan: (index - 1) * 0.25,
      });
    });

    if (intensity > 0.15) {
      const pattern = pick(PATTERNS);
      const step = bar / 8;
      for (let index = 0; index < 8; index += 1) {
        if (intensity < 0.4 && index % 2 === 1) continue;
        if (Math.random() > 0.85 + 0.15 * intensity) continue;
        this.voice({
          midi: chord.arp[pattern[index]],
          at: at + index * step,
          hold: 0.05,
          registration: "pluck",
          peak: 0.075 * (0.5 + intensity) * (index % 4 === 0 ? 1.25 : 1),
          attack: 0.012,
          release: 0.55,
          detune: 2,
          pan: index % 2 === 1 ? 0.18 : -0.18,
        });
      }
    }

    if (intensity > 0.5) {
      chord.arp.slice(1, 3).forEach((midi, index) => {
        this.voice({
          midi: midi + 12,
          at: at - 0.4,
          hold: bar,
          registration: "flute",
          peak: 0.052 * (intensity - 0.5),
          attack: 1.5,
          release: 1.6,
          detune: 3,
          pan: index === 0 ? -0.28 : 0.28,
        });
      });
    }
    if (this.accentBars > 0) this.accentBars -= 1;
  }

  private schedulePrism(at: number) {
    // A repeating bass line under two offset, mirrored bell phrases.
    const chords = [
      [38, 57, 64, 69, 72, 76],
      [34, 53, 60, 65, 69, 74],
      [41, 57, 60, 67, 72, 76],
      [36, 55, 62, 67, 69, 74],
    ];
    const notes = chords[this.prismBar % chords.length];
    const reverse = this.prismBar % 8 >= 4;
    this.prismBar++;
    this.voice({
      at, midi: notes[0], registration: "flute", peak: 0.31,
      attack: 0.42, hold: 2.9, release: 1.5, detune: 0.7,
    });
    for (const i of [1, 2]) {
      this.voice({
        at: at + (i - 1) * 0.25, midi: notes[i], registration: "flute",
        peak: 0.12, attack: 0.65, hold: 2.5, release: 1.6, pan: i === 1 ? -0.4 : 0.4,
      });
    }
    const phrase = [2, 3, 5, 4, 3, 2, 4, 3];
    if (reverse) phrase.reverse();
    phrase.forEach((note, beat) => {
      const pan = beat % 2 ? 0.55 : -0.55;
      this.voice({
        at: at + beat * 0.5, midi: notes[note], registration: "glass",
        peak: (beat % 4 ? 0.12 : 0.18) * (0.7 + this.intensity),
        attack: 0.018, hold: 0.04, release: 1.9, pan, detune: 3,
      });
      if (beat % 3 === 0) this.voice({
        at: at + beat * 0.5 + 0.375, midi: notes[note] + 12, registration: "glass",
        peak: 0.045, attack: 0.04, hold: 0.02, release: 1.1, pan: -pan,
      });
    });
  }

  private tick() {
    const context = this.context;
    if (!context || !this.running || !this.tone || !this.wet) return;
    while (this.nextBarTime < context.currentTime + 1.5) {
      if (this.track === "prism") {
        this.schedulePrism(this.nextBarTime);
        this.nextBarTime += this.barSeconds;
        continue;
      }
      if (this.forceChordChange) {
        this.chord = pick(CHORDS[this.chord].next);
        this.barsLeft = pick(BAR_OPTIONS);
        this.forceChordChange = false;
      }
      this.scheduleBar(this.chord, this.nextBarTime);
      this.nextBarTime += this.barSeconds;
      this.barsLeft -= 1;
      if (this.barsLeft <= 0) {
        this.chord = pick(CHORDS[this.chord].next);
        this.barsLeft = pick(BAR_OPTIONS);
      }
    }

    const drift = Math.sin(context.currentTime * 0.037) * Math.sin(context.currentTime * 0.013);
    const shapedIntensity = clamp(this.intensity + drift * 0.08);
    const cutoff = 600 + 7000 * shapedIntensity ** 1.6;
    this.tone.frequency.setTargetAtTime(cutoff, context.currentTime, 1.2);
    this.wet.gain.setTargetAtTime(0.85 - 0.25 * shapedIntensity, context.currentTime, 2);
  }
}
