/** Stable 32-bit FNV-1a hash: identical uint32 on every platform. */
export function fnv1a32(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic mulberry32 PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MusicSeedSource {
  chatTitle?: string | null;
  year: number;
  period: { from: string; to: string };
}

/** Deterministic music seed for a deck — exact same input format as before. */
export function deckMusicSeed(source: MusicSeedSource): number {
  const period = `${source.period.from}..${source.period.to}`;
  return fnv1a32([source.chatTitle ?? "", "", period, ""].join("|"));
}
