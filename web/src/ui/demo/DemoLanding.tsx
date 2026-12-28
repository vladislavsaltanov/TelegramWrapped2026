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
    <section class="demo-landing">
      <h1 class="demo-title">{demoTexts.landing.title}</h1>
      <p class="demo-lead">{demoTexts.landing.lead}</p>
      <div class="demo-actions">
        <button
          type="button"
          class="demo-button demo-button-primary"
          onClick={onWatchDemo}
        >
          {demoTexts.landing.watchDemo}
        </button>
        <button
          type="button"
          class="demo-button demo-button-secondary"
          onClick={onMakeOwn}
        >
          {demoTexts.landing.makeOwn}
        </button>
        {onShowInstructions && (
          <button
            type="button"
            class="demo-button demo-button-ghost"
            onClick={onShowInstructions}
          >
            {demoTexts.landing.howTo}
          </button>
        )}
      </div>
      <p class="demo-note">{demoTexts.landing.syntheticNote}</p>
    </section>
  );
}
