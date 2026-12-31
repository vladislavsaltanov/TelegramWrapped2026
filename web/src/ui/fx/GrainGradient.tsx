import { LazyBit } from "./LazyBit.tsx";
import "../knowns/knowns-grain.css";

export type ThermalPaletteName =
  "pine-champagne" | "hearth-coral" | "winter-twilight" | "holo-foil";

export type ThermalLayout = "edges" | "top-bottom" | "diagonal" | "halo";

export interface GrainGradientProps {
  palette?: ThermalPaletteName;
  layout?: ThermalLayout;
  seed?: number;
  speed?: number;
  grain?: number;
  playing?: boolean;
  class?: string;
}

const loadKnownsGrain = () => import("../knowns/GrainGradient.tsx");

// Soft Christmas / New Year 35mm grain presets (deep matte charcoal center + luminous thermal edge waves):
// soft crimson (#e57b76), evergreen green (#6cc488 / #21543a), soft tangerine (#f3a664), frost blue (#8ed0f4)
const KNOWN_PRESETS: Readonly<
  Record<
    ThermalPaletteName,
    {
      preset: "moss" | "ceramic" | "dusk" | "fjord";
      colors: readonly [string, string, string, string];
      angle: number;
    }
  >
> = {
  "pine-champagne": {
    preset: "moss",
    colors: ["#111214", "#1d4a34", "#6cc488", "#f3a664"],
    angle: 14,
  },
  "hearth-coral": {
    preset: "ceramic",
    colors: ["#141113", "#732c31", "#e57b76", "#f3a664"],
    angle: -16,
  },
  "winter-twilight": {
    preset: "fjord",
    colors: ["#101318", "#1f4763", "#8ed0f4", "#6cc488"],
    angle: 10,
  },
  "holo-foil": {
    preset: "dusk",
    colors: ["#121116", "#2a4e61", "#e57b76", "#f3a664"],
    angle: -18,
  },
};

/**
 * Spotify Wrapped 2026 thermal contour backdrop (soft Christmas edition):
 * Official Knowns UI 35mm GrainGradient + signature top/bottom multi-ring thermal contour waves
 * framing a calm, deep matte charcoal stage.
 */
export function GrainGradient({
  palette = "pine-champagne",
  layout = "top-bottom",
  seed = 17,
  speed = 1,
  grain = 0.82,
  playing = false,
  class: cls,
}: GrainGradientProps) {
  const cfg = KNOWN_PRESETS[palette];
  const angleOffset = ((seed % 32) - 16) * 0.6;
  const clsName = [
    "grain-gradient",
    `grain-gradient--${palette}`,
    `grain-gradient--layout-${layout}`,
    cls ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div class={clsName} aria-hidden="true">
      <div class="grain-gradient__shader">
        <LazyBit
          loader={loadKnownsGrain}
          props={{
            preset: cfg.preset,
            colors: cfg.colors,
            grain,
            speed: playing ? speed * 1.2 : speed * 0.72,
            warp: 1.05,
            angle: cfg.angle + angleOffset,
            scale: 1.15,
            interactive: true,
          }}
        />
      </div>
      <div class="grain-gradient__thermal grain-gradient__thermal--top" />
      <div class="grain-gradient__thermal grain-gradient__thermal--bottom" />
      <div class="grain-gradient__vignette" />
      <div class="grain-gradient__grain" />
    </div>
  );
}
