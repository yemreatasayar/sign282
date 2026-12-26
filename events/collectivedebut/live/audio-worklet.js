const BANDS = [[36, 140], [240, 2300], [4000, 10000]];
const SPECTRUM_BANDS = [[36, 140], [140, 400], [400, 1300], [1300, 4000], [4000, 10000]];
const KICK_GAP = 0.26;
const MIN_PERIOD = 60 / 175;
const MAX_PERIOD = 60 / 110;

class Biquad {
  constructor(frequency, highpass) {
    const angle = 2 * Math.PI * frequency / sampleRate;
    const cosine = Math.cos(angle);
    const scale = 1 / (1 + Math.sin(angle) / Math.SQRT2);
    this.b0 = (1 + (highpass ? cosine : -cosine)) * scale / 2;
    this.b1 = (highpass ? -2 : 2) * this.b0;
    this.b2 = this.b0;
    this.a1 = -2 * cosine * scale;
    this.a2 = 2 * scale - 1;
    this.z1 = this.z2 = 0;
  }

  sample(value) {
    const output = this.b0 * value + this.z1;
    this.z1 = this.b1 * value - this.a1 * output + this.z2;
    this.z2 = this.b2 * value - this.a2 * output;
    return output;
  }
}

class Onset {
  constructor(floor, ratio, gap) {
    this.floor = floor;
    this.ratio = ratio;
    this.gap = gap;
    this.mean = this.fast = this.peak = 0;
    this.armed = true;
    this.last = -Infinity;
  }

  update(energy, dt, time, sensitivity, eligible = true) {
    const rise = energy - this.fast;
    const threshold = Math.max(this.floor, this.mean * (1 + this.ratio / sensitivity));
    const attack = energy > threshold && energy > this.peak * 0.20
      && rise > Math.max(this.floor * 0.32, this.fast * 0.19) / sensitivity;
    if (energy < threshold * 0.85 || energy < this.peak * 0.29) this.armed = true;
    const fired = eligible && this.armed && attack && time - this.last >= this.gap;
    if (fired) {
      this.last = time;
      this.armed = false;
    }
    this.fast += (energy - this.fast) * (1 - Math.exp(-dt / 0.036));
    this.mean += (energy - this.mean) * (1 - Math.exp(-dt / 0.65));
    this.peak = Math.max(energy, this.peak * Math.exp(-dt / 0.9));
    return fired;
  }
}

class Tempo {
  constructor() {
    this.reset();
  }

  reset() {
    this.last = -Infinity;
    this.period = 0;
    this.intervals = [];
    this.confidence = 0;
    this.offGrid = 0;
  }

  kick(time) {
    const gap = time - this.last;
    if (gap < KICK_GAP) return 0;
    if (gap > 2.2) this.reset();
    let steps = 1;
    if (this.period) {
      const expectedSteps = Math.max(1, Math.round(gap / this.period));
      const onGrid = expectedSteps <= 3 && Math.abs(gap - expectedSteps * this.period) < this.period * 0.18;
      if (onGrid) {
        this.offGrid = 0;
        steps = expectedSteps;
      } else {
        this.offGrid++;
        if (this.offGrid < 2) return 0;
        this.reset();
      }
    }

    const interval = gap / steps;
    if (interval >= MIN_PERIOD && interval <= MAX_PERIOD) {
      this.intervals.push(interval);
      if (this.intervals.length > 8) this.intervals.shift();
    } else if (Number.isFinite(this.last)) {
      this.intervals = [];
    }
    this.last = time;

    if (this.intervals.length >= 3) {
      const sorted = [...this.intervals].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      const consistent = sorted.filter(value => Math.abs(value - median) < median * 0.1);
      if (consistent.length >= 3) {
        this.period = consistent.reduce((sum, value) => sum + value, 0) / consistent.length;
        this.confidence = (consistent.length / sorted.length) * Math.min(1, consistent.length / 6);
      }
    }
    return steps;
  }
}

class Sign282Audio extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.sensitivity = options.processorOptions?.sensitivity ?? 1;
    this.port.onmessage = ({ data }) => { this.sensitivity = data; };
    this.filters = [];
    this.spectrumFilters = [];
    this.spectrumPower = new Float64Array(5);
    this.spectrumFrames = 0;
    this.nextSpectrum = 0;
    this.hop = Math.round(sampleRate * 0.008);
    this.onsets = [new Onset(0.0015, 1.15, 0.14), new Onset(0.003, 0.9, 0.13), new Onset(0.002, 0.9, 0.085)];
    this.tempo = new Tempo();
    this.power = new Float64Array(3);
    this.frames = this.rawPower = this.clipped = this.reportTime = 0;
    this.meterPower = this.meterFrames = 0;
    this.lastSound = -Infinity;
    this.bassPower = 0;
    this.warmup = 0;
  }

  process(inputs) {
    const channels = inputs[0];
    for (let channel = this.filters.length; channel < channels.length; channel++) {
      this.spectrumFilters.push(SPECTRUM_BANDS.map(([low, high]) => [
        new Biquad(low, true), new Biquad(Math.min(high, sampleRate * 0.45), false)
      ]));
      this.filters.push(BANDS.map(([low, high]) => [
        new Biquad(low, true), new Biquad(Math.min(high, sampleRate * 0.45), false)
      ]));
    }
    const length = channels[0]?.length ?? 0;
    for (let i = 0; i < length; i++) {
      let raw = 0;
      for (let channel = 0; channel < channels.length; channel++) {
        const sample = channels[channel][i];
        raw += sample * sample;
        if (Math.abs(sample) >= 0.995) this.clipped++;
        const spectrumFilters = this.spectrumFilters[channel];
        for (let band = 0; band < 5; band++) {
          const value = spectrumFilters[band][1].sample(spectrumFilters[band][0].sample(sample));
          this.spectrumPower[band] += value * value / channels.length;
        }
        const filters = this.filters[channel];
        for (let band = 0; band < BANDS.length; band++) {
          const value = filters[band][1].sample(filters[band][0].sample(sample));
          this.power[band] += value * value / channels.length;
        }
      }
      this.rawPower += raw / channels.length;
      this.frames++;
      this.spectrumFrames++;
      if (this.spectrumFrames >= sampleRate / 35) {
        this.port.postMessage({ type: 'spectrum', bands: Array.from(this.spectrumPower, power => Math.sqrt(power / this.spectrumFrames)) });
        this.spectrumPower.fill(0);
        this.spectrumFrames = 0;
      }
      if (this.frames >= this.hop) this.analyze((currentFrame + i + 1) / sampleRate);
    }
    // Output buffers stay silent. The destination keeps the processor in the active graph.
    return true;
  }

  analyze(time) {
    const dt = this.frames / sampleRate;
    const rms = Math.sqrt(this.rawPower / this.frames);
    const [bassPower, midPower, highPower] = this.power;
    // Smooth squared bass energy across hops so individual waveform cycles do not count as attacks.
    this.bassPower += (bassPower / this.frames - this.bassPower) * (1 - Math.exp(-dt / 0.017));
    const bass = Math.sqrt(this.bassPower);
    const mid = Math.sqrt(midPower / this.frames);
    const high = Math.sqrt(highPower / this.frames);
    this.warmup += dt;
    const audible = rms > 0.0012;
    const kickBandDominant = bass > Math.max(mid * 0.8, high * 1.2);
    const kick = this.onsets[0].update(bass, dt, time, this.sensitivity,
      audible && this.warmup >= 0.12 && kickBandDominant);
    const snare = this.onsets[1].update(mid, dt, time, 1);
    const hat = this.onsets[2].update(high, dt, time, 1);

    if (audible) {
      this.lastSound = time;
      if (kick) {
        const freshPhrase = time - this.tempo.last > 2.2;
        const steps = this.tempo.kick(time);
        if (steps) this.port.postMessage({ type: 'kick', time, steps, freshPhrase });
      } else if (snare || hat) {
        this.port.postMessage({ type: 'accent', time, band: snare ? 'mid' : 'high' });
      }
    }
    if (time - this.tempo.last > 2.2) this.tempo.reset();
    this.meterPower += this.rawPower;
    this.meterFrames += this.frames;
    if (time >= this.reportTime) {
      this.port.postMessage({
        type: 'meter', time, rms: Math.sqrt(this.meterPower / this.meterFrames),
        silent: time - this.lastSound > 0.30,
        bpm: this.tempo.period ? Math.round(60 / this.tempo.period) : null,
        confidence: this.tempo.confidence, clipped: this.clipped >= 3
      });
      this.clipped = this.meterPower = this.meterFrames = 0;
      this.reportTime = time + 0.08;
    }
    this.power.fill(0);
    this.frames = this.rawPower = 0;
  }
}

registerProcessor('sign282-audio', Sign282Audio);
