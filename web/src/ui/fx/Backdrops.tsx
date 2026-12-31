import { LazyBit } from "./LazyBit.tsx";

const loadHeatwave = () => import("../reactbits/Heatwave/Heatwave.tsx");
const loadLineSpiral = () => import("../reactbits/LineSpiral/LineSpiral.tsx");
const loadGradientAscii = () =>
  import("../reactbits/GradientASCII/GradientASCII.tsx");
const loadNeonGlyphs = () => import("../reactbits/NeonGlyphs/NeonGlyphs.tsx");

export interface HeatwaveProps {
  class?: string;
}

/** Official React Bits Heatwave tuned to soft Christmas cranberry & mandarin hues. */
export function Heatwave({ class: cls }: HeatwaveProps) {
  return (
    <div
      class={cls ? `slide-fx-layer ${cls}` : "slide-fx-layer"}
      aria-hidden="true"
    >
      <LazyBit
        loader={loadHeatwave}
        props={{
          colors: ["#e57b76", "#f3a664", "#f7cfa1", "#79c98f"],
          backgroundColor: "#161519",
          source: "bottom" as const,
          heat: 0.92,
          haze: 0.52,
          shimmer: 0.45,
          grain: 0.28,
          opacity: 0.5,
          speed: 0.85,
          clickWave: true,
          mouseInteraction: true,
          dpr: 1.25,
        }}
      />
    </div>
  );
}

export interface LineSpiralProps {
  active?: boolean;
  class?: string;
}

/** Official React Bits LineSpiral tuned to winter frost blue, spruce green & soft orange. */
export function LineSpiral({ active = true, class: cls }: LineSpiralProps) {
  return (
    <div
      class={cls ? `slide-fx-layer ${cls}` : "slide-fx-layer"}
      aria-hidden="true"
    >
      <LazyBit
        loader={loadLineSpiral}
        props={{
          colors: ["#93d3f4", "#79c98f", "#f3a664", "#e57b76"],
          lines: 18,
          layers: 3,
          twist: 1.2,
          speed: active ? 0.65 : 0.18,
          glow: 0.85,
          grain: 0.25,
          opacity: active ? 0.52 : 0.26,
          clickBurst: true,
          mouseInteraction: true,
          dpr: 1.25,
        }}
      />
    </div>
  );
}

export interface GlyphFieldProps {
  seedText?: string;
  mode?: "ascii" | "glyphs";
  class?: string;
}

/** Official React Bits GradientASCII / NeonGlyphs in soft Christmas tones. */
export function GlyphField({
  seedText = "2026·СЛОВА·ЧАТ·",
  mode = "ascii",
  class: cls,
}: GlyphFieldProps) {
  return (
    <div
      class={
        cls
          ? `slide-fx-layer slide-fx-layer--subtle ${cls}`
          : "slide-fx-layer slide-fx-layer--subtle"
      }
      aria-hidden="true"
    >
      {mode === "glyphs" ? (
        <LazyBit
          loader={loadNeonGlyphs}
          props={{
            colors: ["#f3a664", "#e57b76", "#93d3f4", "#79c98f"],
            characters: seedText.replace(/\s+/g, "") || "2026WRAPPED",
            fontFamily: "Unbounded, monospace",
            opacity: 0.32,
            speed: 0.52,
            glow: 0.65,
            mouseInteraction: true,
            dpr: 1.25,
          }}
        />
      ) : (
        <LazyBit
          loader={loadGradientAscii}
          props={{
            colors: ["#e57b76", "#f3a664", "#79c98f", "#93d3f4"],
            characters: seedText.replace(/\s+/g, "") || " .:-=+*#%@",
            fontFamily: "Onest, monospace",
            glyphOpacity: 0.28,
            gradientOpacity: 0.16,
            grain: 0.24,
            speed: 0.52,
            // The field is pointer-driven: it only wakes while the pointer
            // moves, so this must stay on or the slide loses its backdrop.
            mouseInteraction: true,
            // Lower internal resolution: this layer sits under the scratch
            // card and competed with the scratch strokes for the main thread.
            dpr: 1,
          }}
        />
      )}
    </div>
  );
}
