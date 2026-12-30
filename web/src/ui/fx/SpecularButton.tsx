import type { ComponentChildren, ComponentProps } from "preact";
import { LazyBit } from "./LazyBit.tsx";
import { getPrefersReducedMotion } from "./useReducedMotion.ts";

const loadOfficialSpecular = () =>
  import("../reactbits/SpecularButton/SpecularButton.tsx");

export interface SpecularButtonProps
  extends Omit<ComponentProps<"button">, "class"> {
  variant?: "default" | "primary" | "ghost" | "icon";
  /** Enable the official React Bits WebGL2 optical rim shader (for hero/primary CTAs). */
  shader?: boolean;
  class?: string;
  children: ComponentChildren;
}

/**
 * SpecularButton: uses official React Bits WebGL2 SDF rim-light shader when `shader`
 * is enabled (lazy-loaded), and crisp hook-free CSS specular highlight everywhere else.
 */
export function SpecularButton({
  variant = "default",
  shader = false,
  class: cls,
  children,
  onPointerMove,
  onPointerEnter,
  onPointerLeave,
  type = "button",
  ...rest
}: SpecularButtonProps) {
  const handleMove = (event: PointerEvent) => {
    if (!getPrefersReducedMotion() && event.pointerType !== "touch") {
      const el = event.currentTarget as HTMLButtonElement | null;
      if (el) {
        const rect = el.getBoundingClientRect();
        el.style.setProperty("--sb-x", `${event.clientX - rect.left}px`);
        el.style.setProperty("--sb-y", `${event.clientY - rect.top}px`);
        el.style.setProperty("--sb-hover", "1");
      }
    }
    if (typeof onPointerMove === "function") {
      (onPointerMove as (e: PointerEvent) => void)(event);
    }
  };

  const handleEnter = (event: PointerEvent) => {
    if (!getPrefersReducedMotion() && event.pointerType !== "touch") {
      const el = event.currentTarget as HTMLButtonElement | null;
      el?.style.setProperty("--sb-hover", "1");
    }
    if (typeof onPointerEnter === "function") {
      (onPointerEnter as (e: PointerEvent) => void)(event);
    }
  };

  const handleLeave = (event: PointerEvent) => {
    const el = event.currentTarget as HTMLButtonElement | null;
    el?.style.setProperty("--sb-hover", "0");
    if (typeof onPointerLeave === "function") {
      (onPointerLeave as (e: PointerEvent) => void)(event);
    }
  };

  const classes = [
    "spec-btn",
    variant !== "default" ? `spec-btn--${variant}` : "",
    cls ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const fallbackBtn = (
    <button
      type={type}
      class={classes}
      onPointerMove={handleMove}
      onPointerEnter={handleEnter}
      onPointerLeave={handleLeave}
      {...rest}
    >
      {children}
    </button>
  );

  if (!shader) return fallbackBtn;

  const isPrimary = variant === "primary";
  return (
    <LazyBit
      loader={loadOfficialSpecular}
      fallback={fallbackBtn}
      props={{
        ...(rest as Record<string, unknown>),
        type: (type === "submit" || type === "reset" ? type : "button") as
          | "button"
          | "submit"
          | "reset",
        size: "sm" as const,
        radius: 999,
        tint: isPrimary ? "#79c98f" : "#f6f2eb",
        tintOpacity: isPrimary ? 0.92 : 0.08,
        blur: 10,
        textColor: isPrimary ? "#141318" : "#f6f2eb",
        lineColor: isPrimary ? "#f3a664" : "#93d3f4",
        baseColor: isPrimary ? "#2e6c49" : "#4b515c",
        intensity: 1,
        idleIntensity: 0.42,
        thickness: 1.35,
        glow: 0.95,
        followMouse: true,
        className: cls ? `rb-spec-btn ${cls}` : "rb-spec-btn",
        children,
      }}
    />
  );
}
