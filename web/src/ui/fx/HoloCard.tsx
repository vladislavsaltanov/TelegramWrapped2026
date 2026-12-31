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
  const W = 504;
  const H = 704;
  const SPINE = 78;
  const PAD = 40;
  const bodyWidth = W - SPINE - PAD;

  // Text is drawn in a data-URI SVG, so only self-hosted families that the page
  // already loaded can be used — hence the explicit fallbacks.
  const display = "Unbounded, 'Segoe UI', sans-serif";
  const condensed = "'Sofia Sans Extra Condensed', 'Segoe UI', sans-serif";
  const body = "Onest, 'Segoe UI', sans-serif";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#193326"/>
        <stop offset="52%" stop-color="#1b1d28"/>
        <stop offset="100%" stop-color="#3a1c20"/>
      </linearGradient>
      <linearGradient id="accent" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#79c98f"/>
        <stop offset="35%" stop-color="#f3a664"/>
        <stop offset="70%" stop-color="#e57b76"/>
        <stop offset="100%" stop-color="#93d3f4"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="26" fill="url(#bg)"/>
    <rect x="${W - SPINE}" y="0" width="${SPINE}" height="${H}" fill="#ffffff" opacity="0.06"/>
    <line x1="${W - SPINE}" y1="0" x2="${W - SPINE}" y2="${H}" stroke="#ffffff" stroke-opacity="0.18" stroke-width="2"/>
    <circle cx="${PAD + 150}" cy="252" r="138" fill="url(#accent)" opacity="0.16"/>
    <circle cx="${PAD + 150}" cy="252" r="104" fill="none" stroke="url(#accent)" stroke-width="3" opacity="0.6"/>
    <text x="${PAD}" y="84" fill="#79c98f" font-family="${condensed}" font-weight="800" font-size="22" letter-spacing="4">${escapeSvg(kicker.toUpperCase().slice(0, 22))}</text>
    <text x="${PAD + 150}" y="278" fill="#f6f2eb" font-family="${display}" font-weight="900" font-size="76" text-anchor="middle">2026</text>
    <line x1="${PAD}" y1="452" x2="${PAD + bodyWidth - 24}" y2="452" stroke="#f6f2eb" stroke-opacity="0.22" stroke-width="2"/>
    <text x="${PAD}" y="520" fill="#f6f2eb" font-family="${display}" font-weight="800" font-size="40">${escapeSvg(title.slice(0, 16))}</text>
    <text x="${PAD}" y="566" fill="#f3a664" font-family="${body}" font-weight="600" font-size="22">${escapeSvg(subtitle.slice(0, 26))}</text>
    <text x="${PAD}" y="648" fill="#f6f2eb" fill-opacity="0.5" font-family="${condensed}" font-weight="700" font-size="16" letter-spacing="3">TELEGRAM WRAPPED</text>
    <text x="${W - SPINE / 2}" y="${H / 2}" fill="#f6f2eb" font-family="${condensed}" font-weight="800" font-size="22" letter-spacing="5" text-anchor="middle" transform="rotate(90 ${W - SPINE / 2} ${H / 2})">2026 WRAPPED</text>
    <text x="${W - SPINE / 2}" y="${H - 96}" fill="#79c98f" font-family="${condensed}" font-weight="800" font-size="18" letter-spacing="4" text-anchor="middle" transform="rotate(90 ${W - SPINE / 2} ${H - 96})">${escapeSvg(badge.toUpperCase().slice(0, 10))}</text>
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
        // The shader clamps to 0..1, and the old values were pinned at the top:
        // the foil covered the card and the type stopped being readable.
        intensity: 0.36,
        edgeSparkle: 0.5,
        glare: 0.26,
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
export function HoloCard(props: HoloCardProps) {
  return <FoilCard {...props} />;
}

export function FoilCard({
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
    "foil-card",
    variant === "foil" ? "foil-card--foil" : "foil-card--dark",
    cls ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div class={classes} onPointerMove={onMove} onPointerLeave={onLeave}>
      <div class="foil-card__inner">
        <div class="foil-card__sheen" aria-hidden="true" />
        <div class="foil-card__body">
          <div class="foil-card__content">{children}</div>
          {spine ? (
            <div class="foil-card__spine" aria-hidden="true">
              <span>{spine}</span>
              {serial ? <span>{serial}</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
