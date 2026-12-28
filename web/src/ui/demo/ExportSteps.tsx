import {
  EXPORT_STEPS,
  type ExportStep,
  SAVED_MESSAGES_HINT,
} from "../../demo/exportSteps.ts";
import { demoTexts } from "./demoTexts.ts";

export interface ExportStepsProps {
  steps?: readonly ExportStep[];
  hint?: string;
  onBack?: () => void;
  onMakeOwn?: () => void;
}

export function ExportSteps({
  steps = EXPORT_STEPS,
  hint = SAVED_MESSAGES_HINT,
  onBack,
  onMakeOwn,
}: ExportStepsProps) {
  return (
    <section class="demo-steps">
      <h2 class="demo-title">{demoTexts.steps.title}</h2>
      <ol class="demo-steps-list">
        {steps.map((step, index) => (
          <li key={step.id} class="demo-step">
            <span class="demo-step-number" aria-hidden="true">
              {index + 1}
            </span>
            <div>
              <h3 class="demo-step-title">{step.title}</h3>
              <p class="demo-step-body">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <div class="demo-hint">
        <h3 class="demo-hint-title">{demoTexts.steps.hintTitle}</h3>
        <p class="demo-hint-body">{hint}</p>
      </div>
      {(onMakeOwn || onBack) && (
        <div class="demo-actions">
          {onMakeOwn && (
            <button
              type="button"
              class="demo-button demo-button-primary"
              onClick={onMakeOwn}
            >
              {demoTexts.steps.makeOwn}
            </button>
          )}
          {onBack && (
            <button
              type="button"
              class="demo-button demo-button-ghost"
              onClick={onBack}
            >
              {demoTexts.steps.back}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
