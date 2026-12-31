import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { useReducedMotion } from "./useReducedMotion.ts";

export interface StoryActItem {
  id: string;
  label: string;
  content: ComponentChildren;
}

export interface StoryActsProps {
  acts: readonly StoryActItem[];
  /** Auto-advance interval in ms when deck is playing (default 5500ms). */
  stepMs?: number;
  /** Pause auto-advance when deck is paused. */
  paused?: boolean;
  class?: string;
}

/**
 * Linear scene choreography: one idea per screen, the next one arrives on its
 * own. No tabs, no pills — the story reads forward the way a Wrapped does.
 * Pure-Node-safe: renders all acts flat during Node VNode unit tests.
 */
export function StoryActs({
  acts,
  stepMs = 5500,
  paused = false,
  class: cls,
}: StoryActsProps) {
  if (acts.length === 0) return null;

  if (typeof window === "undefined") {
    return (
      <div class={cls ? `story-acts ${cls}` : "story-acts"}>
        {acts.map((act) => (
          <div key={act.id} class="story-act is-active" data-act-id={act.id}>
            {act.content}
          </div>
        ))}
      </div>
    );
  }

  const reduced = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);

  const safeIndex = Math.min(activeIndex, acts.length - 1);

  useEffect(() => {
    if (
      acts.length <= 1 ||
      paused ||
      reduced ||
      stepMs <= 0 ||
      safeIndex >= acts.length - 1
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      setActiveIndex((prev) => Math.min(acts.length - 1, prev + 1));
    }, stepMs);
    return () => window.clearTimeout(timer);
  }, [acts.length, paused, reduced, stepMs, safeIndex]);

  return (
    <div class={cls ? `story-acts ${cls}` : "story-acts"}>
      <div class="story-acts__stage">
        {acts.map((act, idx) => {
          const active = idx === safeIndex;
          const past = idx < safeIndex;
          return (
            <div
              key={act.id}
              class={`story-act${active ? " is-active" : past ? " is-past" : " is-upcoming"}`}
              data-act-id={act.id}
              aria-hidden={!active}
            >
              {act.content}
            </div>
          );
        })}
      </div>

      {acts.length > 1 ? (
        <div class="story-acts__dots" aria-hidden="true">
          {acts.map((act, idx) => (
            <span
              key={act.id}
              class={`story-act-dot${idx === safeIndex ? " is-active" : idx < safeIndex ? " is-past" : ""}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
