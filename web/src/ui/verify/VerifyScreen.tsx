import type { PrivacyToggles } from "@tgwrapped/contracts";
import { useMemo, useState } from "preact/hooks";
import {
  confirmVerifyState,
  getVerifyPeriod,
  listTimeZones,
  renameChapter,
  requiresMeSelection,
  setFindingHidden,
  setMe,
  setPrivacy,
  setTimezone,
  type VerifiedSettings,
  type VerifyState,
  validateVerifyState,
} from "./logic.ts";
import {
  chapterLabel,
  chatKindLabel,
  chatTypeLabel,
  verifyTexts,
} from "./verifyTexts.ts";
import "./verify.css";

export interface VerifyScreenProps {
  initialState: VerifyState;
  onConfirm?: (settings: VerifiedSettings) => void;
  onChange?: (state: VerifyState) => void;
}

export function VerifyScreen({
  initialState,
  onConfirm,
  onChange,
}: VerifyScreenProps) {
  const [state, setState] = useState<VerifyState>(initialState);
  const validation = validateVerifyState(state);
  const period = getVerifyPeriod(state);
  const timeZones = useMemo(() => listTimeZones(state.tz), [state.tz]);

  function update(next: VerifyState) {
    if (next === state) return;
    setState(next);
    onChange?.(next);
  }

  function submit(event: Event) {
    event.preventDefault();
    const result = confirmVerifyState(state);
    if (result.ok) onConfirm?.(result.settings);
  }

  const chatMeta = [
    chatKindLabel(state.chat.kind),
    chatTypeLabel(state.chat.type),
  ].filter((part) => part.length > 0);

  return (
    <form class="verify" aria-labelledby="verify-title" onSubmit={submit}>
      <header class="verify-header">
        <p class="verify-kicker">{verifyTexts.kicker}</p>
        <h2 id="verify-title">{verifyTexts.title}</h2>
      </header>

      <div class="verify-card verify-chat">
        <p class="verify-chat-name">
          {state.chat.name ?? verifyTexts.chatNameFallback}
        </p>
        {chatMeta.length > 0 && (
          <p class="verify-hint">{chatMeta.join(" · ")}</p>
        )}
      </div>

      <div class="verify-card verify-field">
        <span class="verify-label">{verifyTexts.period.label}</span>
        <span class="verify-period">{period.label}</span>
        <span class="verify-hint">
          {period.complete
            ? verifyTexts.period.completeHint
            : verifyTexts.period.incompleteHint}
        </span>
      </div>

      <div class="verify-card verify-field">
        <label for="verify-tz">{verifyTexts.timezone.label}</label>
        <select
          id="verify-tz"
          value={state.tz}
          aria-invalid={validation.timezone !== null}
          aria-describedby={validation.timezone ? "verify-tz-error" : undefined}
          onChange={(event) =>
            update(
              setTimezone(
                state,
                (event.currentTarget as HTMLSelectElement).value,
              ),
            )
          }
        >
          {timeZones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
        <p class="verify-hint">{verifyTexts.timezone.hint}</p>
        {validation.timezone && (
          <p id="verify-tz-error" class="verify-error" role="alert">
            {validation.timezone}
          </p>
        )}
      </div>

      <div class="verify-card verify-field">
        <label for="verify-me">{verifyTexts.me.label}</label>
        <select
          id="verify-me"
          value={state.meId ?? ""}
          required={requiresMeSelection(state.exportMode)}
          aria-invalid={validation.me !== null}
          aria-describedby={validation.me ? "verify-me-error" : undefined}
          onChange={(event) => {
            const value = (event.currentTarget as HTMLSelectElement).value;
            update(setMe(state, value === "" ? null : value));
          }}
        >
          <option value="">{verifyTexts.me.placeholder}</option>
          {state.participants.map((participant, index) => (
            <option key={participant.id} value={participant.id}>
              {participant.name ??
                `${verifyTexts.me.participantFallback} ${index + 1}`}
            </option>
          ))}
        </select>
        <p class="verify-hint">
          {requiresMeSelection(state.exportMode)
            ? verifyTexts.me.requiredHint
            : verifyTexts.me.hint}
        </p>
        {validation.me && (
          <p id="verify-me-error" class="verify-error" role="alert">
            {validation.me}
          </p>
        )}
      </div>

      <fieldset class="verify-card verify-group">
        <legend>{verifyTexts.chapters.title}</legend>
        <p class="verify-hint">{verifyTexts.chapters.hint}</p>
        <ol class="verify-chapters">
          {state.chapters.map((chapter) => {
            const error = validation.chapters[chapter.index] ?? null;
            const inputId = `verify-chapter-${chapter.index}`;
            const errorId = `verify-chapter-error-${chapter.index}`;
            return (
              <li key={chapter.index} class="verify-chapter">
                <label class="verify-field" for={inputId}>
                  <span>{chapterLabel(chapter.index)}</span>
                  <input
                    id={inputId}
                    type="text"
                    maxLength={80}
                    value={chapter.name}
                    aria-invalid={error !== null}
                    aria-describedby={error ? errorId : undefined}
                    onInput={(event) =>
                      update(
                        renameChapter(
                          state,
                          chapter.index,
                          (event.currentTarget as HTMLInputElement).value,
                        ),
                      )
                    }
                  />
                </label>
                {error && (
                  <p id={errorId} class="verify-error" role="alert">
                    {error}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </fieldset>

      <fieldset class="verify-card verify-group">
        <legend>{verifyTexts.findings.title}</legend>
        <p class="verify-hint">{verifyTexts.findings.hint}</p>
        <label class="verify-check">
          <input
            type="checkbox"
            checked={state.hiddenFindings.typoOfYear}
            onChange={(event) =>
              update(
                setFindingHidden(
                  state,
                  "typoOfYear",
                  (event.currentTarget as HTMLInputElement).checked,
                ),
              )
            }
          />
          <span>{verifyTexts.findings.typoOfYear}</span>
        </label>
        <label class="verify-check">
          <input
            type="checkbox"
            checked={state.hiddenFindings.fingerprint}
            onChange={(event) =>
              update(
                setFindingHidden(
                  state,
                  "fingerprint",
                  (event.currentTarget as HTMLInputElement).checked,
                ),
              )
            }
          />
          <span>{verifyTexts.findings.fingerprint}</span>
        </label>
      </fieldset>

      <fieldset class="verify-card verify-group">
        <legend>{verifyTexts.privacy.title}</legend>
        {(
          [
            ["hideNames", verifyTexts.privacy.hideNames],
            ["hideQuotes", verifyTexts.privacy.hideQuotes],
            ["hideDates", verifyTexts.privacy.hideDates],
          ] as ReadonlyArray<[keyof PrivacyToggles, string]>
        ).map(([key, label]) => (
          <label key={key} class="verify-check">
            <input
              type="checkbox"
              checked={state.privacy[key]}
              onChange={(event) =>
                update(
                  setPrivacy(
                    state,
                    key,
                    (event.currentTarget as HTMLInputElement).checked,
                  ),
                )
              }
            />
            <span>{label}</span>
          </label>
        ))}
        <p class="verify-hint">{verifyTexts.privacy.datesHint}</p>
      </fieldset>

      <div class="verify-actions">
        <button class="verify-confirm" type="submit" disabled={!validation.ok}>
          {verifyTexts.confirm}
        </button>
      </div>
    </form>
  );
}
