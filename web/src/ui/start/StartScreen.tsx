import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import {
  LightTunnel,
  ShinyText,
  SpecularButton,
  TextPressure,
  ThoughtLine,
  Topography,
} from "../reactbits/index.ts";
import { texts } from "../texts.ts";

const STEP_ITEMS = [
  texts.processing.steps.read,
  texts.processing.steps.parse,
  texts.processing.steps.stats,
  texts.processing.steps.story,
  texts.processing.steps.deck,
] as const;

function processingStage(percent: number): number {
  if (percent < 18) return 0;
  if (percent < 42) return 1;
  if (percent < 62) return 2;
  if (percent < 86) return 3;
  return 4;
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
      <Topography
        className="start-topography"
        color="#EDB98C"
        secondaryColor="#C86B4A"
        lineCount={17}
        lineWidth={0.18}
        opacity={0.62}
      />
      <div class="start-guide" aria-hidden="true" />

      <header class="start-top">
        <div class="brand-mark">
          <span class="brand-dot" aria-hidden="true" />
          <span>{texts.start.brand}</span>
        </div>
        {onShowPhone && (
          <button type="button" class="start-link" onClick={onShowPhone}>
            {texts.start.phone}
          </button>
        )}
      </header>

      <section class="start-hero">
        {restore}
        <p class="start-kicker">
          <span class="start-kicker__dot" aria-hidden="true" />
          {texts.start.kicker}
        </p>
        <h1 class="start-title" aria-label="Telegram Wrapped 2026">
          <TextPressure
            text="Telegram Wrapped"
            className="start-title__line"
            fontUrl="/fonts/fonts.css"
            idle="wave"
            maxFontSize={132}
            minFontSize={32}
            textColor="#FBF2E4"
            pressureColor="#E3B25E"
          />
          <span class="start-title__year">
            <ShinyText
              text="2026"
              color="#FBF2E4"
              shineColor="#E3B25E"
              speed={3.4}
            />
          </span>
        </h1>
        <p class="start-lead">{texts.start.lead}</p>

        <div class="start-actions">
          <SpecularButton
            size="lg"
            autoAnimate
            className="specular-button--solid"
            lineColor="#FBF2E4"
            tint="#E3B25E"
            tintOpacity={0.96}
            textColor="#251718"
            baseColor="rgba(37,23,24,0.25)"
            onClick={() => inputRef.current?.click()}
          >
            {texts.start.primary}
          </SpecularButton>
          <button
            type="button"
            class="start-button start-button--secondary"
            onClick={() => onWatchDemo()}
          >
            {texts.start.demo}
          </button>
          <button
            type="button"
            class="start-button start-button--warm"
            onClick={() => onWatchDemo("dm")}
          >
            {texts.start.demoPersonal}
          </button>
          <button
            type="button"
            class="start-button start-button--ghost"
            onClick={onShowInstructions}
          >
            {texts.start.howTo}
          </button>
        </div>

        <label
          class={`upload-drop ${dragging ? "is-dragging" : ""}`}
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
          <span class="upload-drop__icon" aria-hidden="true">
            ↥
          </span>
          <span class="upload-drop__title">
            {dragging ? texts.start.dropActive : texts.start.dropTitle}
          </span>
          <span class="upload-drop__hint">{texts.start.dropHint}</span>
          <span class="upload-drop__note">{texts.start.dropZonesHint}</span>
          <input
            ref={(el) => {
              inputRef.current = el;
            }}
            class="upload-input"
            type="file"
            accept=".json,application/json"
            aria-label="Загрузить result.json из Telegram Desktop"
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              acceptFile(file);
              input.value = "";
            }}
          />
        </label>
        {error !== null && error !== undefined && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
      </section>
      <div class="app-grain" aria-hidden="true" />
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
  const steps = STEP_ITEMS.slice(0, stage + 1);
  const elapsedSec = Math.max(0.4, (safePercent + 6) * 0.08);
  return (
    <main class="flow-shell flow-shell--processing">
      <LightTunnel
        className="processing-tunnel"
        colors={["#E3B25E", "#C86B4A", "#EDB98C"]}
        cableCount={50}
        speed={0.16}
      />
      <div class="processing-shade" aria-hidden="true" />
      <div class="processing-content">
        <p class="flow-kicker">{texts.processing.kicker}</p>
        <h1 class="processing-title">{texts.processing.title}</h1>
        <p class="processing-lead">{texts.processing.lead}</p>
        {choosing ? (
          <section class="processing-chooser" aria-label={choosing.chooseText}>
            <p class="processing-chooser__text">{choosing.chooseText}</p>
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
              class="specular-button specular-button--md"
              type="button"
              onClick={choosing.onConfirm}
            >
              <span class="specular-button__label">{choosing.parseText}</span>
            </button>
          </section>
        ) : (
          <div class="processing-panel">
            <ThoughtLine
              label={texts.processing.label}
              doneLabel={texts.processing.done}
              steps={steps}
              working
              elapsedSec={elapsedSec}
            />
            <div
              class="processing-meter"
              role="progressbar"
              aria-label={texts.a11y.progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={safePercent}
            >
              <span
                class="processing-meter__fill"
                style={{ width: `${safePercent}%` }}
              />
            </div>
            <div class="processing-meta">
              <span>{safePercent}%</span>
              {typeof bytesRead === "number" &&
                typeof totalBytes === "number" &&
                totalBytes > 0 && (
                  <span>
                    {formatBytes(bytesRead)} / {formatBytes(totalBytes)}
                  </span>
                )}
            </div>
          </div>
        )}
        {error !== null && error !== undefined && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div class="app-grain" aria-hidden="true" />
    </main>
  );
}

export interface VerifyShellProps {
  children: ComponentChildren;
}

export function FlowShell({ children }: VerifyShellProps) {
  return (
    <main class="flow-shell flow-shell--verify">
      <div class="flow-aurora" aria-hidden="true" />
      <div class="flow-verify-inner">{children}</div>
      <div class="app-grain" aria-hidden="true" />
    </main>
  );
}

// Re-exported for convenient imports from the start flow.
