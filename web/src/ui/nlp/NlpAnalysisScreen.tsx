import type { Deck } from "@tgwrapped/contracts";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { NlpSampleItem } from "../../nlp/sampler.ts";
import { GrainGradient, SpecularButton } from "../fx/index.ts";
import { texts } from "../texts.ts";
import { NlpConsentPanel } from "./NlpConsentPanel.tsx";

export interface NlpAnalysisScreenProps {
  deck: Deck;
  sample: readonly NlpSampleItem[];
  sessionKey: string;
  onApplyDeck: (deck: Deck) => void;
  onContinue: () => void;
}

/**
 * Full-screen step shown before the deck starts.
 *
 * The tone analysis used to sit in a banner pinned above the slides for the
 * whole show, so it covered the story and never read as "results". It now runs
 * here, before the first slide, and the deck opens with the findings applied.
 */
export function NlpAnalysisScreen({
  deck,
  sample,
  sessionKey,
  onApplyDeck,
  onContinue,
}: NlpAnalysisScreenProps) {
  const t = texts.nlp;
  const [finished, setFinished] = useState(false);
  const [wipeSignal, setWipeSignal] = useState(0);

  return (
    <div class="analysis-page" data-palette="winter-twilight">
      <GrainGradient palette="winter-twilight" layout="edges" seed={2026} />
      <main class="flow-shell flow-shell--analysis">
        <section class="analysis-card">
          <header class="analysis-head">
            <p class="verify-kicker">{t.title}</p>
            <h1 class="analysis-title">
              {finished ? t.readyTitle : t.summaryTitle}
            </h1>
            <p class="analysis-subtitle">
              {finished ? t.readySubtitle : t.dismissingNote}
            </p>
          </header>

          <div class="analysis-body">
            <NlpConsentPanel
              deck={deck}
              sample={sample}
              sessionKey={sessionKey}
              wipeSignal={wipeSignal}
              onWipe={() => setFinished(false)}
              onApplyDeck={(next) => {
                onApplyDeck(next);
                setFinished(true);
              }}
            />
          </div>

          <footer class="analysis-actions">
            {finished ? (
              <>
                <SpecularButton variant="primary" onClick={onContinue}>
                  {t.continueButton}
                </SpecularButton>
                <button
                  type="button"
                  class="nlp-btn nlp-btn--wipe"
                  onClick={() => setWipeSignal((value) => value + 1)}
                >
                  {t.wipeButton}
                </button>
              </>
            ) : (
              <SpecularButton variant="primary" onClick={onContinue}>
                {t.skipButton}
              </SpecularButton>
            )}
          </footer>
        </section>
      </main>
    </div>
  );
}

export function AnalysisShell({ children }: { children: ComponentChildren }) {
  return <div class="analysis-shell">{children}</div>;
}
