import type { ComponentChildren } from "preact";
import { getPrefersReducedMotion } from "./useReducedMotion.ts";

export interface ReflectiveCardProps {
  children: ComponentChildren;
  class?: string;
}

/** React Bits Reflective Card: subtle cursor-tracking surface reflection (hook-free). */
export function ReflectiveCard({ children, class: cls }: ReflectiveCardProps) {
  const onMove = (event: PointerEvent) => {
    if (getPrefersReducedMotion() || event.pointerType === "touch") return;
    const el = event.currentTarget as HTMLDivElement | null;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--rc-x", `${event.clientX - rect.left}px`);
    el.style.setProperty("--rc-y", `${event.clientY - rect.top}px`);
    el.style.setProperty("--rc-hover", "1");
  };

  const onLeave = (event: PointerEvent) => {
    const el = event.currentTarget as HTMLDivElement | null;
    el?.style.setProperty("--rc-hover", "0");
  };

  return (
    <div
      class={cls ? `reflective-card ${cls}` : "reflective-card"}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      {children}
    </div>
  );
}

export interface TiltedCardProps {
  children: ComponentChildren;
  maxTilt?: number;
  class?: string;
}

/** React Bits Tilted Card: restrained physical tilt on pointer hover (hook-free). */
export function TiltedCard({
  children,
  maxTilt = 4.5,
  class: cls,
}: TiltedCardProps) {
  const onMove = (event: PointerEvent) => {
    if (getPrefersReducedMotion() || event.pointerType === "touch") return;
    const el = event.currentTarget as HTMLDivElement | null;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (event.clientX - rect.left) / rect.width;
    const ny = (event.clientY - rect.top) / rect.height;
    el.style.setProperty(
      "--tc-rx",
      `${((0.5 - ny) * maxTilt * 2).toFixed(2)}deg`,
    );
    el.style.setProperty(
      "--tc-ry",
      `${((nx - 0.5) * maxTilt * 2).toFixed(2)}deg`,
    );
  };

  const onLeave = (event: PointerEvent) => {
    const el = event.currentTarget as HTMLDivElement | null;
    if (!el) return;
    el.style.setProperty("--tc-rx", "0deg");
    el.style.setProperty("--tc-ry", "0deg");
  };

  return (
    <div
      class={cls ? `tilted-card ${cls}` : "tilted-card"}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      {children}
    </div>
  );
}

export interface StarBorderProps {
  children: ComponentChildren;
  active?: boolean;
  pill?: boolean;
  class?: string;
}

/** React Bits Star Border: orbital rim highlight reserved for one focal action. */
export function StarBorder({
  children,
  active = true,
  pill = false,
  class: cls,
}: StarBorderProps) {
  const classes = ["star-border", pill ? "star-border--pill" : "", cls ?? ""]
    .filter(Boolean)
    .join(" ");

  return (
    <div class={classes}>
      {active ? <div class="star-border__beam" aria-hidden="true" /> : null}
      <div class="star-border__inner">{children}</div>
    </div>
  );
}

export interface CardStackProps<T> {
  items: readonly T[];
  index: number;
  renderItem: (item: T, index: number) => ComponentChildren;
  class?: string;
}

/** React Bits Stack: layered physical card stack with depth ghosts behind active card. */
export function CardStack<T>({
  items,
  index,
  renderItem,
  class: cls,
}: CardStackProps<T>) {
  if (items.length === 0) return null;
  const safeIndex = Math.max(0, Math.min(items.length - 1, index));
  const current = items[safeIndex];
  if (current === undefined) return null;

  return (
    <div class={cls ? `fx-stack ${cls}` : "fx-stack"}>
      <div class="fx-stack__deck">
        {items.length > 2 ? (
          <div class="fx-stack__ghost fx-stack__ghost--2" aria-hidden="true" />
        ) : null}
        {items.length > 1 ? (
          <div class="fx-stack__ghost fx-stack__ghost--1" aria-hidden="true" />
        ) : null}
        <div class="fx-stack__front fx-stack__layer" key={safeIndex}>
          {renderItem(current, safeIndex)}
        </div>
      </div>
    </div>
  );
}
