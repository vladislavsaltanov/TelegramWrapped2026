import type { ComponentType } from "preact";

type LoadedModule = { default: ComponentType<Record<string, unknown>> };

function adapt<P extends object>(
  loader: () => Promise<{ default: ComponentType<P> }>,
): () => Promise<LoadedModule> {
  return () =>
    loader().then((mod) => ({
      default: mod.default as unknown as ComponentType<Record<string, unknown>>,
    }));
}

/**
 * Lazy loaders for decorative React Bits / Knowns UI effects used from hook-free
 * components (SlideDom). Every entry uses dynamic import() so WebGL/shader code stays
 * out of the entry bundle and is fetched on demand.
 */
export const RB_EFFECT_LOADERS = {
  heatwave: adapt(() => import("./rb/Heatwave.tsx")),
  lineSpiral: adapt(() => import("./rb/LineSpiral.tsx")),
  lightTunnel: adapt(() => import("./rb/LightTunnel.tsx")),
  gradientAscii: adapt(() => import("./rb/GradientASCII.tsx")),
  grainGradient: adapt(() => import("./knowns/GrainGradient.tsx")),
  holoCard: adapt(() => import("./rb/HoloCard.tsx")),
  countUp: adapt(() => import("./rb/CountUp.tsx")),
  curvedLoop: adapt(() => import("./rb/CurvedLoop.tsx")),
} as const;

export type RbEffectKey = keyof typeof RB_EFFECT_LOADERS;
