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

/* ---------- Wrapped 2026 backdrop devices (owner device screenshots) ---------- */

/** Concentric sound-wave ripple worlds: prologue, chapters, riddle, finale. */
const RIPPLE_WORLDS = new Set([
  "prologue",
  "chapter-violet",
  "chapter-coral",
  "chapter-lime",
  "riddle",
  "finale",
]);

/** Aurora cloud worlds: card screens (violet) and hours (thermal). */
interface AuroraBlob {
  cx: number;
  cy: number;
  s: number;
  seed: number;
}

const AURORA_WORLDS: Record<
  string,
  { kind: "violet" | "thermal"; blobs: AuroraBlob[] }
> = {
  mirror: {
    kind: "violet",
    blobs: [
      { cx: 12, cy: 2, s: 1.1, seed: 17 },
      { cx: 88, cy: 100, s: 0.7, seed: 19 },
    ],
  },
  award: {
    kind: "violet",
    blobs: [{ cx: 14, cy: 2, s: 1.0, seed: 23 }],
  },
  "top-author": {
    kind: "violet",
    blobs: [{ cx: 12, cy: 2, s: 1.0, seed: 23 }],
  },
  typo: {
    kind: "violet",
    blobs: [{ cx: 86, cy: 2, s: 1.0, seed: 27 }],
  },
  hours: {
    kind: "thermal",
    blobs: [{ cx: 84, cy: 2, s: 1.0, seed: 5 }],
  },
};

/** Sound-wave ripples: nested ellipses centered mid-frame — only the top and
 * bottom arcs enter the viewport (clean dark center), lime cores in violet glow.
 * Under preserveAspectRatio=slice on a 360x800 frame one unit = 8px, so the
 * visible x window is 27.5..72.5. */
function RipplesArt({ id }: { id: string }) {
  const rings = [0, 1, 2, 3].map((k) => ({
    ry: 32 + k * 6,
    rx: (32 + k * 6) * 2.1,
    op: 0.42 + k * 0.19,
    hot: k >= 2,
  }));
  const edge = (edgeId: string) => (
    <g filter={`url(#rip-${id}-${edgeId})`}>
      {rings.map((r, i) => (
        <ellipse
          key={`g-${i}`}
          cx="50"
          cy="50"
          rx={r.rx + 1.1}
          ry={r.ry + 1.1}
          fill="none"
          stroke="#6C5CFF"
          stroke-width={2.2}
          opacity={Math.min(0.7, r.op * 0.55)}
        />
      ))}
      {rings.map((r, i) => (
        <ellipse
          key={`c-${i}`}
          cx="50"
          cy="50"
          rx={r.rx}
          ry={r.ry}
          fill="none"
          stroke={r.hot ? "#E9FFD0" : "#B6F04B"}
          stroke-width={1.3}
          opacity={Math.min(1, r.op)}
        />
      ))}
    </g>
  );
  return (
    <svg
      class="slide-backdrop__art"
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {[
          { key: "a", seed: 4 },
          { key: "b", seed: 9 },
        ].map(({ key, seed }) => (
          <filter
            key={key}
            id={`rip-${id}-${key}`}
            x="-30%"
            y="-30%"
            width="160%"
            height="160%"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.02 0.05"
              numOctaves="2"
              seed={seed}
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="3.2"
              xChannelSelector="R"
              yChannelSelector="G"
            />
            <feGaussianBlur stdDeviation="0.5" />
          </filter>
        ))}
      </defs>
      {edge("a")}
      <g transform="translate(0 100) scale(1 -1)">{edge("b")}</g>
    </svg>
  );
}

function AuroraCloud({
  id,
  index,
  kind,
  blob,
}: {
  id: string;
  index: number;
  kind: "violet" | "thermal";
  blob: AuroraBlob;
}) {
  const { cx, cy, s } = blob;
  const thermal = kind === "thermal";
  const outer = thermal ? "#4D5BFF" : "#4B32D8";
  const mid = thermal ? "#4DE8E8" : "#7B5CFF";
  const inner = thermal ? "#8FE04A" : "#8B7BFF";
  const hot = thermal ? "#D4F651" : "#B5A7FF";
  const rim = thermal ? "#FF4D3D" : "#5B45FF";
  const warm = thermal ? "#FF9A3D" : "#9B8CFF";
  return (
    <g filter={`url(#aur-${id}-${index})`} opacity="0.95">
      <ellipse
        cx={cx + 6 * s}
        cy={cy - 2 * s}
        rx={30 * s}
        ry={15 * s}
        fill={rim}
        opacity="0.75"
      />
      <ellipse
        cx={cx - 9 * s}
        cy={cy + 1 * s}
        rx={20 * s}
        ry={11 * s}
        fill={outer}
        opacity="0.55"
      />
      <ellipse
        cx={cx - 4 * s}
        cy={cy + 2 * s}
        rx={19 * s}
        ry={10 * s}
        fill={mid}
        opacity="0.85"
      />
      <ellipse
        cx={cx + 8 * s}
        cy={cy + 3 * s}
        rx={13 * s}
        ry={7 * s}
        fill={warm}
        opacity="0.7"
      />
      <ellipse
        cx={cx + 1 * s}
        cy={cy + 4 * s}
        rx={14 * s}
        ry={8 * s}
        fill={inner}
        opacity="0.85"
      />
      <ellipse
        cx={cx - 2 * s}
        cy={cy + 5 * s}
        rx={9 * s}
        ry={5 * s}
        fill={hot}
        opacity="0.9"
      />
      <ellipse
        cx={cx + 2 * s}
        cy={cy + 6 * s}
        rx={4.5 * s}
        ry={2.6 * s}
        fill="#FFFFFF"
        opacity="0.85"
      />
    </g>
  );
}

/** Full-bleed SVG composition chosen per slide world. */
export function BackdropArt({ variant, id }: { variant: string; id: string }) {
  if (RIPPLE_WORLDS.has(variant)) {
    return <RipplesArt id={id} />;
  }
  const world = AURORA_WORLDS[variant];
  if (!world) return null;
  return (
    <svg
      class="slide-backdrop__art"
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {world.blobs.map((blob, index) => (
          <filter
            key={`f-${blob.seed}`}
            id={`aur-${id}-${index}`}
            x="-45%"
            y="-70%"
            width="190%"
            height="240%"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.014 0.045"
              numOctaves="2"
              seed={blob.seed}
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="24"
              xChannelSelector="R"
              yChannelSelector="G"
            />
            <feGaussianBlur stdDeviation="3.4" />
          </filter>
        ))}
      </defs>
      {world.blobs.map((blob, index) => (
        <AuroraCloud
          key={`b-${blob.seed}`}
          id={id}
          index={index}
          kind={world.kind}
          blob={blob}
        />
      ))}
    </svg>
  );
}
