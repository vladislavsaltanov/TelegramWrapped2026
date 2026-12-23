export {
  type ActivityStats,
  analyzeActivity,
  type BackgroundSource,
  deriveWaveParams,
  seedHashFor,
  seedInputFor,
  type WaveParams,
} from "./activity.ts";
export {
  type DeckSeedSource,
  deckBackgroundSource,
  deckMusicSeed,
} from "./deckSource.ts";
export {
  capDpr,
  createDegradationState,
  type DegradationEvent,
  type DegradationMode,
  type DegradationState,
  type DegradationTransition,
  FRAME_BUDGET_MS,
  MAX_DPR,
  PROBE_FRAMES,
  QUALITY_LADDER,
  type QualityLevel,
  qualityOf,
  reduceDegradation,
} from "./degrade.ts";
export {
  type BackgroundDesign,
  createBackgroundDesign,
} from "./design.ts";
export {
  fnv1a32,
  mulberry32,
  seedHex,
} from "./hash.ts";
export {
  compositeOver,
  computeScrimOpacity,
  contrastRatio,
  createPalette,
  drawCssGradientFallback,
  hexToRgb,
  PALETTE_VERSION,
  type Palette,
  paletteToCssGradient,
  type Rgb,
  relativeLuminance,
  rgbaToCss,
  rgbToCss,
  rgbToHex,
  SCRIM_TARGET_CONTRAST,
} from "./palette.ts";
export {
  type BackgroundInitResult,
  BackgroundRenderer,
  type BackgroundRendererOptions,
  type FrameManifest,
  initBackground,
  prefersReducedMotion,
} from "./renderer.ts";
export {
  FRAGMENT_SHADERS,
  POSITION_ATTRIBUTE,
  SHADER_IDS,
  SHADER_VERSION,
  type ShaderId,
  selectShader,
  UNIFORM_NAMES,
  type UniformName,
  VERTEX_SHADER,
} from "./shaders.ts";
