import type { ComponentChildren } from "preact";
import { LazyBit } from "./LazyBit.tsx";
import { getPrefersReducedMotion } from "./useReducedMotion.ts";

const loadOfficialHoloCard = () => import("../reactbits/HoloCard/HoloCard.tsx");

function escapeSvg(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function buildCollectibleSvgUri(
  kicker: string,
  title: string,
  subtitle: string,
  badge: string,
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="504" height="704" viewBox="0 0 504 704">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#193326"/>
        <stop offset="50%" stop-color="#1e2230"/>
        <stop offset="100%" stop-color="#3c1e22"/>
      </linearGradient>
      <linearGradient id="accent" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#79c98f"/>
        <stop offset="35%" stop-color="#f3a664"/>
        <stop offset="70%" stop-color="#e57b76"/>
        <stop offset="100%" stop-color="#93d3f4"/>
      </linearGradient>
    </defs>
    <rect width="504" height="704" rx="28" fill="url(#bg)"/>
    <circle cx="252" cy="252" r="146" fill="url(#accent)" opacity="0.22"/>
    <circle cx="252" cy="252" r="112" fill="none" stroke="url(#accent)" stroke-width="3" opacity="0.72"/>
    <rect x="424" y="0" width="80" height="704" fill="#ffffff" opacity="0.08"/>
    <line x1="424" y1="0" x2="424" y2="704" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2"/>
    <text x="464" y="190" fill="#f4f1ea" font-family="sans-serif" font-weight="800" font-size="24" letter-spacing="4" text-anchor="middle" transform="rotate(90 464 190)">2026 WRAPPED</text>
    <text x="464" y="610" fill="#d4f073" font-family="sans-serif" font-weight="800" font-size="20" letter-spacing="3" text-anchor="middle" transform="rotate(90 464 610)">${escapeSvg(badge)}</text>
    <text x="44" y="92" fill="#d4f073" font-family="sans-serif" font-weight="700" font-size="20" letter-spacing="3">${escapeSvg(kicker.toUpperCase())}</text>
    <text x="212" y="274" fill="#f4f1ea" font-family="sans-serif" font-weight="900" font-size="84" text-anchor="middle">2026</text>
    <line x1="44" y1="454" x2="384" y2="454" stroke="#f4f1ea" stroke-opacity="0.24" stroke-width="2"/>
    <text x="44" y="514" fill="#f4f1ea" font-family="sans-serif" font-weight="800" font-size="36">${escapeSvg(title.slice(0, 22))}</text>
    <text x="44" y="564" fill="#f5bc62" font-family="sans-serif" font-weight="700" font-size="24">${escapeSvg(subtitle.slice(0, 28))}</text>
    <text x="44" y="646" fill="#f4f1ea" fill-opacity="0.55" font-family="sans-serif" font-weight="600" font-size="16" letter-spacing="2">TELEGRAM WRAPPED · COLLECTIBLE</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export interface HoloCollectibleProps {
  kicker: string;
  title: string;
  subtitle: string;
  badge?: string;
  preset?:
    | "bursts"
    | "stars"
    | "shards"
    | "cosmos"
    | "rainbow"
    | "swirl"
    | "glitter"
    | "gold";
  width?: number;
  class?: string;
}

/** Official React Bits WebGL2 HoloCard with real hexagonal glitter & foil prism shader. */
export function HoloCollectible({
  kicker,
  title,
  subtitle,
  badge = "#2026",
  preset = "shards",
  width = 230,
  class: cls,
}: HoloCollectibleProps) {
  const image = buildCollectibleSvgUri(kicker, title, subtitle, badge);
  return (
    <LazyBit
      loader={loadOfficialHoloCard}
      props={{
        image,
        alt: `${title} — ${subtitle}`,
        preset,
        intensity: 1.05,
        edgeSparkle: 1.1,
        glare: 0.9,
        foilColor: "#f5bc62",
        width,
        radius: 18,
        tiltMax: 16,
        idle: true,
        shadow: true,
        className: cls ?? "",
      }}
    />
  );
}

export interface HoloCardProps {
  children: ComponentChildren;
  /** "foil" renders bright iridescent trading-pack foil; "dark" renders matte charcoal + holo sheen. */
  variant?: "dark" | "foil";
  /** Optional vertical spine label like "2026 WRAPPED". */
  spine?: string;
  /** Optional index/serial tag at bottom of spine (e.g. "#01"). */
  serial?: string;
  maxTilt?: number;
  class?: string;
}

/**
 * React Bits Holo Card + Spotify Wrapped 2026 trading-card spine aesthetic.
 * Hook-free pointer tracking via event.currentTarget for zero overhead and pure VNode testability.
 */
export function HoloCard({
  children,
  variant = "dark",
  spine = "2026 WRAPPED",
  serial,
  maxTilt = 8,
  class: cls,
}: HoloCardProps) {
  const onMove = (event: PointerEvent) => {
    if (getPrefersReducedMotion() || event.pointerType === "touch") return;
    const el = event.currentTarget as HTMLDivElement | null;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (event.clientX - rect.left) / rect.width;
    const ny = (event.clientY - rect.top) / rect.height;
    const rx = ((0.5 - ny) * maxTilt * 2).toFixed(2);
    const ry = ((nx - 0.5) * maxTilt * 2).toFixed(2);
    el.style.setProperty("--hc-rx", `${rx}deg`);
    el.style.setProperty("--hc-ry", `${ry}deg`);
    el.style.setProperty("--hc-px", `${(nx * 100).toFixed(1)}%`);
    el.style.setProperty("--hc-py", `${(ny * 100).toFixed(1)}%`);
    el.style.setProperty("--hc-active", "1");
  };

  const onLeave = (event: PointerEvent) => {
    const el = event.currentTarget as HTMLDivElement | null;
    if (!el) return;
    el.style.setProperty("--hc-rx", "0deg");
    el.style.setProperty("--hc-ry", "0deg");
    el.style.setProperty("--hc-active", "0");
  };

  const classes = [
    "holo-card",
    variant === "foil" ? "holo-card--foil" : "holo-card--dark",
    cls ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div class={classes} onPointerMove={onMove} onPointerLeave={onLeave}>
      <div class="holo-card__inner">
        <div class="holo-card__sheen" aria-hidden="true" />
        <div class="holo-card__body">
          <div class="holo-card__content">{children}</div>
          {spine ? (
            <div class="holo-card__spine" aria-hidden="true">
              <span>{spine}</span>
              {serial ? <span>{serial}</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
