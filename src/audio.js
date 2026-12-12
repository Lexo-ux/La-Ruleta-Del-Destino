import { SFX_URLS } from './utils/sfx-manifest.js';

/**
 * Theme-aware roulette sound effects.
 *
 * Plays the recorded samples bundled in `src/assets/sfx/` (generated with
 * ElevenLabs, served from our own origin so they respect Discord's CSP).
 * Any sample that is missing falls back to the Web Audio synth below.
 */
const SAMPLE_VOLUME = {
  'ui-click': 0.45,
  tick: 0.55,
  launch: 0.8,
  'launch-dramatic': 0.9,
  impact: 0.85,
  heartbeat: 0.8,
  victory: 0.8,
  champion: 0.85,
  'charge-loop': 0.6,
};

/** Removes leading/trailing near-silence so short cues fire instantly. */
function trimSilence(ctx, buffer, threshold = 0.012) {
  const channels = buffer.numberOfChannels;
  const len = buffer.length;
  let start = len;
  let end = 0;
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < len; i++) {
      if (Math.abs(data[i]) > threshold) {
        if (i < start) start = i;
        break;
      }
    }
    for (let i = len - 1; i >= 0; i--) {
      if (Math.abs(data[i]) > threshold) {
        if (i > end) end = i;
        break;
      }
    }
  }
  if (start >= end) return buffer;
  const pad = Math.floor(buffer.sampleRate * 0.004);
  start = Math.max(0, start - pad);
  end = Math.min(len, end + pad * 4);
  if (start === 0 && end === len) return buffer;
  const out = ctx.createBuffer(channels, end - start, buffer.sampleRate);
  for (let c = 0; c < channels; c++) {
    out.copyToChannel(buffer.getChannelData(c).subarray(start, end), c);
  }
  return out;
}

export class SoundEngine {
  constructor(initialMuted = false) {
    this.muted = Boolean(initialMuted);
    this.profile = 'imperial';
    this.ctx = null;
    this.noiseBuffer = null;
    this.lastTickTime = 0;
    this.chargeNodes = null;
    this.sampleCharge = null;
    this.buffers = new Map();
    this.loadingSamples = null;
  }

  /** Fetches and decodes every bundled sample once (after a user gesture). */
  loadSamples() {
    if (this.loadingSamples || !this.ctx) return this.loadingSamples;
    const ctx = this.ctx;
    this.loadingSamples = Promise.all(
      Object.entries(SFX_URLS).map(async ([name, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const raw = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(raw);
          this.buffers.set(name, name === 'charge-loop' ? decoded : trimSilence(ctx, decoded));
        } catch {
          // Keep the synth fallback for this sound
        }
      })
    );
    return this.loadingSamples;
  }

  getBuffer(key) {
    return this.buffers.get(`${key}-${this.profile}`) || this.buffers.get(key) || null;
  }

  /**
   * Plays a decoded sample. Returns false when it is not available so the
   * caller can fall back to the synth.
   */
  playSample(key, { volume = 1, rate = 1, detune = 0 } = {}) {
    if (this.muted) return true;
    const ctx = this.ensureContext();
    if (!ctx) return true;
    const buffer = this.getBuffer(key);
    if (!buffer) return false;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rate;
      if (detune) src.detune.value = detune;
      const gain = ctx.createGain();
      gain.gain.value = (SAMPLE_VOLUME[key] ?? 0.7) * volume;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      return true;
    } catch {
      return false;
    }
  }

  playUiClick() {
    if (!this.playSample('ui-click', { rate: 0.96 + Math.random() * 0.08 })) this.synthPlayUiClick();
  }

  playSpinLaunch(dramatic = false) {
    const key = dramatic && this.getBuffer('launch-dramatic') ? 'launch-dramatic' : 'launch';
    if (!this.playSample(key)) this.synthPlaySpinLaunch(dramatic);
  }

  playTick(speedRatio = 0.5) {
    if (this.muted) return;
    const buffer = this.getBuffer('tick');
    if (!buffer) {
      this.synthPlayTick(speedRatio);
      return;
    }
    const nowMs = performance.now();
    if (nowMs - this.lastTickTime < 28) return;
    this.lastTickTime = nowMs;
    const speed = Math.max(0, Math.min(1, speedRatio));
    this.playSample('tick', {
      volume: 0.55 + speed * 0.45,
      rate: 0.94 + speed * 0.16 + (Math.random() - 0.5) * 0.04,
    });
  }

  playHeartbeat(intensity = 0.5) {
    if (!this.playSample('heartbeat', { volume: 0.6 + intensity * 0.5 })) {
      this.synthPlayHeartbeat(intensity);
    }
  }

  playVictory(isChampion = false) {
    const key = isChampion && this.getBuffer('champion') ? 'champion' : 'victory';
    if (!this.playSample(key)) this.synthPlayVictory(isChampion);
  }

  playAnimeImpact(intensity = 0.9) {
    const safe = Math.max(0.4, Math.min(1.3, Number(intensity) || 0.9));
    if (!this.playSample('impact', { volume: 0.55 + safe * 0.4, rate: 1.06 - safe * 0.08 })) {
      this.synthPlayAnimeImpact(intensity);
    }
  }

  startChargeSound() {
    if (this.muted || this.chargeNodes || this.sampleCharge) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const buffer = this.getBuffer('charge-loop');
    if (!buffer) {
      this.synthStartChargeSound();
      return;
    }
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(SAMPLE_VOLUME['charge-loop'] * 0.6, now + 0.08);
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      this.sampleCharge = { src, gain };
    } catch {
      this.sampleCharge = null;
      this.synthStartChargeSound();
    }
  }

  updateChargeSound(level = 0) {
    if (!this.sampleCharge) {
      this.synthUpdateChargeSound(level);
      return;
    }
    if (!this.ctx || this.muted) return;
    const c = Math.max(0, Math.min(1, Number(level) || 0));
    const now = this.ctx.currentTime;
    // Pitch and volume rise as the charge builds up ("ゴゴゴ" → "ドドドド!!").
    this.sampleCharge.src.playbackRate.setTargetAtTime(0.85 + c * c * 0.75, now, 0.05);
    this.sampleCharge.gain.gain.setTargetAtTime(SAMPLE_VOLUME['charge-loop'] * (0.55 + c * 0.6), now, 0.05);
  }

  stopChargeSound() {
    if (this.sampleCharge) {
      const { src, gain } = this.sampleCharge;
      this.sampleCharge = null;
      try {
        const now = this.ctx ? this.ctx.currentTime : 0;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0.0001, now, 0.03);
        src.stop(now + 0.15);
      } catch {
        // Ignore cleanup errors
      }
    }
    this.synthStopChargeSound();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this.stopChargeSound();
    }
  }

  isMuted() {
    return this.muted;
  }

  setSoundProfile(profile) {
    this.profile = profile || 'imperial';
  }

  ensureContext() {
    if (this.muted) return null;

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.noiseBuffer && this.ctx) {
      try {
        const sampleRate = this.ctx.sampleRate;
        const length = Math.floor(sampleRate * 0.05);
        const buffer = this.ctx.createBuffer(1, length, sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.25));
        }
        this.noiseBuffer = buffer;
      } catch {
        // Ignore buffer allocation failure
      }
    }

    return this.ctx;
  }

  unlock() {
    if (!this.muted && this.ensureContext()) {
      this.loadSamples();
    }
  }

  synthPlayUiClick() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = this.profile === 'cyber' ? 'square' : 'sine';
      const baseFreq =
        this.profile === 'cyber'
          ? 780
          : this.profile === 'candy'
            ? 840
            : this.profile === 'abyss'
              ? 440
              : this.profile === 'sakura'
                ? 660
                : 520;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(
        this.profile === 'candy' ? baseFreq * 1.28 : baseFreq * 0.54,
        now + 0.024
      );
      gain.gain.setValueAtTime(this.profile === 'cyber' ? 0.025 : 0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.03);
    } catch {
      // Ignore audio errors
    }
  }

  synthPlaySpinLaunch(dramatic = false) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      if (this.profile === 'cyber') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(180, now);
        osc.frequency.exponentialRampToValueAtTime(dramatic ? 920 : 640, now + 0.24);
      } else if (this.profile === 'sakura') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(392, now);
        osc.frequency.exponentialRampToValueAtTime(261.6, now + 0.34);
      } else if (this.profile === 'cosmic') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(440, now + 0.36);
      } else if (this.profile === 'abyss') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(160, now + 0.36);
      } else if (this.profile === 'inferno') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(98, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.32);
      } else if (this.profile === 'candy') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(330, now);
        osc.frequency.exponentialRampToValueAtTime(660, now + 0.22);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(dramatic ? 110 : 145, now);
        osc.frequency.exponentialRampToValueAtTime(52, now + 0.28);
      }

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(this.profile === 'cyber' ? 0.1 : 0.16, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    } catch {
      // Ignore audio errors
    }
  }

  synthPlayTick(speedRatio = 0.5) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const nowMs = performance.now();
    if (nowMs - this.lastTickTime < 18) return;
    this.lastTickTime = nowMs;

    try {
      const now = ctx.currentTime;
      const clampedSpeed = Math.max(0, Math.min(1, speedRatio));

      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();

      if (this.profile === 'cyber') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(980 + clampedSpeed * 520, now);
        osc.frequency.exponentialRampToValueAtTime(380, now + 0.02);
        oscGain.gain.setValueAtTime(0.065 + clampedSpeed * 0.03, now);
        oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.024);
      } else if (this.profile === 'sakura') {
        // Hollow bamboo woodblock
        osc.type = 'sine';
        osc.frequency.setValueAtTime(760 + clampedSpeed * 220, now);
        osc.frequency.exponentialRampToValueAtTime(520 + clampedSpeed * 100, now + 0.035);
        oscGain.gain.setValueAtTime(0.14 + clampedSpeed * 0.06, now);
        oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.042);
      } else if (this.profile === 'cosmic') {
        // Crystalline harmonic tick
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1180 + clampedSpeed * 440, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.04);
        oscGain.gain.setValueAtTime(0.1 + clampedSpeed * 0.05, now);
        oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);
      } else if (this.profile === 'abyss') {
        // Underwater sonar bubble blip
        osc.type = 'sine';
        osc.frequency.setValueAtTime(460 + clampedSpeed * 280, now);
        osc.frequency.exponentialRampToValueAtTime(780 + clampedSpeed * 260, now + 0.032);
        oscGain.gain.setValueAtTime(0.11 + clampedSpeed * 0.05, now);
        oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.042);
      } else if (this.profile === 'inferno') {
        // Metallic forge hammer clink
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1280 + clampedSpeed * 420, now);
        osc.frequency.exponentialRampToValueAtTime(420, now + 0.036);
        oscGain.gain.setValueAtTime(0.13 + clampedSpeed * 0.06, now);
        oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.042);
      } else if (this.profile === 'candy') {
        // Bouncy bright marimba carnival pop
        osc.type = 'sine';
        osc.frequency.setValueAtTime(620 + clampedSpeed * 380, now);
        osc.frequency.exponentialRampToValueAtTime(920 + clampedSpeed * 300, now + 0.025);
        oscGain.gain.setValueAtTime(0.13 + clampedSpeed * 0.05, now);
        oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.036);
      } else {
        // Imperial oak / Casino ivory clack
        osc.type = 'triangle';
        const base = this.profile === 'casino' ? 760 : 600;
        osc.frequency.setValueAtTime(base + clampedSpeed * 340, now);
        osc.frequency.exponentialRampToValueAtTime(190 + clampedSpeed * 80, now + 0.028);
        oscGain.gain.setValueAtTime(0.14 + clampedSpeed * 0.08, now);
        oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.034);
      }

      osc.connect(oscGain);
      oscGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.048);

      if (this.noiseBuffer && (this.profile === 'imperial' || this.profile === 'casino')) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1750 + clampedSpeed * 750, now);
        filter.Q.setValueAtTime(2.6, now);
        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(0.09, now);
        noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.024);
        noise.connect(filter);
        filter.connect(noiseGain);
        noiseGain.connect(ctx.destination);
        noise.start(now);
      }
    } catch {
      // Ignore Web Audio errors
    }
  }

  synthPlayHeartbeat(intensity = 0.5) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const vol = 0.08 + intensity * 0.12;
      [0, 0.11].forEach((offset, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(i === 0 ? 78 : 62, now + offset);
        osc.frequency.exponentialRampToValueAtTime(34, now + offset + 0.11);

        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.linearRampToValueAtTime(i === 0 ? vol : vol * 0.72, now + offset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + offset + 0.13);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.14);
      });
    } catch {
      // Ignore Web Audio errors
    }
  }

  synthPlayVictory(isChampion = false) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const scaleMap = {
        imperial: isChampion
          ? [293.66, 440.0, 587.33, 739.99, 880.0, 1174.66]
          : [587.33, 739.99, 880.0, 1174.66],
        cyber: isChampion
          ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98]
          : [523.25, 659.25, 987.77, 1318.51],
        sakura: isChampion
          ? [440.0, 493.88, 523.25, 659.25, 783.99, 1046.5]
          : [523.25, 587.33, 659.25, 987.77],
        cosmic: isChampion
          ? [392.0, 587.33, 739.99, 987.77, 1174.66, 1479.98]
          : [587.33, 880.0, 1108.73, 1318.51],
        casino: isChampion
          ? [349.23, 440.0, 523.25, 659.25, 783.99, 1046.5]
          : [523.25, 659.25, 783.99, 987.77],
        abyss: isChampion
          ? [293.66, 369.99, 440.0, 554.37, 659.25, 880.0]
          : [440.0, 554.37, 659.25, 880.0],
        inferno: isChampion
          ? [220.0, 329.63, 440.0, 554.37, 659.25, 880.0]
          : [329.63, 440.0, 659.25, 880.0],
        candy: isChampion
          ? [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]
          : [523.25, 659.25, 783.99, 1046.5],
      };

      const notes = scaleMap[this.profile] || scaleMap.imperial;
      const primaryWave =
        this.profile === 'cyber'
          ? 'square'
          : this.profile === 'sakura' ||
              this.profile === 'cosmic' ||
              this.profile === 'abyss' ||
              this.profile === 'candy'
            ? 'sine'
            : 'triangle';

      notes.forEach((freq, idx) => {
        const start = now + idx * (this.profile === 'cyber' ? 0.065 : 0.088);
        const duration = idx === notes.length - 1 ? (isChampion ? 0.92 : 0.58) : 0.28;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = primaryWave;
        osc.frequency.setValueAtTime(freq, start);

        const peak = this.profile === 'cyber' ? 0.085 : 0.14;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(peak, start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + duration + 0.03);
      });
    } catch {
      // Ignore Web Audio errors
    }
  }

  synthStartChargeSound() {
    if (this.muted || this.chargeNodes) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const oscMain = ctx.createOscillator();
      const oscSub = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      oscMain.type = this.profile === 'cyber' ? 'sawtooth' : 'triangle';
      oscSub.type = 'sine';
      oscMain.frequency.setValueAtTime(115, now);
      oscSub.frequency.setValueAtTime(57.5, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340, now);
      filter.Q.setValueAtTime(4.2, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.075, now + 0.08);

      oscMain.connect(filter);
      oscSub.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      oscMain.start(now);
      oscSub.start(now);

      this.chargeNodes = { oscMain, oscSub, filter, gain };
    } catch {
      this.chargeNodes = null;
    }
  }

  synthUpdateChargeSound(level = 0) {
    if (!this.chargeNodes || !this.ctx || this.muted) return;
    const c = Math.max(0, Math.min(1, Number(level) || 0));
    try {
      const now = this.ctx.currentTime;
      const freq = 115 + c * c * 460;
      this.chargeNodes.oscMain.frequency.setTargetAtTime(freq, now, 0.04);
      this.chargeNodes.oscSub.frequency.setTargetAtTime(freq * 0.5, now, 0.04);
      this.chargeNodes.filter.frequency.setTargetAtTime(340 + c * 2200, now, 0.05);
      this.chargeNodes.gain.gain.setTargetAtTime(0.055 + c * 0.085, now, 0.04);
    } catch {
      // Ignore audio update errors
    }
  }

  synthStopChargeSound() {
    if (!this.chargeNodes) return;
    const nodes = this.chargeNodes;
    this.chargeNodes = null;
    try {
      const now = this.ctx ? this.ctx.currentTime : 0;
      nodes.gain.gain.cancelScheduledValues(now);
      nodes.gain.gain.setTargetAtTime(0.0001, now, 0.02);
      nodes.oscMain.stop(now + 0.07);
      nodes.oscSub.stop(now + 0.07);
    } catch {
      // Ignore cleanup errors
    }
  }

  synthPlayAnimeImpact(intensity = 0.9) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const safeInt = Math.max(0.4, Math.min(1.3, Number(intensity) || 0.9));

      // Punchy anime sub-bass impact drop ("DON!!")
      const bass = ctx.createOscillator();
      const bassGain = ctx.createGain();
      bass.type = 'sine';
      bass.frequency.setValueAtTime(155 * safeInt, now);
      bass.frequency.exponentialRampToValueAtTime(36, now + 0.28);
      bassGain.gain.setValueAtTime(0.001, now);
      bassGain.gain.linearRampToValueAtTime(0.2 * safeInt, now + 0.012);
      bassGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.34);
      bass.connect(bassGain);
      bassGain.connect(ctx.destination);
      bass.start(now);
      bass.stop(now + 0.36);

      // Crisp metallic/energy impact shimmer
      const shimmer = ctx.createOscillator();
      const shimmerGain = ctx.createGain();
      shimmer.type = this.profile === 'cyber' ? 'sawtooth' : 'triangle';
      shimmer.frequency.setValueAtTime(520 * safeInt, now);
      shimmer.frequency.exponentialRampToValueAtTime(220, now + 0.16);
      shimmerGain.gain.setValueAtTime(0.08 * safeInt, now);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
      shimmer.connect(shimmerGain);
      shimmerGain.connect(ctx.destination);
      shimmer.start(now);
      shimmer.stop(now + 0.2);

      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1400, now);
        filter.Q.setValueAtTime(1.2, now);
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.14 * safeInt, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
        noise.connect(filter);
        filter.connect(nGain);
        nGain.connect(ctx.destination);
        noise.start(now);
      }
    } catch {
      // Ignore audio errors
    }
  }
}
