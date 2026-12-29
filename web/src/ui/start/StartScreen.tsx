import type { ComponentChildren } from "preact";
import { lazy, Suspense } from "preact/compat";
import { useState } from "preact/hooks";
import { FoilSilkBand } from "../deck/DeckGraphics.tsx";
import StarBorder from "../effects/rb/StarBorder.tsx";
import TextPressure from "../effects/rb/TextPressure.tsx";
import { texts } from "../texts.ts";

const LazyGrainGradient = lazy(
  () => import("../effects/knowns/GrainGradient.tsx"),
);
const LazyLightTunnel = lazy(() => import("../effects/rb/LightTunnel.tsx"));

const STEP_ITEMS = [
  texts.processing.steps.read,
  texts.processing.steps.parse,
  texts.processing.steps.stats,
  texts.processing.steps.story,
  texts.processing.steps.deck,
] as const;

const HERO_GRAIN_COLORS = ["#191919", "#241A3D", "#B5A7FF", "#D4F651"] as const;

function processingStage(percent: number): number {
  if (percent < 18) return 0;
  if (percent < 42) return 1;
  if (percent < 62) return 2;
  if (percent < 86) return 3;
  return 4;
}

const BAR_WIDTHS = [
  2, 1, 3, 1, 2, 4, 1, 2, 1, 3, 2, 1, 4, 1, 1, 3, 2, 1, 2, 3, 1, 4, 2, 1, 3,
] as const;

function TicketBarcode() {
  let x = 0;
  const bars: { x: number; w: number }[] = [];
  for (const w of BAR_WIDTHS) {
    bars.push({ x, w });
    x += w + 2;
  }
  return (
    <svg viewBox={`0 0 ${x - 2} 28`} aria-hidden="true" focusable="false">
      {bars.map((bar, i) => (
        <rect
          key={`${bar.x}-${i}`}
          x={bar.x}
          y={0}
          width={bar.w}
          height={28}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

function StepMark({ state }: { state: "done" | "active" | "pending" }) {
  if (state === "done") {
    return (
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20 6 9 17l-5-5" vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }
  if (state === "active") {
    return (
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        aria-hidden="true"
        fill="currentColor"
      >
        <path d="M12 1.8c.6 5.7 4.5 9.6 10.2 10.2-5.7.6-9.6 4.5-10.2 10.2C11.4 16.5 7.5 12.6 1.8 12 7.5 11.4 11.4 7.5 12 1.8Z" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="12" cy="12" r="5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export interface StartScreenProps {
  onWatchDemo: (mode?: "group" | "dm") => void;
  onShowInstructions: () => void;
  onShowPhone?: () => void;
  onFile: (file: File) => void;
  inputRef: { current: HTMLInputElement | null };
  error?: string | null;
  restore?: ComponentChildren;
}

/** Start screen with local file upload and demo entry points. */
export function StartScreen({
  onWatchDemo,
  onShowInstructions,
  onShowPhone,
  onFile,
  inputRef,
  error,
  restore,
}: StartScreenProps) {
  const [dragging, setDragging] = useState(false);

  const acceptFile = (file: File | undefined | null) => {
    if (!file) return;
    onFile(file);
  };

  return (
    <main class="start-shell">
      <div class="start-art" aria-hidden="true" data-nav-ignore="true">
        <Suspense fallback={null}>
          <LazyGrainGradient
            preset="velvet"
            colors={HERO_GRAIN_COLORS}
            grain={0.12}
            speed={0.3}
            warp={1.35}
            angle={16}
            scale={1.12}
            loopDuration={24}
            interactive={false}
            staticGrain
          />
        </Suspense>
      </div>
      <div class="start-shade" aria-hidden="true" />

      <header class="start-top">
        <span class="start-brand-text">{texts.start.brand}</span>
        {onShowPhone ? (
          <button type="button" class="start-phone-btn" onClick={onShowPhone}>
            {texts.start.phone}
          </button>
        ) : null}
      </header>

      <div class="start-hero">
        <div class="start-copy">
          <div class="start-title-slot">
            <TextPressure
              text="Telegram Wrapped 2026"
              fontFamily="Rubik, Onest, sans-serif"
              textColor="#FFFFFF"
              pressureColor="#D4F651"
              width
              weight
              italic={false}
              alpha={false}
              flex={false}
              wrapWords
              stroke={false}
              scale={false}
              radius={0.5}
              smoothing={0.5}
              idle="wave"
              idleSpeed={0.65}
              clickRipple
              minFontSize={28}
              maxFontSize={88}
            />
          </div>
          <p class="start-lead">{texts.start.lead}</p>

          {restore}

          <div class="start-actions">
            <span class="start-star-slot">
              <StarBorder
                type="button"
                className="start-star-btn"
                color="#FFA494"
                trailColor="#2B3BFF"
                borderColor="rgba(181, 167, 255, 0.4)"
                backgroundColor="#D4F651"
                textColor="#131315"
                radius={0}
                thickness={1}
                stars={3}
                trailLength={0.24}
                duration={3.8}
                onClick={() => onWatchDemo()}
              >
                {texts.start.demo}
              </StarBorder>
            </span>
            <button
              type="button"
              class="btn-quiet btn-quiet--solid"
              onClick={() => onWatchDemo("dm")}
            >
              {texts.start.demoPersonal}
            </button>
            <button
              type="button"
              class="btn-quiet"
              onClick={onShowInstructions}
            >
              {texts.start.howTo}
            </button>
          </div>

          {error !== null && error !== undefined ? (
            <p class="error start-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <div class="start-ticket-col">
          <fieldset
            class={`dropzone${dragging ? " is-dragging" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              acceptFile(event.dataTransfer?.files?.[0]);
            }}
          >
            <legend class="sr-only">{texts.uploadLabel}</legend>
            <FoilSilkBand
              id="start-upload-silk"
              className="start-upload-silk"
            />
            <div class="dropzone-main">
              <span class="dropzone-barcode">
                <TicketBarcode />
                <span class="dropzone-year-tag">2026</span>
              </span>
              <span class="dropzone-title">
                {dragging ? texts.start.dropActive : texts.start.dropTitle}
              </span>
              <span class="dropzone-hint">{texts.start.dropHint}</span>
              <div class="dropzone-file-wrap">
                <input
                  ref={(el) => {
                    inputRef.current = el;
                  }}
                  class="upload-input"
                  type="file"
                  accept=".json,application/json"
                  aria-label={texts.uploadLabel}
                  onChange={(event) => {
                    const input = event.currentTarget;
                    const file = input.files?.[0];
                    acceptFile(file);
                    input.value = "";
                  }}
                />
              </div>
            </div>
            <div class="dropzone-stub">
              <button
                type="button"
                class="start-upload-btn"
                onClick={(event) => {
                  event.preventDefault();
                  inputRef.current?.click();
                }}
              >
                {texts.start.primary}
              </button>
              <p class="upload-hint">{texts.uploadHint}</p>
            </div>
          </fieldset>
        </div>
      </div>

      <footer class="start-colophon">
        <span>{texts.start.kicker}</span>
        <span class="start-colophon-rule" aria-hidden="true" />
        <span>2026</span>
      </footer>
    </main>
  );
}

export interface ProcessingScreenProps {
  percent: number;
  bytesRead?: number | null;
  totalBytes?: number | null;
  error?: string | null;
  choosing?: {
    chats: readonly {
      index: number;
      name?: string | null;
      id?: string | null;
    }[];
    selected: number;
    onSelect: (index: number) => void;
    onConfirm: () => void;
    chooseText: string;
    parseText: string;
    fallback: string;
  };
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 Б";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${Math.round(bytes)} Б`;
}

export function ProcessingScreen({
  percent,
  bytesRead,
  totalBytes,
  error,
  choosing,
}: ProcessingScreenProps) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  const stage = processingStage(safePercent);
  return (
    <main
      class={`flow-shell flow-shell--processing${choosing ? "" : " processing-live"}`}
    >
      {choosing ? (
        <section aria-label={choosing.chooseText}>
          <h1>{choosing.chooseText}</h1>
          <select
            value={choosing.selected}
            aria-label={choosing.chooseText}
            onChange={(event) =>
              choosing.onSelect(
                Number((event.currentTarget as HTMLSelectElement).value),
              )
            }
          >
            {choosing.chats.map((chat) => (
              <option key={chat.index} value={chat.index}>
                {chat.name ??
                  chat.id ??
                  `${choosing.fallback} ${chat.index + 1}`}
              </option>
            ))}
          </select>
          <button
            type="button"
            class="verify-confirm"
            onClick={choosing.onConfirm}
          >
            {choosing.parseText}
          </button>
        </section>
      ) : (
        <>
          <div class="processing-art" aria-hidden="true" data-nav-ignore="true">
            <Suspense fallback={null}>
              <LazyLightTunnel
                cableColor="#3A2A78"
                pulseColor="#D4F651"
                tunnelColor="#191919"
                tunnelOpacity={0.85}
                speed={0.6}
                pulseSpeed={1.0}
                pulseDensity={0.6}
                cableCount={56}
                waviness={0.4}
                sway={0.3}
                glow={0.8}
                brightness={1}
                fadeNear={0.18}
                fadeFar={1.15}
                mouseInteraction={false}
                clickSurge={false}
                intro={false}
                grain
                grainIntensity={0.02}
                dpr={1}
              />
            </Suspense>
          </div>
          <div class="processing-shade" aria-hidden="true" />
          <div class="processing-panel">
            <h1>{texts.processing.title}</h1>
            <p class="processing-percent">{safePercent}%</p>
            <progress
              class="processing-progress"
              max={100}
              value={safePercent}
              aria-label={texts.a11y.progress}
            />
            <p class="processing-lead">{texts.processing.lead}</p>
            <ol class="processing-steps">
              {STEP_ITEMS.map((label, index) => {
                const state =
                  index < stage
                    ? "done"
                    : index === stage
                      ? "active"
                      : "pending";
                return (
                  <li
                    key={label}
                    class={`processing-step processing-step--${state}`}
                    aria-current={index === stage ? "step" : undefined}
                  >
                    <span class="processing-step-mark" aria-hidden="true">
                      <StepMark state={state} />
                    </span>
                    <span>
                      {label}
                      {index < stage ? ` — ${texts.processing.done}` : ""}
                    </span>
                  </li>
                );
              })}
            </ol>
            {typeof bytesRead === "number" &&
            typeof totalBytes === "number" &&
            totalBytes > 0 ? (
              <p class="processing-bytes">
                {formatBytes(bytesRead)} / {formatBytes(totalBytes)}
              </p>
            ) : null}
            <p class="processing-colophon">{texts.processing.kicker}</p>
          </div>
        </>
      )}
      {error !== null && error !== undefined ? (
        <p class="error start-error" role="alert">
          {error}
        </p>
      ) : null}
    </main>
  );
}

export interface VerifyShellProps {
  children: ComponentChildren;
}

export function FlowShell({ children }: VerifyShellProps) {
  return (
    <main class="flow-shell flow-shell--verify">
      <div class="flow-verify-inner">{children}</div>
    </main>
  );
}
