import {
  type ActivityStats,
  analyzeActivity,
  type BackgroundSource,
  deriveWaveParams,
  seedInputFor,
  type WaveParams,
} from "./activity.ts";
import { fnv1a32, mulberry32 } from "./hash.ts";
import { createPalette, type Palette } from "./palette.ts";
import { type ShaderId, selectShader } from "./shaders.ts";

/** Fully deterministic background description derived from chat data. */
export interface BackgroundDesign {
  seedInput: string;
  seed: number;
  seedOffset: readonly [number, number];
  shaderId: ShaderId;
  palette: Palette;
  params: WaveParams;
  activity: ActivityStats;
}

export function createBackgroundDesign(
  source: BackgroundSource,
): BackgroundDesign {
  const seedInput = seedInputFor(source);
  const seed = fnv1a32(seedInput);
  const activity = analyzeActivity(source.hourHist ?? null, seed);
  const params = deriveWaveParams(activity);
  const palette = createPalette(seed, params);
  const shaderId = selectShader(seed);
  const rng = mulberry32((seed ^ 0x51ed270b) >>> 0);
  const seedOffset: readonly [number, number] = [rng() * 32, rng() * 32];
  return {
    seedInput,
    seed,
    seedOffset,
    shaderId,
    palette,
    params,
    activity,
  };
}
