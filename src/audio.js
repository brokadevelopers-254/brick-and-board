// ---------------------------------------------------------------------------
// Procedural Web Audio for Brick & Board.
//
// No audio files: every cue is synthesized from oscillators, filtered noise
// and short gain envelopes. The AudioContext is only created from a user
// gesture (`unlock`), so autoplay policies are respected.
// ---------------------------------------------------------------------------

const MAX_SPEED = 30;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

function midiToHz(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

export class AudioEngine {
  constructor({ volume = 0.65, muted = false } = {}) {
    this.volume = clamp(volume, 0, 1);
    this.muted = Boolean(muted);
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this.roll = null;
    this.activeSources = new Set();
    this.unlockPromise = null;
  }

  get unlocked() {
    return Boolean(this.ctx);
  }

  // -------------------------------------------------------------------------
  // Context / master chain
  // -------------------------------------------------------------------------
  async unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        try {
          await this.ctx.resume();
        } catch {
          /* browser may refuse until a later gesture */
        }
      }
      return;
    }
    if (this.unlockPromise) return this.unlockPromise;

    this.unlockPromise = (async () => {
      const AudioCtor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioCtor) return;
      try {
        this.ctx = new AudioCtor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume * 0.9;

        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -20;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 5;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.22;

        this.master.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
        this.noiseBuffer = this._createNoiseBuffer(2);
        this._createRoll();
        if (this.ctx.state === 'suspended') {
          try {
            await this.ctx.resume();
          } catch {
            /* no-op: next gesture can retry */
          }
        }
      } catch {
        this.ctx = null;
        this.master = null;
        this.compressor = null;
        this.roll = null;
      }
    })();
    return this.unlockPromise;
  }

  setVolume(value) {
    this.volume = clamp(value, 0, 1);
    if (!this.master || !this.ctx) return;
    const gain = this.muted ? 0 : this.volume * 0.9;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.04);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.master || !this.ctx) return;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.9, this.ctx.currentTime, 0.03);
  }

  _createNoiseBuffer(seconds) {
    const rate = this.ctx.sampleRate;
    const length = Math.max(1, Math.floor(rate * seconds));
    const buffer = this.ctx.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    // Slightly pink-ish noise (one-pole smoothing) reads warmer than white.
    let previous = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      previous = previous * 0.72 + white * 0.28;
      data[i] = previous * 1.8;
    }
    return buffer;
  }

  _createRoll() {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 620;
    band.Q.value = 0.9;

    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 140;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    noise.connect(band);
    band.connect(high);
    high.connect(gain);
    gain.connect(this.master);
    noise.start();

    const rumble = ctx.createOscillator();
    rumble.type = 'triangle';
    rumble.frequency.value = 46;
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 180;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0;
    rumble.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(this.master);
    rumble.start();

    this.roll = { noise, band, high, gain, rumble, rumbleFilter, rumbleGain };
  }

  /**
   * Continuous wheel-roll layer. Call every frame with speed 0..30.
   * Timbre brightens and level rises smoothly with speed; fades out in air.
   */
  updateRoll(speed, { grounded = true } = {}) {
    if (!this.ctx || !this.roll) return;
    const now = this.ctx.currentTime;
    const s = clamp(speed, 0, MAX_SPEED);
    const moving = grounded && s > 0.18;
    const t = s / MAX_SPEED;
    const gainTarget = moving ? 0.012 + t * 0.062 : 0;
    const rumbleTarget = moving ? 0.006 + t * 0.016 : 0;
    const smooth = 0.07;

    this.roll.gain.gain.setTargetAtTime(gainTarget, now, smooth);
    this.roll.band.frequency.setTargetAtTime(480 + s * 58, now, smooth);
    this.roll.band.Q.setTargetAtTime(0.75 + t * 1.1, now, smooth);
    this.roll.high.frequency.setTargetAtTime(120 + s * 10, now, smooth);
    this.roll.rumbleGain.gain.setTargetAtTime(rumbleTarget, now, smooth);
    this.roll.rumble.frequency.setTargetAtTime(42 + s * 2.1, now, smooth);
    this.roll.rumbleFilter.frequency.setTargetAtTime(150 + s * 8, now, smooth);
  }

  // -------------------------------------------------------------------------
  // Synth primitives
  // -------------------------------------------------------------------------
  _track(node) {
    this.activeSources.add(node);
    node.addEventListener?.('ended', () => this.activeSources.delete(node), { once: true });
  }

  _tone({ freq = 440, endFreq = null, type = 'sine', duration = 0.15, gain = 0.1, when = 0, attack = 0.008, filter = null }) {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(attack, duration * 0.35));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    let last = osc;
    if (filter) {
      const node = this.ctx.createBiquadFilter();
      node.type = filter.type || 'lowpass';
      node.frequency.setValueAtTime(filter.freq || 1200, t0);
      if (filter.endFreq) node.frequency.exponentialRampToValueAtTime(filter.endFreq, t0 + duration);
      node.Q.value = filter.q ?? 0.7;
      last.connect(node);
      last = node;
    }
    last.connect(env);
    env.connect(this.master);
    this._track(osc);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  _noise({ duration = 0.12, gain = 0.08, type = 'bandpass', freq = 1200, endFreq = null, q = 1, when = 0 }) {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t0);
    if (endFreq) filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration);
    filter.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.012, duration * 0.3));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    this._track(src);
    src.start(t0);
    src.stop(t0 + duration + 0.03);
  }

  _arp(freqs, { step = 0.075, duration = 0.16, gain = 0.07, type = 'triangle', when = 0 } = {}) {
    freqs.forEach((freq, index) => {
      this._tone({ freq, type, duration, gain, when: when + index * step });
    });
  }

  // -------------------------------------------------------------------------
  // One-shot sound effects
  // -------------------------------------------------------------------------
  play(name, options = {}) {
    if (!this.ctx || !this.master) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const boost = clamp(options.gain ?? 1, 0, 2);

    switch (name) {
      case 'jump':
        this._tone({ freq: 250, endFreq: 570, type: 'triangle', duration: 0.16, gain: 0.1 * boost });
        this._noise({ duration: 0.08, gain: 0.035 * boost, type: 'highpass', freq: 500, endFreq: 1600 });
        break;

      case 'land':
        this._tone({ freq: 125, endFreq: 48, type: 'sine', duration: 0.2, gain: 0.16 * boost });
        this._noise({ duration: 0.1, gain: 0.075 * boost, type: 'lowpass', freq: 900, endFreq: 160 });
        break;

      case 'collision':
        this._tone({ freq: 180, endFreq: 58, type: 'sawtooth', duration: 0.24, gain: 0.08 * boost, filter: { type: 'lowpass', freq: 900, endFreq: 240 } });
        this._noise({ duration: 0.2, gain: 0.11 * boost, type: 'lowpass', freq: 1400, endFreq: 180, q: 0.8 });
        break;

      case 'checkpoint':
        this._arp([midiToHz(76), midiToHz(83)], { step: 0.065, duration: 0.16, gain: 0.07 * boost });
        this._noise({ duration: 0.1, gain: 0.025 * boost, type: 'highpass', freq: 2400 });
        break;

      case 'upgrade':
        this._arp([midiToHz(64), midiToHz(68), midiToHz(71), midiToHz(76)], { step: 0.07, duration: 0.22, gain: 0.065 * boost, type: 'triangle' });
        this._tone({ freq: midiToHz(83), type: 'sine', duration: 0.35, gain: 0.035 * boost, when: 0.24 });
        break;

      case 'purchaseFail':
        this._tone({ freq: 190, endFreq: 115, type: 'square', duration: 0.24, gain: 0.06 * boost, filter: { type: 'lowpass', freq: 700 } });
        this._tone({ freq: 95, endFreq: 72, type: 'sawtooth', duration: 0.3, gain: 0.05 * boost, when: 0.06 });
        break;

      case 'petReveal':
        this._arp([midiToHz(79), midiToHz(84), midiToHz(88), midiToHz(91)], { step: 0.06, duration: 0.28, gain: 0.06 * boost, type: 'sine' });
        this._noise({ duration: 0.4, gain: 0.018 * boost, type: 'highpass', freq: 3000, endFreq: 6500 });
        break;

      case 'rewardClaim':
        this._arp([midiToHz(76), midiToHz(81), midiToHz(84), midiToHz(88)], { step: 0.055, duration: 0.2, gain: 0.065 * boost, type: 'triangle' });
        this._tone({ freq: midiToHz(91), type: 'sine', duration: 0.45, gain: 0.03 * boost, when: 0.2 });
        this._noise({ duration: 0.25, gain: 0.02 * boost, type: 'highpass', freq: 4200 });
        break;

      case 'uiOpen':
        this._tone({ freq: 380, endFreq: 720, type: 'triangle', duration: 0.075, gain: 0.055 * boost });
        break;

      case 'uiClose':
        this._tone({ freq: 560, endFreq: 290, type: 'triangle', duration: 0.08, gain: 0.05 * boost });
        break;

      case 'levelUp':
        this._arp([midiToHz(72), midiToHz(76), midiToHz(79), midiToHz(84), midiToHz(88)], { step: 0.085, duration: 0.32, gain: 0.07 * boost, type: 'triangle' });
        this._tone({ freq: midiToHz(91), type: 'sine', duration: 0.6, gain: 0.035 * boost, when: 0.34 });
        break;

      case 'courseComplete':
        this._arp([midiToHz(67), midiToHz(72), midiToHz(76), midiToHz(79), midiToHz(84)], { step: 0.1, duration: 0.38, gain: 0.07 * boost, type: 'triangle' });
        this._arp([midiToHz(60), midiToHz(64), midiToHz(67)], { step: 0, duration: 0.6, gain: 0.03 * boost, type: 'sine', when: 0.36 });
        this._noise({ duration: 0.5, gain: 0.02 * boost, type: 'highpass', freq: 3500, when: 0.15 });
        break;

      case 'drawStart':
        for (let i = 0; i < 6; i += 1) {
          this._noise({ duration: 0.045, gain: 0.025 * boost, type: 'bandpass', freq: 900 + i * 320, q: 2, when: i * 0.07 });
        }
        this._tone({ freq: 180, endFreq: 520, type: 'square', duration: 0.45, gain: 0.03 * boost });
        break;

      default:
        break;
    }
  }

  stopAll() {
    if (this.ctx) {
      this.updateRoll(0, { grounded: false });
    }
    for (const node of [...this.activeSources]) {
      try {
        node.stop();
      } catch {
        /* already stopped */
      }
    }
    this.activeSources.clear();
  }

  dispose() {
    this.stopAll();
    if (this.ctx) {
      try {
        this.ctx.close();
      } catch {
        /* no-op */
      }
    }
    this.ctx = null;
    this.master = null;
    this.roll = null;
  }
}
