import { navigationTexts } from "./labels.ts";
import type { NavState } from "./machine.ts";

export interface CarouselAriaProps {
  role: "region";
  "aria-roledescription": string;
  "aria-label": string;
}

export interface SlideAriaProps {
  role: "group";
  "aria-roledescription": string;
  "aria-label": string;
}

export interface AnnouncerAriaProps {
  role: "status";
  "aria-live": "polite";
  "aria-atomic": "true";
}

export interface ProgressAriaProps {
  role: "progressbar";
  "aria-label": string;
  "aria-valuemin": number;
  "aria-valuemax": number;
  "aria-valuenow": number;
  "aria-valuetext": string;
}

export function carouselProps(
  label: string = navigationTexts.region,
): CarouselAriaProps {
  return {
    role: "region",
    "aria-roledescription": navigationTexts.carouselRole,
    "aria-label": label,
  };
}

export function slideProps(
  index: number,
  count: number,
  title?: string | null,
): SlideAriaProps {
  return {
    role: "group",
    "aria-roledescription": navigationTexts.slideRole,
    "aria-label": navigationTexts.slideOf(index + 1, count, title ?? null),
  };
}

export function announcerProps(): AnnouncerAriaProps {
  return {
    role: "status",
    "aria-live": "polite",
    "aria-atomic": "true",
  };
}

export function progressBarProps(
  state: Pick<NavState, "elapsedMs" | "durationMs">,
): ProgressAriaProps {
  const max = Math.max(1, state.durationMs);
  const now = Math.min(max, Math.max(0, Math.round(state.elapsedMs)));
  return {
    role: "progressbar",
    "aria-label": navigationTexts.progress,
    "aria-valuemin": 0,
    "aria-valuemax": max,
    "aria-valuenow": now,
    "aria-valuetext": navigationTexts.progressValue(
      Math.round(now / 1000),
      Math.round(max / 1000),
    ),
  };
}

export function slideAnnouncement(
  state: Pick<
    NavState,
    | "index"
    | "count"
    | "paused"
    | "finished"
    | "mode"
    | "riddlePhase"
    | "riddleRemainingMs"
  >,
  title?: string | null,
): string {
  const base = navigationTexts.slideOf(
    state.index + 1,
    state.count,
    title ?? null,
  );
  if (state.finished) return `${base}. ${navigationTexts.finished}.`;
  if (state.mode === "autoplay" && state.riddlePhase === "hidden") {
    const sec = Math.max(0, Math.ceil((state.riddleRemainingMs ?? 0) / 1000));
    return `${base}. ${navigationTexts.riddlePaused}. ${navigationTexts.riddleRevealIn(sec)}.`;
  }
  if (state.paused || state.mode === "explore") {
    return `${base}. ${navigationTexts.paused}.`;
  }
  return base;
}

export function pauseButtonLabel(
  state: Pick<
    NavState,
    "paused" | "finished" | "mode" | "riddlePhase" | "riddleRemainingMs"
  >,
): string {
  if (state.finished) return navigationTexts.finished;
  if (state.mode === "autoplay" && state.riddlePhase === "hidden") {
    const sec = Math.max(0, Math.ceil((state.riddleRemainingMs ?? 0) / 1000));
    return `${navigationTexts.riddlePaused}: ${navigationTexts.riddleRevealIn(sec)}`;
  }
  return state.paused ? navigationTexts.resume : navigationTexts.pause;
}
