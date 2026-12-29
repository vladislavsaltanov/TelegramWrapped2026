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

/* ---------- Minimal backdrop art: ONE graphic gesture per world ---------- */

/** Full-bleed SVG composition chosen per slide world. */
export function BackdropArt({ variant, id }: { variant: string; id: string }) {
  const common = {
    class: "slide-backdrop__art",
    viewBox: "0 0 100 100",
    preserveAspectRatio: "xMidYMid slice",
    "aria-hidden": true,
    focusable: "false",
  } as const;

  if (variant === "rings") {
    return (
      <svg {...common}>
        <g fill="none" stroke-width="1.4">
          <circle cx="88" cy="6" r="26" stroke="#F2B84B" />
          <circle cx="88" cy="6" r="38" stroke="#FFA98C" opacity="0.6" />
        </g>
        <circle cx="10" cy="90" r="9" fill="#A33420" opacity="0.9" />
      </svg>
    );
  }
  if (variant === "arcs") {
    return (
      <svg {...common}>
        <g fill="none" stroke-width="1.6">
          <path d="M -14 108 A 66 66 0 0 1 114 108" stroke="#F2B84B" />
        </g>
        <path
          d="M -14 115 A 76 76 0 0 1 114 115"
          stroke="#FFA98C"
          opacity="0.5"
          stroke-width="1.2"
          fill="none"
        />
      </svg>
    );
  }
  return null;
}
