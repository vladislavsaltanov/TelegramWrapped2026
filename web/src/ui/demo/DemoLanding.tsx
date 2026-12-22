import { demoStyles as s } from "./demoStyles.ts";
import { demoTexts } from "./demoTexts.ts";

export interface DemoLandingProps {
  onWatchDemo: () => void;
  onMakeOwn: () => void;
  onShowInstructions?: () => void;
}

export function DemoLanding({
  onWatchDemo,
  onMakeOwn,
  onShowInstructions,
}: DemoLandingProps) {
  return (
    <section class="demo-landing" style={s.section}>
      <p class="demo-kicker" style={s.kicker}>
        {demoTexts.landing.kicker}
      </p>
      <h1 class="demo-title" style={s.title}>
        {demoTexts.landing.title}
      </h1>
      <p class="demo-lead" style={s.lead}>
        {demoTexts.landing.lead}
      </p>
      <div class="demo-actions" style={s.actions}>
        <button
          type="button"
          class="demo-button demo-button-primary"
          style={s.primary}
          onClick={onWatchDemo}
        >
          {demoTexts.landing.watchDemo}
        </button>
        <button
          type="button"
          class="demo-button demo-button-secondary"
          style={s.secondary}
          onClick={onMakeOwn}
        >
          {demoTexts.landing.makeOwn}
        </button>
        {onShowInstructions && (
          <button
            type="button"
            class="demo-button demo-button-ghost"
            style={s.ghost}
            onClick={onShowInstructions}
          >
            {demoTexts.landing.howTo}
          </button>
        )}
      </div>
      <p class="demo-note" style={s.note}>
        {demoTexts.landing.syntheticNote}
      </p>
    </section>
  );
}
