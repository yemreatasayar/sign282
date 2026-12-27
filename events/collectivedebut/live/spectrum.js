'use strict';

class LightSpectrum {
  constructor() {
    this.energy = new Float32Array(5);
    this.peaks = new Float32Array(5);
    this.input = new Float32Array(5);
    this.travel = new Float32Array(10);
  }

  reset() {
    this.energy.fill(0);
    this.peaks.fill(0);
    this.input.fill(0);
    this.travel.fill(0);
  }

  update(bands) {
    for (let i = 0; i < 5; i++) this.input[i] = Math.max(0, bands[i] || 0);
  }

  step({ dt, sensitivity, active }) {
    const mix = (sensitivity - 0.5) / 1.5;
    for (let i = 0; i < 5; i++) {
      const input = active ? this.input[i] : 0;
      this.peaks[i] = Math.max(0.008, input, this.peaks[i] * Math.exp(-dt / 3));
      const target = Math.min(1, input / this.peaks[i]) * Math.min(1, input / 0.008);
      const response = target > this.energy[i] ? 0.035 - 0.021 * mix : 0.16 - 0.085 * mix;
      this.energy[i] += (target - this.energy[i]) * (1 - Math.exp(-dt / response));
    }
    if (!active) this.travel.fill(0);
    return this.travel;
  }
}

class LightPercussion {
  constructor() {
    this.reset();
  }

  reset() {
    this.snare = null;
    this.hats = [-Infinity, -Infinity];
    this.hatSide = 0;
  }

  hit(band, time, beat) {
    if (band === 'mid') {
      this.snare = { time, side: Math.floor(Math.max(0, beat) / 2) % 2 };
    } else if (band === 'high') {
      this.hats[this.hatSide] = time;
      this.hatSide = 1 - this.hatSide;
    }
  }

  apply(tube, now, lastKick, beat, mix, mode, motion) {
    const speed = 1 + 0.4 * mix;
    const edge = tube === 0 || tube === 4;
    if (!edge) {
      const phraseBeat = Math.max(0, beat) % 8;
      const offset = mode === 'pulse' ? 0
        : mode === 'chase' ? (phraseBeat < 4 ? tube - 1 : 3 - tube) * 0.044
        : Math.abs(2 - tube) * (phraseBeat < 4 ? 0.022 : 0.055);
      const age = (now - lastKick) * speed - offset;
      const duration = 0.41 - 0.17 * mix;
      const progress = Math.max(0, Math.min(1, age / duration));
      const outward = mode === 'hybrid' && phraseBeat % 4 >= 2 && tube !== 2;
      const reverse = Boolean(phraseBeat % 2) !== (outward && tube === 1);
      const sweep = reverse ? 1 - progress : progress;
      const depth = age >= 0 && age < duration ? (1 - progress ** 4) * (0.24 + 0.76 * mix) : 0;
      motion[tube * 2] = sweep;
      motion[tube * 2 + 1] = depth;
      return 0;
    }

    const side = tube === 0 ? 0 : 1;
    const snareAge = this.snare ? (now - this.snare.time) * speed - (this.snare.side === side ? 0 : 0.078) : Infinity;
    const hatAge = (now - this.hats[side]) * speed;
    const snare = snareAge >= 0 && snareAge < 0.19
      ? (1 - snareAge / 0.19) ** 2 * (this.snare.side === side ? 1 : 0.56) : 0;
    const hat = hatAge >= 0 && hatAge < 0.095 ? (1 - hatAge / 0.095) ** 2 : 0;
    motion[tube * 2] = hat > snare ? 0.96 : 0.22 + 0.7 * Math.max(0, Math.min(1, snareAge / 0.19));
    motion[tube * 2 + 1] = Math.max(hat, snare) * (0.43 + 0.57 * mix);
    return (0.31 * hat + 0.59 * snare) * (0.35 + 0.65 * mix);
  }
}

class LightColor {
  constructor(palette) {
    this.palette = [palette[0], palette[1], palette[4], palette[3], palette[2]];
    this.tint = new Float32Array(3);
    this.reset();
  }

  reset() {
    this.tint.set(this.palette[0]);
    this.fast = this.average = this.brightness = this.warmup = 0;
    this.whiteAt = -Infinity;
    this.usedKick = -Infinity;
    this.white = 0;
  }

  step(bands, dt, now, kick, active) {
    if (!active) {
      this.white = 0;
      return;
    }
    const [bass, lowMid, mid, upper, treble] = bands;
    const low = bass + lowMid;
    const high = mid * 0.6 + upper + treble;
    const loudness = Math.hypot(bass, lowMid, mid, upper, treble);
    this.fast += (loudness - this.fast) * -Math.expm1(-dt / 0.15);
    if (!this.warmup) this.average = loudness;
    this.average += (loudness - this.average) * -Math.expm1(-dt / 2.8);
    this.warmup += dt;

    this.brightness += (high / Math.max(low + high, 1e-6) - this.brightness) * -Math.expm1(-dt / 0.65);
    const position = Math.min(4, Math.max(0, (this.brightness - 0.19) * 7.5));
    const index = Math.floor(position);
    const a = this.palette[index];
    const b = this.palette[Math.min(4, index + 1)];
    const fade = -Math.expm1(-dt / 0.46);
    for (let channel = 0; channel < 3; channel++) {
      const color = a[channel] + (b[channel] - a[channel]) * (position - index);
      this.tint[channel] += (color - this.tint[channel]) * fade;
    }

    const freshKick = now - kick < 0.10 && kick !== this.usedKick;
    if (freshKick && this.warmup > 1.4 && now - this.whiteAt > 4
        && this.fast > Math.max(0.014, this.average * 1.65) && high > 0.004) {
      this.whiteAt = now;
      this.usedKick = kick;
    }
    const age = now - this.whiteAt;
    this.white = Math.min(1, age / 0.09) * Math.max(0, 1 - Math.max(0, age - 0.09) / 0.31);
  }
}

const FLOW_ORDER = [
  [2, 1, 0, 1, 2],
  [0, 1, 2, 1, 0],
  [0, 1, 2, 3, 4],
  [4, 3, 2, 1, 0]
];
const FLOW_BASS = [0, 0.78, 1, 0.78, 0];

function flowTube(tube, age, beat, mix, pattern, energy, percussion, accent, flow, hues, palette) {
  const phrase = Math.floor(Math.max(0, beat) / 4) % FLOW_ORDER.length;
  const order = FLOW_ORDER[phrase][tube];
  const duration = 0.46 - 0.17 * mix;
  const time = age * (1 + 0.4 * mix);
  const delay = pattern === 'pulse' ? 0 : order * (pattern === 'chase' ? 0.045 : 0.030);
  const fromTop = (tube + phrase) % 2 !== 0;
  const upperDelay = delay + (fromTop ? 0 : 0.055);
  const lowerDelay = delay + (fromTop ? 0.055 : 0);
  const upPhase = (time - lowerDelay) / duration;
  const downPhase = (time - upperDelay) / duration;
  const up = Math.min(1, Math.max(0, upPhase));
  const down = Math.min(1, Math.max(0, downPhase));
  const upHit = Math.sin(Math.PI * up) ** 0.8;
  const downHit = Math.sin(Math.PI * down) ** 0.8;
  const outer = tube === 0 || tube === 4;
  const bass = energy[0] * FLOW_BASS[tube];
  const melody = outer ? (tube === 0 ? 0.7 * energy[1] + 0.3 * energy[2]
    : 0.7 * energy[3] + 0.3 * energy[2]) : 0;
  const shimmer = outer ? Math.min(1, percussion * 1.6 + energy[4] * 0.33) : 0;
  const drive = outer ? Math.max(melody, shimmer) : bass;
  const bottom = 0.23 + 0.31 * bass;
  const top = 0.12 + 0.42 * melody;
  const offset = tube * 4;
  flow[offset] = bottom + up * (1 - bottom) * Math.exp(-Math.max(0, upPhase - 1) * 2.8);
  flow[offset + 1] = top + down * (1 - top) * Math.exp(-Math.max(0, downPhase - 1) * 2.8);
  flow[offset + 2] = Math.min(1, 0.24 + 0.46 * bass + upHit * (0.32 + 0.36 * mix) + accent);
  flow[offset + 3] = Math.min(1, 0.12 + 0.48 * melody + downHit * (0.26 + 0.36 * mix) + shimmer * 0.28 + accent);
  // At the end of a phrase the two fronts meet across all five tubes.
  const release = beat >= 0 && beat % 8 === 7 ? Math.max(0, 1 - Math.abs(time - 0.14) / 0.13) : 0;
  flow[offset] = Math.max(flow[offset], release, accent);
  flow[offset + 1] = Math.max(flow[offset + 1], release, accent);

  const warm = palette[tube === 2 ? 0 : 4];
  const cool = palette[tube % 2 ? 2 : 1];
  const blend = Math.min(1, melody * 0.68 + shimmer * 0.23 + downHit * 0.09);
  for (let channel = 0; channel < 3; channel++) {
    const color = warm[channel] + (cool[channel] - warm[channel]) * blend;
    hues[tube * 3 + channel] = color + (1 - color) * accent * 0.65;
  }
  return Math.min(1.35, 0.13 * melody + bass * (0.42 + FLOW_BASS[tube] * 0.36)
    + drive * (0.32 * Math.max(upHit, downHit) + release * 0.30 + accent * 0.40)
    + (outer ? percussion * 0.43 + shimmer * 0.28 : 0));
}

class StageAmbience {
  constructor() {
    this.light = new Float32Array(4);
  }

  update(enabled, rms, strengths, hues, dt) {
    if (!enabled) {
      this.light.fill(0);
      return this.light;
    }
    let dominant = 0;
    let strongest = 0;
    for (let i = 0; i < 5; i++) {
      let weight = 0;
      const offset = i * 3;
      for (let j = 0; j < 5; j++) {
        const other = j * 3;
        const distance = Math.abs(hues[offset] - hues[other])
          + Math.abs(hues[offset + 1] - hues[other + 1])
          + Math.abs(hues[offset + 2] - hues[other + 2]);
        weight += strengths[j] * Math.max(0, 1 - distance * 3);
      }
      if (weight > strongest) {
        dominant = offset;
        strongest = weight;
      }
    }
    const fade = 1 - Math.exp(-dt / .22);
    for (let i = 0; i < 3; i++) this.light[i] += (hues[dominant + i] - this.light[i]) * fade;
    const target = strongest > .002 ? .15 * rms / (rms + .07) : 0;
    const response = target > this.light[3] ? .13 : .34;
    this.light[3] += (target - this.light[3]) * (1 - Math.exp(-dt / response));
    return this.light;
  }
}
