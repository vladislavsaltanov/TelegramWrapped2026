import type {
  Deck,
  DeckSlide,
  PrologueData,
  RiddleData,
} from "@tgwrapped/contracts";
import {
  Counter,
  CountUp,
  NeonGlyphs,
  PixelCard,
  ShinyText,
} from "../reactbits/index.ts";
import { texts } from "../texts.ts";

export const SLIDE_ACCENTS: readonly (readonly [string, string])[] = [
  ["#9D8CFF", "#7CC8F2"],
  ["#7CC8F2", "#8FE3C8"],
  ["#E7A1C4", "#F4C38A"],
  ["#8FE3C8", "#9D8CFF"],
  ["#F4C38A", "#E7A1C4"],
  ["#9D8CFF", "#8FE3C8"],
  ["#7CC8F2", "#E7A1C4"],
  ["#8FE3C8", "#F4C38A"],
  ["#E7A1C4", "#9D8CFF"],
  ["#9D8CFF", "#F4C38A"],
];

export function accentsForSlide(index: number): readonly [string, string] {
  const pair =
    SLIDE_ACCENTS[
      ((index % SLIDE_ACCENTS.length) + SLIDE_ACCENTS.length) %
        SLIDE_ACCENTS.length
    ];
  return pair ?? ["#9D8CFF", "#7CC8F2"];
}

export interface SlideDomProps {
  slide: DeckSlide;
  deck: Deck;
  index: number;
  riddleRevealed: boolean;
  riddleRemainingMs: number | null;
  onRevealRiddle: () => void;
}

function PrologueSlide({
  slide,
  deck,
  index,
  accentA,
  accentB,
}: {
  slide: DeckSlide & { kind: "prologue" };
  deck: Deck;
  index: number;
  accentA: string;
  accentB: string;
}) {
  const data: PrologueData = slide.data;
  const chatTitle = deck.chatTitle ?? "Твой чат";
  return (
    <div class="slide-inner slide-prologue">
      <NeonGlyphs
        className="slide-prologue__glyphs"
        colors={[accentA, accentB]}
        opacity={0.3}
        depth={5}
        cellSize={22}
      />
      <div class="slide-topline">
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.start.brand}
        </span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>

      <div class="slide-prologue__hero">
        <p class="slide-kicker">{slide.title}</p>
        <div class="slide-year">
          <ShinyText
            text={String(deck.year)}
            color="#F2F0FF"
            shineColor={accentB}
            speed={3.6}
          />
        </div>
        <h2 class="slide-chat-title">{chatTitle}</h2>
      </div>

      <div class="slide-prologue__numbers">
        <div class="slide-hero-stat">
          <span class="slide-hero-stat__value">
            <Counter value={data.msgCount} locale="ru-RU" duration={1.3} />
          </span>
          <span class="slide-stat-label">{texts.slides.messages}</span>
        </div>
        <div class="slide-stat-grid">
          <div class="slide-stat">
            <span class="slide-stat__value">
              <CountUp to={data.activeDays} duration={1.6} />
            </span>
            <span class="slide-stat-label">{texts.slides.activeDays}</span>
          </div>
          <div class="slide-stat">
            <span class="slide-stat__value">
              <CountUp to={data.participantCount} duration={1.6} />
            </span>
            <span class="slide-stat-label">{texts.slides.participants}</span>
          </div>
        </div>
        {data.firstMessage !== null && (
          <p class="slide-prologue__foot">
            <span>{texts.deck.firstMessage}</span>
            <strong>{data.firstMessage.day}</strong>
          </p>
        )}
      </div>
    </div>
  );
}

function RiddleSlideView({
  slide,
  index,
  accentA,
  accentB,
  revealed,
  remainingMs,
  onReveal,
}: {
  slide: DeckSlide & { kind: "riddle" };
  index: number;
  accentA: string;
  accentB: string;
  revealed: boolean;
  remainingMs: number | null;
  onReveal: () => void;
}) {
  const data: RiddleData = slide.data;
  const totalMs = Math.max(1000, (data.revealAfterSec || 15) * 1000);
  const remaining = Math.max(0, remainingMs ?? 0);
  const progress = revealed
    ? 1
    : Math.min(1, Math.max(0, 1 - remaining / totalMs));
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  return (
    <div class="slide-inner slide-riddle">
      <div class="slide-riddle__glow" aria-hidden="true" />
      <div class="slide-topline">
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.slides.riddleKicker}
        </span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>
      <PixelCard
        className="riddle-card"
        colors={[accentA, accentB, "#F2F0FF"]}
        gap={10}
        speed={0.9}
        opacity={0.5}
      >
        <div class="riddle-card__inner">
          <p class="slide-kicker">{slide.title}</p>
          <h2 class="riddle-question">{data.question}</h2>
          <div
            class={`riddle-options ${
              data.options.length <= 2 ? "riddle-options--wide" : ""
            }`}
          >
            {data.options.map((option, optionIndex) => {
              const correct = revealed && option.id === data.correctOptionId;
              const dimmed = revealed && option.id !== data.correctOptionId;
              return (
                <div
                  key={option.id}
                  class={[
                    "riddle-option",
                    correct ? "is-correct" : "",
                    dimmed ? "is-dimmed" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  <span class="riddle-option__letter" aria-hidden="true">
                    {String.fromCharCode(65 + optionIndex)}
                  </span>
                  <span class="riddle-option__label">{option.label}</span>
                  {correct && (
                    <span class="riddle-option__check" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {revealed ? (
            <div class="riddle-reveal" role="status">
              <p class="riddle-reveal__label">{texts.slides.riddleAnswer}</p>
              <p class="riddle-reveal__text">{data.reveal}</p>
            </div>
          ) : (
            <div class="riddle-wait">
              <div class="riddle-timer">
                <div class="riddle-timer__row">
                  <span class="riddle-timer__count">
                    {texts.deck.riddleNextIn(seconds)}
                  </span>
                  <span class="riddle-timer__hint">
                    {texts.deck.riddleRevealHint}
                  </span>
                </div>
                <div class="riddle-timer__track">
                  <span
                    class="riddle-timer__fill"
                    style={{ width: `${(progress * 100).toFixed(1)}%` }}
                  />
                </div>
              </div>
              <button
                type="button"
                class="riddle-reveal-button"
                data-nav-ignore="true"
                onClick={onReveal}
              >
                {texts.deck.riddleReveal}
              </button>
            </div>
          )}
        </div>
      </PixelCard>
    </div>
  );
}

function PlaceholderSlide({
  slide,
  accentA,
  accentB,
}: {
  slide: DeckSlide;
  accentA: string;
  accentB: string;
}) {
  return (
    <div class="slide-inner slide-placeholder">
      <div class="slide-placeholder__orb" aria-hidden="true" />
      <div class="slide-topline">
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.start.brand}
        </span>
      </div>
      <div class="slide-placeholder__body">
        <p class="slide-kicker">{slide.title}</p>
        <h2 class="slide-placeholder__title">{texts.deck.placeholder}</h2>
        <p class="slide-placeholder__hint">{texts.deck.placeholderHint}</p>
        <div class="slide-placeholder__lines" aria-hidden="true">
          <span style={{ background: accentA }} />
          <span style={{ background: accentB }} />
          <span style={{ background: accentA }} />
        </div>
      </div>
    </div>
  );
}

export function SlideDom({
  slide,
  deck,
  index,
  riddleRevealed,
  riddleRemainingMs,
  onRevealRiddle,
}: SlideDomProps) {
  const [accentA, accentB] = accentsForSlide(index);
  return (
    <div
      class={`deck-slide deck-slide--${slide.kind}`}
      data-slide-kind={slide.kind}
      data-slide-index={index}
      style={{
        "--accent-a": accentA,
        "--accent-b": accentB,
      }}
    >
      {slide.kind === "prologue" ? (
        <PrologueSlide
          slide={slide}
          deck={deck}
          index={index}
          accentA={accentA}
          accentB={accentB}
        />
      ) : slide.kind === "riddle" ? (
        <RiddleSlideView
          slide={slide}
          index={index}
          accentA={accentA}
          accentB={accentB}
          revealed={riddleRevealed}
          remainingMs={riddleRemainingMs}
          onReveal={onRevealRiddle}
        />
      ) : (
        <PlaceholderSlide slide={slide} accentA={accentA} accentB={accentB} />
      )}
    </div>
  );
}
