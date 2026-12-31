import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { LazyBit } from "./LazyBit.tsx";
import { useReducedMotion } from "./useReducedMotion.ts";

const loadSplitFlap = () =>
  import("../reactbits/SplitFlapText/SplitFlapText.tsx");
const loadGradientText = () =>
  import("../reactbits/GradientText/GradientText.tsx");
const loadClickSpark = () => import("../reactbits/ClickSpark/ClickSpark.tsx");
const loadBorderGlow = () => import("../reactbits/BorderGlow/BorderGlow.tsx");
const loadSpotlightCard = () =>
  import("../reactbits/SpotlightCard/SpotlightCard.tsx");

export interface BlurTextProps {
  text: string;
  as?: "h1" | "h2" | "h3" | "p" | "span";
  delayMs?: number;
  stepMs?: number;
  class?: string;
}

/**
 * Spotify Wrapped 2026 (Vucko) inspired liquid optical blur word-by-word reveal.
 * Zero external deps and 100% pure-Node-safe for VNode unit tests.
 */
export function BlurText({
  text,
  as: Tag = "span",
  class: cls,
}: BlurTextProps) {
  const words = text.split(" ");
  return (
    <Tag class={cls ? `fx-blur-text ${cls}` : "fx-blur-text"}>
      {words.map((word, idx) => (
        // Stagger comes from an index class, never an inline style: the CSP has
        // no style-src, so a style attribute is dropped and every word would
        // reveal at once.
        <span
          key={`${word}-${idx}`}
          class={`fx-blur-text__word fx-blur-text__word--${Math.min(idx, 11)}`}
        >
          {word}
          {idx < words.length - 1 ? "\u00A0" : ""}
        </span>
      ))}
    </Tag>
  );
}

const DECRYPT_CHARS = "АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ0123456789✦·";

export interface DecryptedTextProps {
  text: string;
  delayMs?: number;
  class?: string;
}

/**
 * React Bits DecryptedText mechanics (sequential Cyrillic/Latin character lock-in).
 * Pure-Node-safe: returns final text immediately in SSR/Node unit tests.
 */
export function DecryptedText({
  text,
  delayMs = 260,
  class: cls,
}: DecryptedTextProps) {
  if (typeof window === "undefined") {
    return <span class={cls}>{text}</span>;
  }
  const reduced = useReducedMotion();
  const [rendered, setRendered] = useState(reduced ? text : text);

  useEffect(() => {
    if (reduced || !text) {
      setRendered(text);
      return;
    }
    const chars = Array.from(text);
    let step = 0;
    let intervalId = 0;
    const startTimer = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        step += 1;
        const revealedCount = Math.floor(step * 1.4);
        if (revealedCount >= chars.length) {
          setRendered(text);
          window.clearInterval(intervalId);
          return;
        }
        const next = chars
          .map((ch, idx) => {
            if (
              idx < revealedCount ||
              ch === " " ||
              ch === "«" ||
              ch === "»" ||
              ch === "?" ||
              ch === "—"
            ) {
              return ch;
            }
            const pick = (idx * 13 + step * 7) % DECRYPT_CHARS.length;
            return DECRYPT_CHARS[pick] ?? ch;
          })
          .join("");
        setRendered(next);
      }, 34);
    }, delayMs);

    return () => {
      window.clearTimeout(startTimer);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [text, delayMs, reduced]);

  return (
    <span class={cls ? `fx-decrypted ${cls}` : "fx-decrypted"}>{rendered}</span>
  );
}

export interface SplitFlapBadgeProps {
  text: string;
  fontSize?: number;
  class?: string;
}

const CYRILLIC_FLAP_CHARSET =
  "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЭЮЯABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.·- ";

/** Official React Bits SplitFlapText mechanical flip-board badge (lazy-loaded). */
export function SplitFlapBadge({
  text,
  fontSize = 15,
  class: cls,
}: SplitFlapBadgeProps) {
  const clean = text.trim().toUpperCase();
  const fallback = (
    <span class={cls ? `fx-flap-fallback ${cls}` : "fx-flap-fallback"}>
      {clean}
    </span>
  );
  return (
    <span class={cls ? `fx-flap-wrap ${cls}` : "fx-flap-wrap"}>
      <LazyBit
        loader={loadSplitFlap}
        fallback={fallback}
        props={{
          text: clean,
          padTo: clean.length,
          align: "center" as const,
          charset: CYRILLIC_FLAP_CHARSET,
          flipDuration: 0.1,
          stagger: 0.032,
          flipsPerChar: 4,
          tileColor: "#24212d",
          textColor: "#f6f2eb",
          tileRadius: 5,
          gap: 3,
          fontSize,
          loop: false,
          intro: true,
          glare: 0.35,
          depth: 0.7,
        }}
      />
    </span>
  );
}

export interface GradientDisplayProps {
  children: ComponentChildren;
  colors?: string[];
  class?: string;
}

/** Official React Bits GradientText in soft Christmas tones (lazy-loaded). */
export function GradientDisplay({
  children,
  colors = ["#79c98f", "#f3a664", "#e57b76", "#93d3f4"],
  class: cls,
}: GradientDisplayProps) {
  return (
    <LazyBit
      loader={loadGradientText}
      fallback={<span class={cls}>{children}</span>}
      props={{
        colors,
        animationSpeed: 6,
        glow: 0.28,
        yoyo: true,
        className: cls ?? "",
        children,
      }}
    />
  );
}

export interface ClickSparkLayerProps {
  children: ComponentChildren;
  class?: string;
}

/** Official React Bits ClickSpark emitting subtle soft Christmas sparks on interaction. */
export function ClickSparkLayer({
  children,
  class: cls,
}: ClickSparkLayerProps) {
  return (
    <LazyBit
      loader={loadClickSpark}
      fallback={<div class={cls}>{children}</div>}
      props={{
        sparkColor: ["#f3a664", "#e57b76", "#79c98f", "#93d3f4"],
        sparkSize: 10,
        sparkRadius: 22,
        sparkCount: 8,
        duration: 420,
        glow: 0.45,
        className: cls ?? "",
        children,
      }}
    />
  );
}

export interface DepthSpotlightProps {
  children: ComponentChildren;
  spotlightColor?: string;
  class?: string;
}

/** Official React Bits SpotlightCard for elevated, light-reactive 3D depth surfaces. */
export function DepthSpotlight({
  children,
  spotlightColor = "rgba(243, 166, 100, 0.16)",
  class: cls,
}: DepthSpotlightProps) {
  const fallback = (
    <div class={cls ? `depth-card ${cls}` : "depth-card"}>{children}</div>
  );
  return (
    <LazyBit
      loader={loadSpotlightCard}
      fallback={fallback}
      props={{
        spotlightColor,
        intensity: 0.85,
        spotlightSize: 280,
        borderGlow: 0.55,
        grain: 0.15,
        theme: "dark" as const,
        className: cls ? `depth-card ${cls}` : "depth-card",
        children,
      }}
    />
  );
}

export interface GlowFrameProps {
  children: ComponentChildren;
  colors?: string[];
  class?: string;
}

/** Official React Bits BorderGlow luminous 3D frame for hero collectible cards. */
export function GlowFrame({
  children,
  colors = ["#79c98f", "#f3a664", "#e57b76", "#93d3f4"],
  class: cls,
}: GlowFrameProps) {
  const fallback = <div class={cls}>{children}</div>;
  return (
    <LazyBit
      loader={loadBorderGlow}
      fallback={fallback}
      props={{
        colors,
        backgroundColor: "rgba(24, 22, 29, 0.82)",
        borderRadius: 26,
        glowRadius: 34,
        glowIntensity: 0.85,
        fillOpacity: 0.22,
        animated: true,
        className: cls ? `glow-frame ${cls}` : "glow-frame",
        children,
      }}
    />
  );
}

export interface BeatProps {
  /** Beat order 0..5 for staged Spotify Wrapped 2026 choreographed reveal. */
  order: 0 | 1 | 2 | 3 | 4 | 5;
  children: ComponentChildren;
  class?: string;
}

/** Staged choreographed entrance beat: smooth blur-clear + vertical rise + scale. */
export function Beat({ order, children, class: cls }: BeatProps) {
  return (
    <div
      class={
        cls ? `fx-beat fx-beat--${order} ${cls}` : `fx-beat fx-beat--${order}`
      }
    >
      {children}
    </div>
  );
}
