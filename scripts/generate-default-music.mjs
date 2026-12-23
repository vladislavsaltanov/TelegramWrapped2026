#!/usr/bin/env node
// Original ambient loop for Telegram Wrapped 2026, composed procedurally for this
// project. License: CC0 1.0 Universal (public domain), or MIT at your option.
// See web/public/audio/NOTICE.md. Node built-ins only.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const SAMPLE_RATE = 16000;
export const DURATION_SECONDS = 18;
export const CHANNELS = 1;
export const BITS_PER_SAMPLE = 16;

const TAU = Math.PI * 2;
const BARS = 6;
const BAR_SECONDS = DURATION_SECONDS / BARS; // 3 s per bar
const BEAT_SECONDS = BAR_SECONDS / 4; // 80 BPM
const EIGHTH_SECONDS = BEAT_SECONDS / 2; // 48 notes per loop
const FADE_SECONDS = 0.8;
const PAD_GAIN = 0.14;
const BASS_GAIN = 0.24;
const PLUCK_GAIN = 0.3;

// Am7, Fmaj7, Cmaj7, G6, Am7, Fmaj7. The last chord leads back to the first.
const CHORDS = [
  { bass: 45, notes: [45, 52, 60, 64] },
  { bass: 41, notes: [41, 48, 57, 64] },
  { bass: 48, notes: [48, 52, 55, 59] },
  { bass: 43, notes: [43, 50, 55, 59] },
  { bass: 45, notes: [45, 52, 60, 64] },
  { bass: 41, notes: [41, 48, 57, 64] },
];
const PLUCK_PATTERN = [0, 2, 1, 3, 2, 1, 3, 2];
const PLUCK_VELOCITY = [0.85, 0.5, 0.68, 0.45, 0.78, 0.48, 0.62, 0.42];

function midiToHz(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

// Frequencies snap to integer cycles per loop so every sustained sine wave has
// identical phase and slope at the loop point.
function loopFreq(hz) {
  return Math.round(hz * DURATION_SECONDS) / DURATION_SECONDS;
}

function chordEnvelope(localTime) {
  const fadeIn =
    localTime < FADE_SECONDS
      ? Math.sin((Math.PI / 2) * (localTime / FADE_SECONDS))
      : 1;
  let fadeOut = 1;
  if (localTime > BAR_SECONDS) {
    const x = (localTime - BAR_SECONDS) / FADE_SECONDS;
    fadeOut = x >= 1 ? 0 : Math.cos((Math.PI / 2) * x);
  }
  return fadeIn * fadeOut;
}

export function generateDefaultMusicSamples() {
  const totalSamples = Math.round(SAMPLE_RATE * DURATION_SECONDS);
  const mix = new Float64Array(totalSamples);
  const eventSamples = Math.round((BAR_SECONDS + FADE_SECONDS) * SAMPLE_RATE);

  function addWrapped(start, value) {
    const index = ((start % totalSamples) + totalSamples) % totalSamples;
    mix[index] += value;
  }

  for (let bar = 0; bar < BARS; bar++) {
    const chord = CHORDS[bar];
    const barStart = bar * BAR_SECONDS;
    const barStartSample = Math.round(barStart * SAMPLE_RATE);

    chord.notes.forEach((note, noteIndex) => {
      const freq = loopFreq(midiToHz(note));
      const lfoCycles = 2 / DURATION_SECONDS;
      const lfoPhase = noteIndex * 1.7 + bar * 0.6;
      const weight = PAD_GAIN * chord.notes.length;
      for (let offset = 0; offset < eventSamples; offset++) {
        const localTime = offset / SAMPLE_RATE;
        const envelope = chordEnvelope(localTime);
        if (envelope <= 0) continue;
        const globalTime = barStart + localTime;
        const phase = TAU * freq * globalTime;
        const shimmer =
          1 + 0.12 * Math.sin(TAU * lfoCycles * globalTime + lfoPhase);
        const wave =
          Math.sin(phase) +
          0.28 * Math.sin(2 * phase) +
          0.06 * Math.sin(3 * phase);
        addWrapped(barStartSample + offset, wave * envelope * shimmer * weight);
      }
    });

    const bassFreq = loopFreq(midiToHz(chord.bass));
    for (let offset = 0; offset < eventSamples; offset++) {
      const localTime = offset / SAMPLE_RATE;
      const envelope = chordEnvelope(localTime);
      if (envelope <= 0) continue;
      const globalTime = barStart + localTime;
      const phase = TAU * bassFreq * globalTime;
      const wave = Math.sin(phase) + 0.18 * Math.sin(2 * phase);
      addWrapped(barStartSample + offset, wave * envelope * BASS_GAIN);
    }
  }

  const totalEighths = Math.round(DURATION_SECONDS / EIGHTH_SECONDS);
  const pluckDuration = 1.35;
  const pluckAttack = 0.012;
  const pluckDecay = 0.32;
  const pluckReleaseStart = 0.95;
  const pluckSamples = Math.round(pluckDuration * SAMPLE_RATE);

  for (let n = 0; n < totalEighths; n++) {
    const bar = Math.floor(n / 8);
    const chord = CHORDS[bar % BARS];
    const patternIndex = PLUCK_PATTERN[n % PLUCK_PATTERN.length];
    const velocity = PLUCK_VELOCITY[n % PLUCK_VELOCITY.length];
    const note = chord.notes[patternIndex] + 12;
    const freq = loopFreq(midiToHz(note));
    const onsetSample = Math.round(n * EIGHTH_SECONDS * SAMPLE_RATE);
    for (let offset = 0; offset < pluckSamples; offset++) {
      const localTime = offset / SAMPLE_RATE;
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
      if (envelope <= 0.0005) continue;
      const phase = TAU * freq * localTime;
      const wave =
        Math.sin(phase) +
        0.22 * Math.sin(2 * phase) +
        0.06 * Math.sin(3 * phase);
      addWrapped(onsetSample + offset, wave * envelope * velocity * PLUCK_GAIN);
    }
  }

  let peak = 0;
  for (let i = 0; i < totalSamples; i++) {
    const value = Math.abs(mix[i]);
    if (value > peak) peak = value;
  }
  const gain = peak > 0 ? 0.78 / peak : 1;
  return { samples: mix, gain };
}

export function generateDefaultMusicWav() {
  const { samples, gain } = generateDefaultMusicSamples();
  const sampleCount = samples.length;
  const dataBytes = sampleCount * (BITS_PER_SAMPLE / 8) * CHANNELS;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write("WAVE", 8, "ascii");
  wav.write("fmt ", 12, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(CHANNELS, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * CHANNELS * (BITS_PER_SAMPLE / 8), 28);
  wav.writeUInt16LE(CHANNELS * (BITS_PER_SAMPLE / 8), 32);
  wav.writeUInt16LE(BITS_PER_SAMPLE, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < sampleCount; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] * gain));
    wav.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return wav;
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  const defaultPath = fileURLToPath(
    new URL("../web/public/audio/default-loop.wav", import.meta.url),
  );
  const target = resolve(process.argv[2] ?? defaultPath);
  const wav = generateDefaultMusicWav();
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, wav);
  console.log(
    `Wrote ${target} (${wav.length} bytes, ${DURATION_SECONDS}s, ${SAMPLE_RATE} Hz mono 16-bit)`,
  );
}
