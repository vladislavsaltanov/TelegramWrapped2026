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
        <rect x="0" y="0" width="600" height="150" fill="#1B1440" />
        <polygon points="0,150 600,10 600,54 0,150" fill="#7CF5E4" />
        <polygon points="0,150 600,58 600,96 0,150" fill="#D4F651" />
        <polygon points="0,150 600,100 600,132 0,150" fill="#FFE08A" />
        <polygon points="0,150 600,136 600,150 0,150" fill="#FF8FB8" />
        <rect x="0" y="0" width="600" height="6" fill="#7CF5E4" />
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

  // Holographic card face (owner ref_08): butter -> periwinkle -> violet -> mint.
  if (typeof ctx.createLinearGradient === "function") {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#FFE08A");
    grad.addColorStop(0.3, "#8F7BFF");
    grad.addColorStop(0.58, "#5B45E0");
    grad.addColorStop(0.82, "#7C6BFF");
    grad.addColorStop(1, "#9FE8C8");
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = "#5B45E0";
  }
  ctx.fillRect(0, 0, w, h);

  // Light grain dust.
  let state = 1337;
  const rnd = () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  for (let i = 0; i < 90; i += 1) {
    const r = 0.4 + rnd() * 0.9;
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, r * dpr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Four-point sparkles (ref_08 card corners).
  const star = (x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.closePath();
    ctx.fill();
  };
  star(w - 16 * u, 18 * u, 5 * u, "#FFFFFF");
  star(w - 26 * u, 34 * u, 2.6 * u, "#FFE08A");
  star(16 * u, h - 22 * u, 4 * u, "#FFFFFF");
  star(26 * u, h - 36 * u, 2.2 * u, "#D4F651");

  // Bright rim (butter top-left -> mint bottom-right feel via two strokes).
  ctx.lineWidth = 2 * dpr;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
  ctx.strokeRect(1, 1, w - 2, h - 2);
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

/* ---------- Rainbow aurora blobs (owner refs ref_01/ref_07): big organic glow clouds ---------- */

interface AuroraBlob {
  cx: number;
  cy: number;
  s: number;
  seed: number;
}

const AURORA_WORLDS: Record<string, AuroraBlob[]> = {
  prologue: [
    { cx: 16, cy: 1, s: 1.3, seed: 3 },
    { cx: 88, cy: 100, s: 0.8, seed: 7 },
  ],
  hours: [{ cx: 84, cy: 2, s: 1.0, seed: 5 }],
  riddle: [
    { cx: 84, cy: 1, s: 1.15, seed: 11 },
    { cx: 8, cy: 100, s: 0.75, seed: 13 },
  ],
  mirror: [
    { cx: 14, cy: 1, s: 1.25, seed: 17 },
    { cx: 90, cy: 100, s: 0.75, seed: 19 },
  ],
  award: [{ cx: 12, cy: 2, s: 1.1, seed: 23 }],
  finale: [
    { cx: 18, cy: 1, s: 1.25, seed: 29 },
    { cx: 86, cy: 99, s: 0.85, seed: 31 },
  ],
};

function AuroraCloud({ id, index, blob }: { id: string; index: number; blob: AuroraBlob }) {
  const { cx, cy, s } = blob;
  return (
    <g filter={`url(#aur-${id}-${index})`} opacity="0.94">
      <ellipse cx={cx} cy={cy} rx={30 * s} ry={16 * s} fill="#5B3BFF" opacity="0.5" />
      <ellipse cx={cx - 8 * s} cy={cy + 2} rx={16 * s} ry={9 * s} fill="#7CF5E4" opacity="0.85" />
      <ellipse cx={cx + 10 * s} cy={cy + 3} rx={14 * s} ry={8 * s} fill="#FF4D8D" opacity="0.8" />
      <ellipse cx={cx - 2 * s} cy={cy + 6} rx={12 * s} ry={7 * s} fill="#FFB86B" opacity="0.85" />
      <ellipse cx={cx + 19 * s} cy={cy + 5} rx={10 * s} ry={6 * s} fill="#D4F651" opacity="0.75" />
      <ellipse cx={cx - 17 * s} cy={cy + 6} rx={10 * s} ry={5 * s} fill="#B5A7FF" opacity="0.8" />
    </g>
  );
}

/** Full-bleed SVG composition chosen per slide world. */
export function BackdropArt({
  variant,
  id,
}: {
  variant: string;
  id: string;
}) {
  const blobs = AURORA_WORLDS[variant];
  if (!blobs) return null;
  return (
    <svg
      class="slide-backdrop__art"
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {blobs.map((blob, index) => (
          <filter
            key={`f-${blob.seed}`}
            id={`aur-${id}-${index}`}
            x="-40%"
            y="-60%"
            width="180%"
            height="220%"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.012 0.04"
              numOctaves="2"
              seed={blob.seed}
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="26"
              xChannelSelector="R"
              yChannelSelector="G"
            />
            <feGaussianBlur stdDeviation="3.1" />
          </filter>
        ))}
      </defs>
      {blobs.map((blob, index) => (
        <AuroraCloud key={`b-${blob.seed}`} id={id} index={index} blob={blob} />
      ))}
    </svg>
  );
}
