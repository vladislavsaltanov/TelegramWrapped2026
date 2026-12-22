import type { SoundtrackSnapshot } from "../../soundtrack/controller.ts";
import { soundtrackTexts } from "./soundtrackTexts.ts";
import "./soundtrack.css";

export interface NowPlayingChipProps {
  snapshot: SoundtrackSnapshot;
  onTogglePause: () => void;
  onNext?: (() => void) | undefined;
  onToggleMute: () => void;
  class?: string | undefined;
}

export function NowPlayingChip({
  snapshot,
  onTogglePause,
  onNext,
  onToggleMute,
  class: className,
}: NowPlayingChipProps) {
  const texts = soundtrackTexts.chip;
  const paused = snapshot.state === "paused";
  const canToggle =
    snapshot.state === "playing" ||
    snapshot.state === "default" ||
    snapshot.state === "paused";
  const isDefaultMode = snapshot.mode === "default";
  const track = snapshot.currentTrack;
  const failed = snapshot.state === "error";
  const title = failed
    ? texts.unavailable
    : track
      ? texts.trackLine(track.artist, track.title)
      : texts.defaultTrack;
  const percent = Math.round(Math.min(1, Math.max(0, snapshot.progress)) * 100);
  const nextDisabled = snapshot.segmentIndex >= snapshot.segmentCount - 1;
  const classes = ["soundtrack-chip"];
  if (isDefaultMode) classes.push("soundtrack-chip-default");
  if (paused) classes.push("soundtrack-chip-paused");
  if (className) classes.push(className);

  return (
    <section
      class={classes.join(" ")}
      aria-label={texts.region}
      data-nav-ignore="true"
    >
      <span class="soundtrack-eq" aria-hidden="true">
        <span class="soundtrack-eq-bar" />
        <span class="soundtrack-eq-bar" />
        <span class="soundtrack-eq-bar" />
      </span>
      <div class="soundtrack-chip-body">
        <p class="soundtrack-chip-title">{title}</p>
        <div
          class="soundtrack-progress"
          role="progressbar"
          aria-label={texts.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span
            class="soundtrack-progress-fill"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
      <div class="soundtrack-chip-controls">
        <button
          type="button"
          class="soundtrack-chip-button"
          aria-label={paused ? texts.resume : texts.pause}
          disabled={!canToggle}
          onClick={onTogglePause}
        >
          <span aria-hidden="true">{paused ? "▶" : "⏸"}</span>
        </button>
        {!isDefaultMode && onNext && (
          <button
            type="button"
            class="soundtrack-chip-button"
            aria-label={texts.next}
            disabled={nextDisabled}
            onClick={onNext}
          >
            <span aria-hidden="true">⏭</span>
          </button>
        )}
        <button
          type="button"
          class="soundtrack-chip-button"
          aria-label={snapshot.muted ? texts.unmute : texts.mute}
          aria-pressed={snapshot.muted}
          onClick={onToggleMute}
        >
          <span aria-hidden="true">{snapshot.muted ? "🔇" : "🔊"}</span>
        </button>
      </div>
    </section>
  );
}
