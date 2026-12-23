const TAU = Math.PI * 2;
const TABLE_SIZE = 4096;
const TABLE_MASK = TABLE_SIZE - 1;
const FADE_SECONDS = 0.8;

export const DEFAULT_MUSIC_CHUNK_SECONDS = 30;
export const DEFAULT_MUSIC_SEGMENTS = 10;
export const DEFAULT_MUSIC_DURATION_SECONDS =
  DEFAULT_MUSIC_CHUNK_SECONDS * DEFAULT_MUSIC_SEGMENTS;
export const DEFAULT_MUSIC_SAMPLE_RATE = 16_000;
export const DEFAULT_MUSIC_CHANNELS = 1;
export const DEFAULT_MUSIC_BITS_PER_SAMPLE = 16;
export const DEFAULT_MUSIC_SEED = 0;

const PAD_GAIN = 0.14;
const BASS_GAIN = 0.24;
const PLUCK_GAIN = 0.3;
const SECOND_SYNTH_GAIN = 0.12;

type Harmonic = readonly [multiple: number, amplitude: number];

function buildTable(harmonics: readonly Harmonic[]): Float32Array {
  const table = new Float32Array(TABLE_SIZE + 1);
  for (let index = 0; index <= TABLE_SIZE; index += 1) {
    const phase = (index / TABLE_SIZE) * TAU;
    let value = 0;
    for (const [multiple, amplitude] of harmonics) {
      value += amplitude * Math.sin(phase * multiple);
    }
    table[index] = value;
  }
  return table;
}

const SIN_TABLE = buildTable([[1, 1]]);
const PAD_TABLE = buildTable([
  [1, 1],
  [2, 0.28],
  [3, 0.06],
]);
const BASS_TABLE = buildTable([
  [1, 1],
  [2, 0.18],
]);
const SECOND_TABLE = buildTable([
  [1, 1],
  [2, 0.12],
  [3, 0.18],
]);

function sampleTable(table: Float32Array, phase: number): number {
  const position = (phase - Math.floor(phase)) * TABLE_SIZE;
  const index = position | 0;
  const fraction = position - index;
  const left = table[index & TABLE_MASK] ?? 0;
  const right = table[(index + 1) & TABLE_MASK] ?? 0;
  return left + (right - left) * fraction;
}

function midiToHz(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

function loopFreq(hz: number): number {
  return (
    Math.round(hz * DEFAULT_MUSIC_DURATION_SECONDS) /
    DEFAULT_MUSIC_DURATION_SECONDS
  );
}

interface Chord {
  bass: number;
  notes: readonly number[];
}

const PROGRESSIONS: readonly (readonly Chord[])[] = [
  [
    { bass: 45, notes: [45, 52, 60, 64] },
    { bass: 41, notes: [41, 48, 57, 64] },
    { bass: 48, notes: [48, 52, 55, 59] },
    { bass: 43, notes: [43, 50, 55, 59] },
  ],
  [
    { bass: 38, notes: [38, 45, 53, 57] },
    { bass: 43, notes: [43, 50, 55, 59] },
    { bass: 36, notes: [36, 43, 52, 55] },
    { bass: 45, notes: [45, 52, 60, 64] },
  ],
  [
    { bass: 40, notes: [40, 47, 55, 59] },
    { bass: 36, notes: [36, 43, 52, 55] },
    { bass: 43, notes: [43, 50, 55, 59] },
    { bass: 38, notes: [38, 45, 53, 57] },
  ],
  [
    { bass: 48, notes: [48, 52, 55, 59] },
    { bass: 45, notes: [45, 52, 60, 64] },
    { bass: 41, notes: [41, 48, 57, 64] },
    { bass: 43, notes: [43, 50, 55, 59] },
  ],
];

const PLUCK_PATTERNS: readonly (readonly number[])[] = [
  [0, 2, 1, 3, 2, 1, 3, 2],
  [0, 1, 2, 3, 2, 1, 0, 1],
  [0, 2, 3, 1, 2, 0, 3, 1],
  [3, 1, 2, 0, 1, 2, 3, 0],
];

const PLUCK_VELOCITIES: readonly (readonly number[])[] = [
  [0.85, 0.5, 0.68, 0.45, 0.78, 0.48, 0.62, 0.42],
  [0.7, 0.45, 0.82, 0.5, 0.6, 0.42, 0.76, 0.48],
  [0.62, 0.78, 0.48, 0.86, 0.55, 0.7, 0.45, 0.8],
];

const SECOND_PATTERNS: readonly (readonly number[])[] = [
  [0, 2, 1, 3, 2, 1, 3, 2],
  [1, 2, 3, 2, 1, 0, 1, 2],
  [0, 1, 2, 3, 3, 2, 1, 0],
];

const BAR_OPTIONS: readonly number[] = [2.5, 3, 4];

export interface DefaultMusicParams {
  seed: number;
  rootShift: number;
  progression: readonly Chord[];
  barSeconds: number;
  bars: number;
  pluckPattern: readonly number[];
  pluckVelocity: readonly number[];
  secondPattern: readonly number[];
  secondOctave: number;
  padShimmer: number;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pick<T>(items: readonly T[], rng: () => number): T {
  const value = items[Math.floor(rng() * items.length)];
  if (value === undefined) throw new Error("EMPTY_MUSIC_CHOICE");
  return value;
}

export function describeDefaultMusic(seed: number): DefaultMusicParams {
  const normalized = seed >>> 0;
  const rng = mulberry32(normalized);
  const rootShift = Math.floor(rng() * 7) - 3;
  const progression = pick(PROGRESSIONS, rng);
  const barSeconds = pick(BAR_OPTIONS, rng);
  const bars = Math.round(DEFAULT_MUSIC_DURATION_SECONDS / barSeconds);
  const pluckPattern = pick(PLUCK_PATTERNS, rng);
  const pluckVelocity = pick(PLUCK_VELOCITIES, rng);
  const secondPattern = pick(SECOND_PATTERNS, rng);
  const secondOctave = rng() < 0.5 ? 12 : 24;
  const padShimmer = 0.09 + rng() * 0.06;
  return {
    seed: normalized,
    rootShift,
    progression,
    barSeconds,
    bars,
    pluckPattern,
    pluckVelocity,
    secondPattern,
    secondOctave,
    padShimmer,
  };
}

/** Layers enter as the show progresses: pad+bass, then plucks, then bells. */
export function layersForSegment(segmentIndex: number): {
  pluck: boolean;
  secondSynth: boolean;
} {
  return {
    pluck: segmentIndex >= 1,
    secondSynth: segmentIndex >= 2,
  };
}

function clampSegment(segmentIndex: number): number {
  const value = Number.isFinite(segmentIndex) ? Math.trunc(segmentIndex) : 0;
  return Math.min(DEFAULT_MUSIC_SEGMENTS - 1, Math.max(0, value));
}

function writeWav(samples: Float32Array): Uint8Array {
  const sampleCount = samples.length;
  const bytesPerSample = DEFAULT_MUSIC_BITS_PER_SAMPLE / 8;
  const dataBytes = sampleCount * bytesPerSample * DEFAULT_MUSIC_CHANNELS;
  const wav = new Uint8Array(44 + dataBytes);
  const view = new DataView(wav.buffer);
  wav.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 36 + dataBytes, true);
  wav.set([0x57, 0x41, 0x56, 0x45], 8);
  wav.set([0x66, 0x6d, 0x74, 0x20], 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, DEFAULT_MUSIC_CHANNELS, true);
  view.setUint32(24, DEFAULT_MUSIC_SAMPLE_RATE, true);
  view.setUint32(
    28,
    DEFAULT_MUSIC_SAMPLE_RATE * DEFAULT_MUSIC_CHANNELS * bytesPerSample,
    true,
  );
  view.setUint16(32, DEFAULT_MUSIC_CHANNELS * bytesPerSample, true);
  view.setUint16(34, DEFAULT_MUSIC_BITS_PER_SAMPLE, true);
  wav.set([0x64, 0x61, 0x74, 0x61], 36);
  view.setUint32(40, dataBytes, true);
  const gain = 0.75;
  for (let index = 0; index < sampleCount; index += 1) {
    const value = Math.tanh((samples[index] ?? 0) * gain);
    view.setInt16(44 + index * bytesPerSample, Math.round(value * 32767), true);
  }
  return wav;
}

/** Generates one 30-second segment of the seeded default soundtrack. */
export function generateDefaultMusicChunkWav(
  seed: number,
  segmentIndex: number,
): Uint8Array {
  const params = describeDefaultMusic(seed);
  const segment = clampSegment(segmentIndex);
  const layers = layersForSegment(segment);
  const sampleRate = DEFAULT_MUSIC_SAMPLE_RATE;
  const chunkStartSec = segment * DEFAULT_MUSIC_CHUNK_SECONDS;
  const chunkSamples = DEFAULT_MUSIC_CHUNK_SECONDS * sampleRate;
  const chunkStartSample = Math.round(chunkStartSec * sampleRate);
  const chunkEndSample = chunkStartSample + chunkSamples;
  const mix = new Float32Array(chunkSamples);

  const barSamples = Math.round(params.barSeconds * sampleRate);
  const fadeSamples = Math.round(FADE_SECONDS * sampleRate);
  const eventSamples = barSamples + fadeSamples;
  const fadeIn = new Float32Array(fadeSamples + 1);
  const fadeOut = new Float32Array(fadeSamples + 1);
  for (let index = 0; index <= fadeSamples; index += 1) {
    fadeIn[index] = Math.sin((Math.PI / 2) * (index / fadeSamples));
    fadeOut[index] = Math.cos((Math.PI / 2) * (index / fadeSamples));
  }
  const lfoCycles = 2 / DEFAULT_MUSIC_DURATION_SECONDS;
  const lfoDelta = lfoCycles / sampleRate;

  for (let bar = 0; bar < params.bars; bar += 1) {
    const barStart = bar * barSamples;
    if (barStart >= chunkEndSample) break;
    if (barStart + eventSamples <= chunkStartSample) continue;
    const chord = params.progression[bar % params.progression.length];
    if (chord === undefined) continue;
    const offsetStart = Math.max(0, chunkStartSample - barStart);
    const offsetEnd = Math.min(eventSamples, chunkEndSample - barStart);
    for (let noteIndex = 0; noteIndex < chord.notes.length; noteIndex += 1) {
      const note = (chord.notes[noteIndex] ?? 60) + params.rootShift;
      const freq = loopFreq(midiToHz(note));
      const delta = freq / sampleRate;
      let phase = (freq * ((barStart + offsetStart) / sampleRate)) % 1;
      let lfoPhase =
        (lfoCycles * ((barStart + offsetStart) / sampleRate) +
          noteIndex * 0.25) %
        1;
      const weight = PAD_GAIN * chord.notes.length;
      for (let offset = offsetStart; offset < offsetEnd; offset += 1) {
        const envelope =
          offset < fadeSamples
            ? (fadeIn[offset] ?? 0)
            : offset >= barSamples
              ? (fadeOut[offset - barSamples] ?? 0)
              : 1;
        if (envelope > 0) {
          const shimmer =
            1 + params.padShimmer * sampleTable(SIN_TABLE, lfoPhase);
          const value =
            sampleTable(PAD_TABLE, phase) * envelope * shimmer * weight;
          mix[barStart + offset - chunkStartSample] =
            (mix[barStart + offset - chunkStartSample] ?? 0) + value;
        }
        phase += delta;
        if (phase >= 1) phase -= 1;
        lfoPhase += lfoDelta;
        if (lfoPhase >= 1) lfoPhase -= 1;
      }
    }

    const bassFreq = loopFreq(midiToHz(chord.bass + params.rootShift));
    const bassDelta = bassFreq / sampleRate;
    let bassPhase = (bassFreq * ((barStart + offsetStart) / sampleRate)) % 1;
    for (let offset = offsetStart; offset < offsetEnd; offset += 1) {
      const envelope =
        offset < fadeSamples
          ? (fadeIn[offset] ?? 0)
          : offset >= barSamples
            ? (fadeOut[offset - barSamples] ?? 0)
            : 1;
      if (envelope > 0) {
        const value = sampleTable(BASS_TABLE, bassPhase) * envelope * BASS_GAIN;
        mix[barStart + offset - chunkStartSample] =
          (mix[barStart + offset - chunkStartSample] ?? 0) + value;
      }
      bassPhase += bassDelta;
      if (bassPhase >= 1) bassPhase -= 1;
    }
  }

  const eighthSeconds = params.barSeconds / 8;
  const totalEighths = Math.round(
    DEFAULT_MUSIC_DURATION_SECONDS / eighthSeconds,
  );
  const pluckDuration = 1.35;
  const pluckAttack = 0.012;
  const pluckDecay = 0.32;
  const pluckReleaseStart = 0.95;
  const pluckSamples = Math.round(pluckDuration * sampleRate);
  if (layers.pluck) {
    const pluckEnvelope = new Float32Array(pluckSamples);
    for (let offset = 0; offset < pluckSamples; offset += 1) {
      const localTime = offset / sampleRate;
      let envelope =
        localTime < pluckAttack
          ? localTime / pluckAttack
          : Math.exp(-(localTime - pluckAttack) / pluckDecay);
      if (localTime > pluckReleaseStart) {
        envelope *= Math.max(
          0,
          1 -
            (localTime - pluckReleaseStart) /
              (pluckDuration - pluckReleaseStart),
        );
      }
      pluckEnvelope[offset] = envelope;
    }
    for (let index = 0; index < totalEighths; index += 1) {
      const onsetSample = Math.round(index * eighthSeconds * sampleRate);
      if (onsetSample >= chunkEndSample) break;
      if (onsetSample + pluckSamples <= chunkStartSample) continue;
      const bar = Math.floor(index / 8);
      const chord = params.progression[bar % params.progression.length];
      if (chord === undefined) continue;
      const patternIndex =
        params.pluckPattern[index % params.pluckPattern.length] ?? 0;
      const velocity =
        params.pluckVelocity[index % params.pluckVelocity.length] ?? 0.5;
      const note = (chord.notes[patternIndex] ?? 60) + params.rootShift + 12;
      const freq = loopFreq(midiToHz(note));
      const delta = freq / sampleRate;
      const offsetStart = Math.max(0, chunkStartSample - onsetSample);
      const offsetEnd = Math.min(pluckSamples, chunkEndSample - onsetSample);
      let phase = (delta * offsetStart) % 1;
      for (let offset = offsetStart; offset < offsetEnd; offset += 1) {
        const envelope = pluckEnvelope[offset] ?? 0;
        if (envelope > 0.0005) {
          const value =
            sampleTable(PAD_TABLE, phase) * envelope * velocity * PLUCK_GAIN;
          mix[onsetSample + offset - chunkStartSample] =
            (mix[onsetSample + offset - chunkStartSample] ?? 0) + value;
        }
        phase += delta;
        if (phase >= 1) phase -= 1;
      }
    }
  }

  if (layers.secondSynth) {
    const secondInterval = params.barSeconds / 4;
    const secondEndSec = DEFAULT_MUSIC_DURATION_SECONDS - 2;
    const secondDuration = 0.95;
    const secondAttack = 0.06;
    const secondDecay = 0.4;
    const secondReleaseStart = 0.55;
    const secondSamples = Math.round(secondDuration * sampleRate);
    const secondEnvelope = new Float32Array(secondSamples);
    for (let offset = 0; offset < secondSamples; offset += 1) {
      const localTime = offset / sampleRate;
      let envelope =
        localTime < secondAttack
          ? localTime / secondAttack
          : Math.exp(-(localTime - secondAttack) / secondDecay);
      if (localTime > secondReleaseStart) {
        envelope *= Math.max(
          0,
          1 -
            (localTime - secondReleaseStart) /
              (secondDuration - secondReleaseStart),
        );
      }
      secondEnvelope[offset] = envelope;
    }
    const totalEvents = Math.floor(secondEndSec / secondInterval);
    for (let index = 0; index <= totalEvents; index += 1) {
      const onsetSec = index * secondInterval;
      const onsetSample = Math.round(onsetSec * sampleRate);
      if (onsetSample >= chunkEndSample) break;
      if (onsetSample + secondSamples <= chunkStartSample) continue;
      const bar = Math.floor(onsetSec / params.barSeconds);
      const chord = params.progression[bar % params.progression.length];
      if (chord === undefined) continue;
      const patternIndex =
        params.secondPattern[index % params.secondPattern.length] ?? 0;
      const note =
        (chord.notes[patternIndex] ?? 60) +
        params.rootShift +
        params.secondOctave;
      const freq = loopFreq(midiToHz(note));
      const delta = freq / sampleRate;
      const offsetStart = Math.max(0, chunkStartSample - onsetSample);
      const offsetEnd = Math.min(secondSamples, chunkEndSample - onsetSample);
      let phase = (delta * offsetStart) % 1;
      for (let offset = offsetStart; offset < offsetEnd; offset += 1) {
        const envelope = secondEnvelope[offset] ?? 0;
        if (envelope > 0.0005) {
          const value =
            sampleTable(SECOND_TABLE, phase) * envelope * SECOND_SYNTH_GAIN;
          mix[onsetSample + offset - chunkStartSample] =
            (mix[onsetSample + offset - chunkStartSample] ?? 0) + value;
        }
        phase += delta;
        if (phase >= 1) phase -= 1;
      }
    }
  }

  return writeWav(mix);
}
