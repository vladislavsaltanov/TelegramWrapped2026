import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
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
      <header class="start-top">
        <span class="start-brand-text">{texts.start.brand}</span>
        {onShowPhone ? (
          <button type="button" onClick={onShowPhone}>
            {texts.start.phone}
          </button>
        ) : null}
      </header>

      <section>
        {restore}
        <h1 class="start-title">Telegram Wrapped 2026</h1>
        <p class="start-lead">{texts.start.lead}</p>

        <div class="start-actions">
          <button
            type="button"
            class="start-upload-btn"
            onClick={() => inputRef.current?.click()}
          >
            {texts.start.primary}
          </button>
          <button type="button" onClick={() => onWatchDemo()}>
            {texts.start.demo}
          </button>
          <button type="button" onClick={() => onWatchDemo("dm")}>
            {texts.start.demoPersonal}
          </button>
          <button type="button" onClick={onShowInstructions}>
            {texts.start.howTo}
          </button>
        </div>

        {error !== null && error !== undefined ? (
          <p class="error" role="alert">
            {error}
          </p>
        ) : null}
      </section>

      <label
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
        <span class="dropzone-title">
          {dragging ? texts.start.dropActive : texts.start.dropTitle}
        </span>
        <span class="dropzone-hint">{texts.start.dropHint}</span>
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
        <span class="hint">{texts.uploadHint}</span>
      </label>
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
    <main class="flow-shell flow-shell--processing">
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
          <button type="button" onClick={choosing.onConfirm}>
            {choosing.parseText}
          </button>
        </section>
      ) : (
        <>
          <h1>{texts.processing.title}</h1>
          <p class="processing-percent">{safePercent}%</p>
          <p>{texts.processing.lead}</p>
          <progress
            class="processing-progress"
            max={100}
            value={safePercent}
            aria-label={texts.a11y.progress}
          />
          <ol>
            {STEP_ITEMS.map((label, index) => (
              <li
                key={label}
                aria-current={index === stage ? "step" : undefined}
              >
                {label}
                {index < stage ? ` — ${texts.processing.done}` : ""}
              </li>
            ))}
          </ol>
          {typeof bytesRead === "number" &&
          typeof totalBytes === "number" &&
          totalBytes > 0 ? (
            <p class="hint">
              {formatBytes(bytesRead)} / {formatBytes(totalBytes)}
            </p>
          ) : null}
        </>
      )}
      {error !== null && error !== undefined ? (
        <p class="error" role="alert">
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
