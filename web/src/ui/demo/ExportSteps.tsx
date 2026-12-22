import {
  EXPORT_STEPS,
  type ExportStep,
  SAVED_MESSAGES_HINT,
} from "../../demo/exportSteps.ts";
import { demoStyles as s } from "./demoStyles.ts";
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
    <section class="demo-steps" style={s.section}>
      <h2 class="demo-title" style={s.title}>
        {demoTexts.steps.title}
      </h2>
      <ol class="demo-steps-list" style={s.list}>
        {steps.map((step, index) => (
          <li key={step.id} class="demo-step" style={s.step}>
            <span
              class="demo-step-number"
              style={s.stepNumber}
              aria-hidden="true"
            >
              {index + 1}
            </span>
            <div>
              <h3 class="demo-step-title" style={s.stepTitle}>
                {step.title}
              </h3>
              <p class="demo-step-body" style={s.stepBody}>
                {step.body}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <div class="demo-hint" style={s.hintBox}>
        <h3 class="demo-hint-title" style={s.hintTitle}>
          {demoTexts.steps.hintTitle}
        </h3>
        <p class="demo-hint-body" style={s.hintBody}>
          {hint}
        </p>
      </div>
      {(onMakeOwn || onBack) && (
        <div class="demo-actions" style={s.actions}>
          {onMakeOwn && (
            <button
              type="button"
              class="demo-button demo-button-primary"
              style={s.primary}
              onClick={onMakeOwn}
            >
              {demoTexts.steps.makeOwn}
            </button>
          )}
          {onBack && (
            <button
              type="button"
              class="demo-button demo-button-ghost"
              style={s.ghost}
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
