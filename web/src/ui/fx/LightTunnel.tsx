import { LazyBit } from "./LazyBit.tsx";

const loadLightTunnel = () =>
  import("../reactbits/LightTunnel/LightTunnel.tsx");

export interface LightTunnelProps {
  /** Normalized progress 0..1 — accelerates the official React Bits comet tunnel. */
  progress?: number;
  class?: string;
}

/** Official React Bits LightTunnel (WebGL2 swirling fibre-optic comets) — lazy-loaded. */
export function LightTunnel({ progress = 0.2, class: cls }: LightTunnelProps) {
  const safe = Math.min(1, Math.max(0, progress));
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
          speed: 0.65 + safe * 1.4,
          pulseSpeed: 1.0 + safe * 1.5,
          grain: true,
          grainIntensity: 0.08,
          glow: 1.0,
          mouseInteraction: true,
          dpr: 1.25,
        }}
      />
    </div>
  );
}
