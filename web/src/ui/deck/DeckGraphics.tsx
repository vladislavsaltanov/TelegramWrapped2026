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

/** Iridescent silk ribbon like Wrapped 2026 share cards — pure SVG linear gradients. */
export function FoilSilkBand({
  id,
  className = "foil-silk-band",
}: {
  id: string;
  className?: string;
}) {
  const g0 = `${id}-s0`;
  const g1 = `${id}-s1`;
  const g2 = `${id}-s2`;
  const g3 = `${id}-s3`;
  return (
    <svg
      class={className}
      viewBox="0 0 600 150"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={g0} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FF8FB8" />
          <stop offset="24%" stop-color="#C9A7FF" />
          <stop offset="48%" stop-color="#8CE8FF" />
          <stop offset="72%" stop-color="#D5FA69" />
          <stop offset="100%" stop-color="#FFB59E" />
        </linearGradient>
        <linearGradient id={g1} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stop-color="#5B3BFF" />
          <stop offset="30%" stop-color="#E69BFF" />
          <stop offset="55%" stop-color="#FFF7E8" />
          <stop offset="78%" stop-color="#9BF5C8" />
          <stop offset="100%" stop-color="#4EC9FF" />
        </linearGradient>
        <linearGradient id={g2} x1="0" y1="0" x2="0.85" y2="1">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.92" />
          <stop offset="45%" stop-color="#D5FA69" stop-opacity="0.8" />
          <stop offset="100%" stop-color="#6D4AFF" stop-opacity="0.9" />
        </linearGradient>
        <linearGradient id={g3} x1="0" y1="0.2" x2="1" y2="0.8">
          <stop offset="0%" stop-color="#FF5E9C" />
          <stop offset="35%" stop-color="#9D7BFF" />
          <stop offset="65%" stop-color="#7FF0FF" />
          <stop offset="100%" stop-color="#C8FF5E" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="600" height="150" fill="#1A162B" />
      <path
        d="M-30 18 C 80 -24, 150 96, 260 46 C 370 -4, 430 112, 640 24 L640 86 C 450 164, 360 46, 250 102 C 140 156, 60 42, -30 98 Z"
        fill={`url(#${g0})`}
      />
      <path
        d="M-30 58 C 95 130, 175 6, 295 66 C 405 122, 490 14, 640 92 L640 128 C 500 64, 410 166, 286 110 C 170 56, 95 172, -30 112 Z"
        fill={`url(#${g1})`}
      />
      <path
        d="M-30 2 C 110 62, 210 -10, 340 34 C 460 74, 540 6, 640 44 L640 62 C 530 32, 455 102, 330 56 C 210 12, 110 88, -30 28 Z"
        fill={`url(#${g2})`}
        opacity="0.88"
      />
      <path
        d="M-20 96 C 100 160, 220 52, 350 118 C 470 178, 560 78, 640 118 L640 152 L-20 152 Z"
        fill={`url(#${g3})`}
        opacity="0.95"
      />
      <path
        d="M-20 36 C 110 94, 220 14, 350 74 C 460 124, 540 48, 640 86"
        fill="none"
        stroke="#FFFFFF"
        stroke-opacity="0.72"
        stroke-width="2.5"
      />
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

/** Paints a pearlescent holographic foil sheet onto a canvas (hook-free ref callback). */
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

  const base = ctx.createLinearGradient(0, 0, w * 0.9, h);
  const stops: Array<[number, string]> = [
    [0, "#F6D7FF"],
    [0.16, "#C8B5FF"],
    [0.32, "#8FDFFF"],
    [0.48, "#BFF5B1"],
    [0.64, "#F6F2B0"],
    [0.82, "#FFB6B2"],
    [1, "#C9A7FF"],
  ];
  for (const [offset, color] of stops) base.addColorStop(offset, color);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Deep lavender-indigo depth band in lower half (like ref_07 trading card).
  const depth = ctx.createLinearGradient(0, h * 0.28, 0, h);
  depth.addColorStop(0, "rgba(94, 62, 196, 0)");
  depth.addColorStop(0.45, "rgba(88, 56, 186, 0.38)");
  depth.addColorStop(1, "rgba(38, 22, 96, 0.72)");
  ctx.fillStyle = depth;
  ctx.fillRect(0, 0, w, h);

  // Diagonal glossy specular folds.
  ctx.save();
  for (let i = 0; i < 9; i += 1) {
    const offset = (i / 9) * w * 1.8 - w * 0.6;
    const band = ctx.createLinearGradient(offset, 0, offset + w * 0.28, h);
    band.addColorStop(0, "rgba(255,255,255,0)");
    band.addColorStop(
      0.5,
      i % 2 === 0 ? "rgba(255,255,255,0.28)" : "rgba(255,190,240,0.16)",
    );
    band.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();

  // Deterministic micro glitter.
  let seed = 20261231;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 180; i += 1) {
    const x = rand() * w;
    const y = rand() * h;
    const r = (0.6 + rand() * 1.4) * dpr;
    ctx.fillStyle =
      i % 3 === 0 ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.26)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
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
  id,
  label,
}: {
  words: ReadonlyArray<{ w: string; c: number }>;
  id: string;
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
      <defs>
        <linearGradient id={`${id}-ray`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="var(--slide-accent2)" />
          <stop offset="100%" stop-color="var(--slide-accent)" />
        </linearGradient>
      </defs>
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
            stroke={isPeak ? "var(--slide-accent3)" : `url(#${id}-ray)`}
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
