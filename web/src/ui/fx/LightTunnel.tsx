import { LazyBit } from "./LazyBit.tsx";

const loadLightTunnel = () =>
  import("../reactbits/LightTunnel/LightTunnel.tsx");

export interface LightTunnelProps {
  /** Normalized progress 0..1 — only used to pick a stable speed tier. */
  progress?: number;
  class?: string;
}

/**
 * Official React Bits LightTunnel (WebGL2 swirling fibre-optic comets).
 *
 * `speed` and `pulseSpeed` are multipliers on absolute shader time, so feeding
 * them the raw progress made every progress tick jump the pulse phase — the
 * background flickered instead of animating. Progress now only selects one of
 * three fixed tiers, so uniforms stay constant for seconds at a time.
 */
export function LightTunnel({ progress = 0.2, class: cls }: LightTunnelProps) {
  const safe = Math.min(1, Math.max(0, progress));
  const tier = safe < 0.34 ? 0 : safe < 0.67 ? 1 : 2;
  const speed = [0.7, 0.95, 1.2][tier] ?? 0.7;
  const pulseSpeed = [1.05, 1.35, 1.7][tier] ?? 1.05;
  return (
    <div
      class={cls ? `light-tunnel-host ${cls}` : "light-tunnel-host"}
      aria-hidden="true"
    >
      <LazyBit
        loader={loadLightTunnel}
        props={{
          cableColor: "#25573c",
          pulseColor: "#f3a664",
          tunnelColor: "#93d3f4",
          tunnelOpacity: 0.3,
          speed,
          pulseSpeed,
          grain: false,
          glow: 1.0,
          mouseInteraction: true,
          dpr: 1.25,
        }}
      />
    </div>
  );
}
