import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import {
  CurvedLoop,
  GrainGradient,
  IconBrandMark,
  IconCheck,
  IconLock,
  IconPhone,
  IconPlay,
  IconSparkle,
  IconUpload,
  LightTunnel,
  NeonText,
  ReflectiveCard,
  ShinyText,
  SpecularButton,
  TextLoop,
  TextPressure,
  ThoughtLine,
} from "../fx/index.ts";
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

/** Start screen with warm New Year thermal grain, Text Pressure hero, and local dropzone. */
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
    <div class="start-page" data-palette="pine-champagne">
      <GrainGradient palette="pine-champagne" layout="edges" seed={2026} />

      <main class="start-shell">
        <header class="start-top">
          <div class="start-brand">
            <IconBrandMark size={22} class="start-brand-mark" />
            <span class="start-brand-text">{texts.start.brand}</span>
          </div>
          {onShowPhone ? (
            <SpecularButton variant="ghost" onClick={onShowPhone}>
              <IconPhone size={16} />
              <span>{texts.start.phone}</span>
            </SpecularButton>
          ) : null}
        </header>

        {restore ? <section>{restore}</section> : null}

        <section class="start-hero">
          <div class="start-hero-copy">
            <TextPressure
              text="Telegram Wrapped 2026"
              as="h1"
              class="start-title"
              minWeight={450}
              maxWeight={900}
            />
            <p class="start-lead">{texts.start.lead}</p>

            <div class="start-actions">
              <SpecularButton
                variant="primary"
                shader
                class="start-upload-btn"
                onClick={() => inputRef.current?.click()}
              >
                <IconUpload size={17} />
                <span>{texts.start.primary}</span>
              </SpecularButton>
              <SpecularButton shader onClick={() => onWatchDemo()}>
                <IconPlay size={16} />
                <span>{texts.start.demo}</span>
              </SpecularButton>
            </div>

            <div class="start-secondary-actions">
              <SpecularButton variant="ghost" onClick={() => onWatchDemo("dm")}>
                <span>{texts.start.demoPersonal}</span>
              </SpecularButton>
              <SpecularButton variant="ghost" onClick={onShowInstructions}>
                <span>{texts.start.howTo}</span>
              </SpecularButton>
            </div>

            {error !== null && error !== undefined ? (
              <p class="error" role="alert">
                {error}
              </p>
            ) : null}
          </div>

          <div class="start-drop-wrap">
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
              <div class="dropzone-head">
                <span class="dropzone-badge">
                  <IconSparkle size={15} />
                  <ShinyText>{texts.start.dropBadge}</ShinyText>
                </span>
                <span class="dropzone-icon-ring" aria-hidden="true">
                  <IconUpload size={19} />
                </span>
              </div>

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
          </div>
        </section>

        <div class="start-trust-row">
          <span class="start-trust-item">
            <IconLock size={15} />
            <span>{texts.start.trustLocal}</span>
          </span>
          <span class="start-trust-item">
            <IconSparkle size={15} />
            <span>{texts.start.trustFeatures}</span>
          </span>
        </div>
      </main>

      <div class="start-footer-loop">
        <CurvedLoop text={texts.start.loopRibbon} />
      </div>
    </div>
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
    <div data-palette="pine-champagne">
      {choosing ? (
        <GrainGradient palette="winter-twilight" layout="edges" seed={2026} />
      ) : (
        <LightTunnel progress={safePercent / 100} />
      )}

      <main class="flow-shell flow-shell--processing">
        <ReflectiveCard class="processing-card">
          {choosing ? (
            <section class="choosing-box" aria-label={choosing.chooseText}>
              <h1 class="processing-title">{choosing.chooseText}</h1>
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
              <div>
                <SpecularButton variant="primary" onClick={choosing.onConfirm}>
                  {choosing.parseText}
                </SpecularButton>
              </div>
            </section>
          ) : (
            <>
              <h1 class="processing-title">{texts.processing.title}</h1>
              <p class="processing-percent">
                <NeonText>{safePercent}%</NeonText>
              </p>
              <p class="processing-lead">{texts.processing.lead}</p>

              <ThoughtLine
                progress={safePercent / 100}
                steps={STEP_ITEMS.length}
              />

              <progress
                class="processing-progress"
                max={100}
                value={safePercent}
                aria-label={texts.a11y.progress}
              />

              <ol class="processing-steps">
                {STEP_ITEMS.map((label, index) => {
                  const isDone = index < stage;
                  const isActive = index === stage;
                  const stepCls = [
                    "processing-step",
                    isActive ? "is-active" : "",
                    isDone ? "is-done" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <li
                      key={label}
                      class={stepCls}
                      aria-current={isActive ? "step" : undefined}
                    >
                      <span>
                        {label}
                        {isDone ? ` — ${texts.processing.done}` : ""}
                      </span>
                      {isDone ? <IconCheck size={15} /> : null}
                    </li>
                  );
                })}
              </ol>

              <div class="processing-meta">
                <span class="hint">
                  <TextLoop items={texts.processing.loopHints} />
                </span>
                {typeof bytesRead === "number" &&
                typeof totalBytes === "number" &&
                totalBytes > 0 ? (
                  <span class="hint tabular-nums">
                    {formatBytes(bytesRead)} / {formatBytes(totalBytes)}
                  </span>
                ) : null}
              </div>
            </>
          )}
          {error !== null && error !== undefined ? (
            <p class="error" role="alert">
              {error}
            </p>
          ) : null}
        </ReflectiveCard>
      </main>
    </div>
  );
}

export interface VerifyShellProps {
  children: ComponentChildren;
}

export function FlowShell({ children }: VerifyShellProps) {
  return (
    <div data-palette="pine-champagne">
      <GrainGradient palette="winter-twilight" layout="edges" seed={2026} />
      <main class="flow-shell flow-shell--verify">
        <div class="flow-verify-inner">{children}</div>
      </main>
    </div>
  );
}
