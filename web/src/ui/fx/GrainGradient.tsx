import { useEffect, useRef, useState } from "preact/hooks";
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

// Soft Christmas / New Year 35mm grain presets (deep matte charcoal center + luminous thermal edge waves).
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

interface LayerSpec {
  id: number;
  palette: ThermalPaletteName;
  layout: ThermalLayout;
}

/**
 * Spotify Wrapped 2026 thermal contour backdrop (soft Christmas edition):
 * interpolates shader colors in place and crossfades top/bottom thermal wave
 * layers whenever the slide switches palette or layout.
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

  const isNode = typeof window === "undefined";
  const nextIdRef = useRef(1);
  const currentRef = useRef<LayerSpec>({ id: 0, palette, layout });
  const [prevLayer, setPrevLayer] = useState<LayerSpec | null>(null);

  useEffect(() => {
    if (isNode) return;
    const prev = currentRef.current;
    if (prev.palette === palette && prev.layout === layout) return;
    const leaving: LayerSpec = { ...prev, id: nextIdRef.current };
    nextIdRef.current += 1;
    currentRef.current = { id: nextIdRef.current, palette, layout };
    setPrevLayer(leaving);
    const timer = window.setTimeout(() => {
      setPrevLayer((active) => (active?.id === leaving.id ? null : active));
    }, 800);
    return () => window.clearTimeout(timer);
  }, [palette, layout, isNode]);

  return (
    <div class={clsName} data-bg-palette={palette} aria-hidden="true">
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

      {/* Current thermal wave layer sits underneath the fading outgoing layer. */}
      <div
        class={`grain-gradient__thermal-layer grain-gradient__thermal-layer--curr grain-gradient--${palette} grain-gradient--layout-${layout}`}
      >
        <div class="grain-gradient__thermal grain-gradient__thermal--top" />
        <div class="grain-gradient__thermal grain-gradient__thermal--bottom" />
      </div>

      {prevLayer ? (
        <div
          key={prevLayer.id}
          class={`grain-gradient__thermal-layer grain-gradient__thermal-layer--prev grain-gradient--${prevLayer.palette} grain-gradient--layout-${prevLayer.layout}`}
        >
          <div class="grain-gradient__thermal grain-gradient__thermal--top" />
          <div class="grain-gradient__thermal grain-gradient__thermal--bottom" />
        </div>
      ) : null}

      <div class="grain-gradient__vignette" />
      <div class="grain-gradient__grain" />
    </div>
  );
}
