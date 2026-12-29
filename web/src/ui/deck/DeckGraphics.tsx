/**
 * Hook-free decorative SVG / canvas-ref primitives for SlideDom and backdrops.
 * No hooks, no runtime <style>, no innerHTML, no external assets — CSP-safe.
 */

export function Sparkle({
  className = "foil-sparkle",
  size = 24,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <svg
      class={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M12 0.6c.85 6.35 5.05 10.55 11.4 11.4-6.35.85-10.55 5.05-11.4 11.4C11.15 17.05 6.95 12.85 0.6 12 6.95 11.15 11.15 6.95 12 0.6Z"
        fill="currentColor"
      />
    </svg>
  );
}

const BARCODE_BARS = [
  2, 1, 3, 1, 1, 4, 2, 1, 2, 3, 1, 2, 1, 1, 4, 2, 1, 3, 2, 1, 1, 2, 4, 1, 2, 1,
  3, 1, 1, 2, 3, 2, 1, 4, 1, 2, 2, 1, 3, 1,
] as const;

export function TicketBarcode({
  className = "ticket-barcode",
}: {
  className?: string;
}) {
  let x = 0;
  const bars: { x: number; w: number }[] = [];
  for (const w of BARCODE_BARS) {
    bars.push({ x, w });
    x += w + 2;
  }
  const total = x - 2;
  return (
    <svg
      class={className}
      viewBox={`0 0 ${total} 34`}
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="none"
    >
      {bars.map((bar, i) => (
        <rect
          key={`${bar.x}-${i}`}
          x={bar.x}
          y={0}
          width={bar.w}
          height={i % 7 === 0 ? 34 : 28}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

/** Flat hard-edged ribbon segments (no gradients, no blur) — Wrapped-style color blocks. */
export function FoilSilkBand({
  id,
  className = "foil-silk-band",
}: {
  id: string;
  className?: string;
}) {
  const gid = `${id}-flat`;
  return (
    <svg
      class={className}
      viewBox="0 0 600 150"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={gid}>
          <rect x="0" y="0" width="600" height="150" />
        </clipPath>
      </defs>
      <g clip-path={`url(#${gid})`}>
        <rect x="0" y="0" width="600" height="150" fill="#241505" />
        <polygon points="0,150 600,10 600,54 0,150" fill="#A33420" />
        <polygon points="0,150 600,58 600,96 0,150" fill="#F2B84B" />
        <polygon points="0,150 600,100 600,132 0,150" fill="#FFA98C" />
        <polygon points="0,150 600,136 600,150 0,150" fill="#F7EFE1" />
        <rect x="0" y="0" width="600" height="6" fill="#F2B84B" />
      </g>
    </svg>
  );
}

/** Soft ambient aura via SVG radialGradient (avoids CSS radial-gradient halo rule and WebGL). */
export function AmbientAura({
  id,
  colors,
  position = "top",
}: {
  id: string;
  colors: [string, string];
  position?: "top" | "center" | "bottom";
}) {
  const gid = `${id}-aura`;
  const cy = position === "top" ? "16%" : position === "bottom" ? "84%" : "50%";
  return (
    <svg
      class="slide-backdrop__aura"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={gid} cx="50%" cy={cy} r="72%">
          <stop offset="0%" stop-color={colors[0]} stop-opacity="0.32" />
          <stop offset="45%" stop-color={colors[1]} stop-opacity="0.12" />
          <stop offset="100%" stop-color={colors[1]} stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="100" height="100" fill={`url(#${gid})`} />
    </svg>
  );
}

/**
 * Paints a flat geometric card face onto a canvas (hook-free ref callback):
 * solid deep violet, crisp concentric rings, dot grid and hard color wedges.
 */
export function paintPearlescentFoil(canvas: HTMLCanvasElement): void {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(64, Math.round(rect.width || 360));
  const height = Math.max(64, Math.round(rect.height || 480));
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  if (canvas.width !== Math.round(width * dpr)) {
    canvas.width = Math.round(width * dpr);
  }
  if (canvas.height !== Math.round(height * dpr)) {
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const u = Math.min(w, h) / 100;

  ctx.fillStyle = "#481D30";
  ctx.fillRect(0, 0, w, h);

  // Corner wedges (hard color blocks).
  ctx.fillStyle = "#F2B84B";
  ctx.beginPath();
  ctx.moveTo(w, 0);
  ctx.lineTo(w - 34 * u, 0);
  ctx.lineTo(w, 34 * u);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#A33420";
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(30 * u, h);
  ctx.lineTo(0, h - 30 * u);
  ctx.closePath();
  ctx.fill();

  // Concentric rings, top-left.
  const cx = 30 * u;
  const cy = 26 * u;
  ctx.lineWidth = 2 * dpr;
  const ringColors = ["#F2B84B", "#FFA98C", "#F7EFE1"];
  ringColors.forEach((color, i) => {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, (10 + i * 9) * u, 0, Math.PI * 2);
    ctx.stroke();
  });
}

export function FoilCanvas({
  className = "foil-canvas",
}: {
  className?: string;
}) {
  return (
    <span class="foil-canvas-wrap" aria-hidden="true">
      <canvas
        class={className}
        ref={(el: HTMLCanvasElement | null) => {
          if (el) paintPearlescentFoil(el);
        }}
      />
    </span>
  );
}

/** 24-ray hour dial for DM hours slide (s15) — pure SVG. */
export function HourClockDial({
  words,
  label,
}: {
  words: ReadonlyArray<{ w: string; c: number }>;
  label: string;
}) {
  const counts = new Array<number>(24).fill(0);
  for (const item of words) {
    const hour = Number.parseInt(item.w, 10);
    if (Number.isInteger(hour) && hour >= 0 && hour < 24) {
      counts[hour] = Math.max(0, item.c);
    }
  }
  const max = Math.max(1, ...counts);
  let peakHour = 0;
  for (let h = 0; h < 24; h += 1) {
    if ((counts[h] ?? 0) > (counts[peakHour] ?? 0)) peakHour = h;
  }
  const cx = 140;
  const cy = 140;
  const inner = 40;
  const span = 88;
  return (
    <svg class="hour-dial" viewBox="0 0 280 280" role="img" aria-label={label}>
      <title>{label}</title>

      <circle
        cx={cx}
        cy={cy}
        r={inner + span}
        fill="none"
        stroke="var(--slide-track)"
        stroke-width="1.5"
      />
      <circle
        cx={cx}
        cy={cy}
        r={inner - 8}
        fill="var(--slide-surface)"
        stroke="var(--slide-border)"
        stroke-width="1.5"
      />
      {counts.map((count, hour) => {
        const angle = ((hour - 3) / 24) * Math.PI * 2;
        const len = count > 0 ? 10 + (count / max) * (span - 10) : 3;
        const x1 = cx + Math.cos(angle) * inner;
        const y1 = cy + Math.sin(angle) * inner;
        const x2 = cx + Math.cos(angle) * (inner + len);
        const y2 = cy + Math.sin(angle) * (inner + len);
        const isPeak = hour === peakHour && count > 0;
        return (
          <line
            key={hour}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={isPeak ? "var(--slide-accent3)" : "var(--slide-accent)"}
            stroke-width={isPeak ? 7 : 5}
            stroke-linecap="round"
            opacity={count > 0 ? 1 : 0.35}
          />
        );
      })}
      {[0, 6, 12, 18].map((hour) => {
        const angle = ((hour - 3) / 24) * Math.PI * 2;
        const tx = cx + Math.cos(angle) * (inner + span + 13);
        const ty = cy + Math.sin(angle) * (inner + span + 13);
        return (
          <text
            key={hour}
            x={tx}
            y={ty}
            text-anchor="middle"
            dominant-baseline="central"
            fill="var(--slide-muted)"
            font-size="13"
            font-weight="600"
            font-family="Rubik, Onest, sans-serif"
          >
            {String(hour).padStart(2, "0")}
          </text>
        );
      })}
      <text
        x={cx}
        y={cy - 6}
        text-anchor="middle"
        dominant-baseline="central"
        fill="var(--slide-ink)"
        font-size="24"
        font-weight="800"
        font-family="Rubik, Onest, sans-serif"
      >
        {`${String(peakHour).padStart(2, "0")}:00`}
      </text>
      <text
        x={cx}
        y={cy + 16}
        text-anchor="middle"
        dominant-baseline="central"
        fill="var(--slide-muted)"
        font-size="12"
        font-weight="600"
        font-family="Onest, sans-serif"
      >
        {counts[peakHour] ?? 0}
      </text>
    </svg>
  );
}

/* ---------- Thermal blob frame: the one graphic gesture per world ---------- */

/**
 * Wrapped 2026-style "topographic" edges: turbulence-displaced soft color
 * fields hugging the top and/or bottom edge, center of the frame stays dark
 * and clean for the type. Pure static SVG — no animation, no GL slot.
 */
interface BlobBandSpec {
  seed: number;
  /** [bright, deep, echo] colors of the field. */
  colors: [string, string, string];
  /** Center line of the band in viewBox units (near 0 = top, near 100 = bottom). */
  cy: number;
}

const BLOB_WORLDS: Record<
  string,
  { top?: BlobBandSpec; bottom?: BlobBandSpec }
> = {
  hours: {
    top: { seed: 7, colors: ["#F2B84B", "#3A2410", "#FFA98C"], cy: 4 },
  },
  riddle: {
    bottom: { seed: 11, colors: ["#F2B84B", "#6B2A3E", "#FFA98C"], cy: 96 },
  },
  mirror: {
    top: { seed: 5, colors: ["#F2B84B", "#3A2410", "#FFA98C"], cy: 3 },
    bottom: { seed: 9, colors: ["#FFA98C", "#5A1F2E", "#171310"], cy: 97 },
  },
  award: {
    top: { seed: 13, colors: ["#F2B84B", "#5A3A10", "#FFE9C9"], cy: 3 },
  },
  finale: {
    top: { seed: 3, colors: ["#F2B84B", "#4A2E10", "#FFA98C"], cy: 4 },
    bottom: { seed: 17, colors: ["#F2B84B", "#7A4A1C", "#F7EFE1"], cy: 97 },
  },
};

function BlobBand({
  id,
  edge,
  spec,
}: {
  id: string;
  edge: string;
  spec: BlobBandSpec;
}) {
  const { colors, cy } = spec;
  const [bright, deep, echo] = colors;
  const dir = cy < 50 ? -1 : 1;
  return (
    <g filter={`url(#blobf-${id}-${edge})`}>
      <ellipse
        cx="12"
        cy={cy + dir * 2}
        rx="30"
        ry="14"
        fill={deep}
        opacity="0.9"
      />
      <ellipse
        cx="46"
        cy={cy + dir * 4}
        rx="34"
        ry="16"
        fill={bright}
        opacity="0.82"
      />
      <ellipse
        cx="82"
        cy={cy + dir * 1}
        rx="30"
        ry="13"
        fill={echo}
        opacity="0.6"
      />
      <ellipse
        cx="64"
        cy={cy - dir * 6}
        rx="24"
        ry="10"
        fill={bright}
        opacity="0.45"
      />
    </g>
  );
}

/** Full-bleed SVG composition chosen per slide world. */
export function BackdropArt({ variant, id }: { variant: string; id: string }) {
  const world = BLOB_WORLDS[variant];
  if (!world) return null;
  const filterId = (edge: string) => `blobf-${id}-${edge}`;
  return (
    <svg
      class="slide-backdrop__art"
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <filter
          id={filterId("top")}
          x="-25%"
          y="-25%"
          width="150%"
          height="150%"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.014 0.034"
            numOctaves="2"
            seed={world.top?.seed ?? 1}
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="30"
            xChannelSelector="R"
            yChannelSelector="G"
          />
          <feGaussianBlur stdDeviation="1.1" />
        </filter>
        <filter
          id={filterId("bottom")}
          x="-25%"
          y="-25%"
          width="150%"
          height="150%"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.014 0.034"
            numOctaves="2"
            seed={world.bottom?.seed ?? 2}
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="30"
            xChannelSelector="R"
            yChannelSelector="G"
          />
          <feGaussianBlur stdDeviation="1.1" />
        </filter>
      </defs>
      {world.top ? <BlobBand id={id} edge="top" spec={world.top} /> : null}
      {world.bottom ? (
        <BlobBand id={id} edge="bottom" spec={world.bottom} />
      ) : null}
    </svg>
  );
}
