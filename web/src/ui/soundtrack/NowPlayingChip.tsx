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
          <span aria-hidden="true">
            {paused ? <IconPlay /> : <IconPause />}
          </span>
        </button>
        {!isDefaultMode && onNext && (
          <button
            type="button"
            class="soundtrack-chip-button"
            aria-label={texts.next}
            disabled={nextDisabled}
            onClick={onNext}
          >
            <IconNext />
          </button>
        )}
        <button
          type="button"
          class="soundtrack-chip-button"
          aria-label={snapshot.muted ? texts.unmute : texts.mute}
          aria-pressed={snapshot.muted}
          onClick={onToggleMute}
        >
          <IconSpeaker muted={snapshot.muted} />
        </button>
      </div>
    </section>
  );
}

/* Плоские глифы без эмодзи: тот же язык линий, что у кнопок плеера. */
function IconPlay() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path d="M4.5 2.5v11l9-5.5z" fill="currentColor" />
    </svg>
  );
}

function IconPause() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path d="M4 3h3.2v10H4zM8.8 3H12v10H8.8z" fill="currentColor" />
    </svg>
  );
}

function IconNext() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path d="M3 3v10l7.5-5zM11.6 3h2v10h-2z" fill="currentColor" />
    </svg>
  );
}

function IconSpeaker({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M2.5 6H5l4-3v10L5 10H2.5z" fill="currentColor" />
      {muted ? (
        <path
          d="M11 6l3.5 4M14.5 6L11 10"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
        />
      ) : (
        <path
          d="M11 5.3c1.5 1.5 1.5 3.9 0 5.4M12.8 3.6c2.4 2.4 2.4 6.4 0 8.8"
          fill="none"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
        />
      )}
    </svg>
  );
}
