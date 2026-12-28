import { sessionKey } from "../../state/store.ts";
import type { RestoreSession } from "../../state/types.ts";
import {
  formatRestoreDate,
  restoreStageLabel,
  restoreStageReturnHint,
} from "./logic.ts";
import { restoreTexts } from "./restoreTexts.ts";

export interface RestorePromptProps {
  sessions: readonly RestoreSession[];
  onContinue: (session: RestoreSession) => void;
  onDelete: (session: RestoreSession) => void;
}

/** "Есть незаконченный обзор: продолжить или удалить" (BUILD_SPEC §5). */
export function RestorePrompt({
  sessions,
  onContinue,
  onDelete,
}: RestorePromptProps) {
  if (sessions.length === 0) return null;
  return (
    <section class="restore-prompt" aria-labelledby="restore-title">
      <h2 id="restore-title" class="restore-title">
        {restoreTexts.title}
      </h2>
      <ul class="restore-list" aria-label={restoreTexts.a11y.list}>
        {sessions.map((session) => (
          <li key={sessionKey(session.identity)} class="restore-item">
            <div class="restore-meta">
              <p class="restore-stage">{restoreStageLabel(session.stage)}</p>
              <p class="restore-date">
                {restoreTexts.savedAtPrefix}:{" "}
                {formatRestoreDate(session.updatedAt)}
              </p>
              <p class="restore-hint">
                {restoreStageReturnHint(session.stage)}
              </p>
            </div>
            <div class="restore-actions">
              <button
                type="button"
                class="restore-continue"
                onClick={() => onContinue(session)}
              >
                {restoreTexts.continueLabel}
              </button>
              <button
                type="button"
                class="restore-delete"
                onClick={() => onDelete(session)}
              >
                {restoreTexts.deleteLabel}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p class="restore-note">{restoreTexts.retentionNote}</p>
    </section>
  );
}
