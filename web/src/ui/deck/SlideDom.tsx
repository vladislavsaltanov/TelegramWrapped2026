import type {
  ChapterData,
  Deck,
  DeckSlide,
  FinaleData,
  MirrorCard,
  MirrorData,
  PrologueData,
  RecordData,
  RiddleData,
  SpikeDayData,
  WordsData,
  YoyCard,
} from "@tgwrapped/contracts";
import type { ComponentType, CSSProperties } from "preact";
import { useEffect, useState } from "preact/hooks";
import {
  Counter,
  CountUp,
  CurvedLoop,
  GradientASCII,
  GradientText,
  Heatwave,
  HoloCard,
  LightTunnel,
  LineSpiral,
  NeonGlyphs,
  PixelCard,
  ProfileCard,
  ReflectiveCard,
  RotatingText,
  ShinyText,
  SpecularButton,
  TiltedCard,
  Topography,
} from "../reactbits/index.ts";
import type { LanyardProps } from "../reactbits/Lanyard.tsx";
import { texts } from "../texts.ts";
import { accentPair, PALETTE, transitionForSlide } from "../theme.ts";
import "./slides.css";
import {
  axisLabel,
  formatNumber,
  formatPercent,
  formatScalar,
  humanDay,
  humanMonthDay,
  initialsFor,
  participantInitials,
  participantLabel,
} from "./format.ts";

export function accentsForSlide(index: number): readonly [string, string] {
  return accentPair(index);
}

function rise(delayMs = 0): CSSProperties {
  return { "--d": `${delayMs}ms` } as CSSProperties;
}

function fmtDay(day: string): string {
  return day.length === 7 ? humanMonthDay(day) : humanDay(day);
}

function participantMeta(
  deck: Pick<Deck, "participants">,
  id: string | null | undefined,
) {
  const index = deck.participants.findIndex((p) => p.id === id);
  const participant = index >= 0 ? deck.participants[index] : undefined;
  return {
    index,
    participant,
    label: participantLabel(deck, id, index >= 0 ? index : undefined),
    initials: participantInitials(participant, Math.max(0, index)),
  };
}

/* ---------- Prologue ---------- */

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
  const isDm = deck.mode === "dm";
  const chatTitle = deck.chatTitle ?? (isDm ? "Ваш личный чат" : "Ваш чат");
  const balance = data.balance ?? [];
  const balancePeople = balance.slice(0, 2).map((entry) => ({
    ...entry,
    ...participantMeta(deck, entry.participantId),
  }));
  const topVoices = deck.participants.slice(0, 3).map((participant) => ({
    participant,
    label: participantLabel(deck, participant.id),
    initials: participantInitials(
      participant,
      deck.participants.indexOf(participant),
    ),
  }));
  const rotating = isDm
    ? ["только ваше", "слово за слово", "ваш личный год"]
    : ["год вашей беседы", "год общих шуток", "ваш год в чате"];
  return (
    <div class="slide-inner slide-prologue">
      <NeonGlyphs
        className="slide-prologue__glyphs"
        colors={[accentA, accentB, PALETTE.gold]}
        opacity={0.24}
        depth={4}
        cellSize={24}
      />
      <div class="slide-scrim slide-scrim--top" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.start.brand}
        </span>
        <span class="slide-tag">
          {isDm ? texts.deck.personalChat : texts.deck.groupChat}
        </span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>

      <div class="slide-prologue__hero">
        <p class="slide-kicker anim-rise" style={rise(60)}>
          {slide.title}
        </p>
        <div class="slide-year anim-pop" style={rise(120)}>
          <ShinyText
            text={String(deck.year)}
            color={PALETTE.ink}
            shineColor={accentA}
            speed={3.5}
          />
        </div>
        <h2 class="slide-chat-title anim-rise" style={rise(180)}>
          {chatTitle}
        </h2>
        <p class="slide-rotating anim-rise" style={rise(240)}>
          <RotatingText texts={rotating} rotationInterval={2400} />
        </p>
      </div>

      {isDm && balancePeople.length === 2 ? (
        <>
          <div class="prologue-duo anim-rise" style={rise(300)}>
            {balancePeople.map((person, i) => (
              <div
                key={person.participantId}
                class={`prologue-person prologue-person--${i === 0 ? "a" : "b"}`}
              >
                <div class="prologue-person__head">
                  <span class="prologue-person__avatar" aria-hidden="true">
                    {person.initials}
                  </span>
                  <span class="prologue-person__name">{person.label}</span>
                  <strong class="prologue-person__share">
                    {formatPercent(person.msgShare)}
                  </strong>
                </div>
                <div class="prologue-person__bar" aria-hidden="true">
                  <span
                    style={{ width: `${Math.round(person.msgShare * 100)}%` }}
                  />
                </div>
                <p class="prologue-person__meta">
                  {texts.slides.messages} · {formatPercent(person.wordShare)}{" "}
                  {texts.slides.wordsShort}
                </p>
              </div>
            ))}
            <p class="prologue-duo__note">{texts.deck.balanceHint}</p>
          </div>
          <div class="prologue-loop anim-rise" style={rise(340)}>
            <CurvedLoop
              marqueeText="вы вдвоём ✦ ваш год ✦ 2026 ✦ "
              curveAmount={18}
              speed={0.9}
              color={PALETTE.ink}
              fontSize={21}
            />
          </div>
        </>
      ) : (
        topVoices.length > 0 && (
          <div class="prologue-voices anim-rise" style={rise(300)}>
            <p class="prologue-voices__label">{texts.deck.topVoice}</p>
            <div class="prologue-voices__list">
              {topVoices.map((person, i) => (
                <span
                  key={person.participant.id}
                  class={`prologue-voice ${i === 0 ? "is-first" : ""}`}
                >
                  <i aria-hidden="true">{person.initials}</i>
                  <span>{person.label}</span>
                </span>
              ))}
            </div>
          </div>
        )
      )}

      <div class="slide-prologue__numbers">
        <div class="slide-hero-stat anim-rise" style={rise(360)}>
          <span class="slide-hero-stat__value">
            <Counter value={data.msgCount} locale="ru-RU" duration={1.35} />
          </span>
          <span class="slide-stat-label">{texts.slides.messages}</span>
        </div>
        <div class="slide-stat-grid anim-rise" style={rise(440)}>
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
          <p class="slide-prologue__foot anim-rise" style={rise(520)}>
            <span>{texts.deck.firstMessage}</span>
            <strong>{fmtDay(data.firstMessage.day)}</strong>
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------- Chapter ---------- */

function ChapterSlide({
  slide,
  deck,
  index,
  accentA,
  accentB,
}: {
  slide: DeckSlide & { kind: "chapter" };
  deck: Deck;
  index: number;
  accentA: string;
  accentB: string;
}) {
  const data: ChapterData = slide.data;
  const roman =
    texts.slides.roman[data.chapterIndex] ?? String(data.chapterIndex + 1);
  const title = slide.title.trim() !== "" ? slide.title : data.name;
  const leader = participantMeta(deck, data.topParticipantId);
  const isDm = deck.mode === "dm";
  const topWords = data.topWords.slice(0, 4);
  const maxTopCount = topWords.reduce((max, word) => Math.max(max, word.c), 1);
  const cardStyle = {
    "--chapter-a": accentA,
    "--chapter-b": accentB,
  } as CSSProperties;
  return (
    <div class="slide-inner slide-chapter">
      <Topography
        className="slide-bg"
        color={accentA}
        secondaryColor={accentB}
        lineCount={15}
        lineWidth={0.16}
        speed={0.18}
        opacity={0.85}
      />
      <div class="slide-scrim" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.deck.chapterNumber(roman)}
        </span>
        <span class="slide-tag">
          {isDm ? texts.deck.personalChat : texts.deck.groupChat}
        </span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>

      <div class="chapter-heading anim-rise" style={rise(60)}>
        <p class="slide-kicker">
          {isDm ? texts.deck.chapterNumber(roman) : texts.slides.chapterKicker}
        </p>
        <h2 class="chapter-title">{title}</h2>
      </div>

      <div class="chapter-card-wrap anim-pop" style={rise(120)}>
        <TiltedCard className="chapter-tilt" gyroscope={false} maxTiltDeg={10}>
          <div class="chapter-card" style={cardStyle}>
            <div class="chapter-card__head">
              <span class="chapter-card__roman">{roman}</span>
              <span class="chapter-card__period">
                {fmtDay(data.period.from)} — {fmtDay(data.period.to)}
              </span>
            </div>
            <div class="chapter-card__body">
              <div>
                <span class="chapter-card__value">
                  <CountUp to={data.msgCount} duration={1.4} separator=" " />
                </span>
                <span class="chapter-card__label">
                  {texts.deck.chapterMessages}
                </span>
              </div>
              <div class="chapter-card__leader">
                <span class="chapter-card__leader-avatar" aria-hidden="true">
                  {leader.initials}
                </span>
                <div>
                  <span class="chapter-card__label">
                    {texts.slides.topParticipant}
                  </span>
                  <strong>{leader.label}</strong>
                </div>
              </div>
            </div>
            <span class="chapter-card__glow" aria-hidden="true" />
          </div>
        </TiltedCard>
      </div>

      <div class="chapter-details">
        <div
          class="chapter-panel chapter-panel--words anim-rise"
          style={rise(240)}
        >
          <p class="panel-label">{texts.deck.chapterWord}</p>
          {topWords.length > 0 ? (
            <div class="chapter-words">
              {topWords.map((word, wordIndex) => (
                <div
                  key={word.w}
                  class={`chapter-word${wordIndex === 0 ? " is-top" : ""}`}
                >
                  <span class="chapter-word__name">{word.w}</span>
                  <span class="chapter-word__count">
                    {formatNumber(word.c)}
                  </span>
                  <span class="chapter-word__bar" aria-hidden="true">
                    <i
                      style={{
                        width: `${Math.max(12, Math.round((word.c / maxTopCount) * 100))}%`,
                      }}
                    />
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <span class="panel-empty">{texts.slides.noWords}</span>
          )}
        </div>
        {data.record !== null && (
          <div
            class="chapter-panel chapter-panel--record anim-rise"
            style={rise(300)}
          >
            <p class="panel-label">{texts.deck.chapterRecord}</p>
            <strong class="chapter-record__value">
              {formatScalar(data.record.value)}
            </strong>
            <span class="chapter-record__label">
              {data.record.label}
              {data.record.participantId !== null
                ? ` · ${participantLabel(deck, data.record.participantId)}`
                : ""}
            </span>
          </div>
        )}
      </div>

      {data.spikeMemory !== null ? (
        <div class="chapter-memory anim-rise" style={rise(380)}>
          <span class="chapter-memory__label">{texts.deck.chapterMemory}</span>
          <strong>{fmtDay(data.spikeMemory.day)}</strong>
          <span>
            {formatNumber(data.spikeMemory.msgCount)} {texts.slides.messages}
          </span>
        </div>
      ) : (
        <div
          class="chapter-memory chapter-memory--quiet anim-rise"
          style={rise(380)}
        >
          <span class="chapter-memory__label">{texts.slides.messages}</span>
          <strong>{formatNumber(data.msgCount)}</strong>
          <span>· {formatDayCount(data.period.from, data.period.to)}</span>
        </div>
      )}
    </div>
  );
}

function formatDayCount(from: string, to: string): string {
  return `${fmtDay(from)} — ${fmtDay(to)}`;
}

/* ---------- Riddle ---------- */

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
      <LineSpiral
        className="slide-bg"
        colors={[accentA, accentB, PALETTE.lilac]}
        opacity={0.72}
        speed={1}
      />
      <div class="slide-scrim" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.slides.riddleKicker}
        </span>
        <span class="slide-tag">{slide.title}</span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>
      <PixelCard
        className="riddle-card anim-pop"
        colors={[accentA, accentB, PALETTE.ink]}
        gap={10}
        speed={0.9}
        opacity={0.55}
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

/* ---------- Spike day ---------- */

function SpikeDaySlide({
  slide,
  deck,
  index,
  accentA,
  accentB,
}: {
  slide: DeckSlide & { kind: "spikeDay" };
  deck: Deck;
  index: number;
  accentA: string;
  accentB: string;
}) {
  const data: SpikeDayData = slide.data;
  const people = data.participantIds.slice(0, 6).map((id) => {
    const meta = participantMeta(deck, id);
    return {
      id,
      label: meta.label,
      initials: meta.initials,
    };
  });
  return (
    <div class="slide-inner slide-spike">
      <Heatwave
        className="slide-bg slide-bg--full"
        colors={[PALETTE.bg2, accentA, accentB, PALETTE.gold, PALETTE.bg]}
        opacity={0.92}
        speed={0.9}
      />
      <div class="slide-scrim slide-scrim--soft" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {data.isFallback
            ? texts.deck.spikeDayFallbackTitle
            : texts.deck.spikeDayTitle}
        </span>
        <span class="slide-tag">
          {deck.mode === "dm" ? texts.deck.personalChat : texts.deck.groupChat}
        </span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div class="spike-hero anim-rise" style={rise(120)}>
        <div class="spike-heading">
          <p class="slide-kicker">{slide.title}</p>
          <div class="spike-date anim-pop" style={rise(180)}>
            <GradientText
              colors={[accentA, PALETTE.ink, accentB, accentA]}
              animationSpeed={5}
            >
              {fmtDay(data.day)}
            </GradientText>
          </div>
        </div>
        <div class="spike-hero__core">
          <span
            class="spike-hero__value"
            data-digits={String(data.msgCount).length}
          >
            <Counter value={data.msgCount} locale="ru-RU" duration={1.5} />
          </span>
          <span class="spike-hero__label">{texts.deck.spikeDayCaption}</span>
        </div>
      </div>
      <div class="spike-grid">
        <div class="spike-panel anim-rise" style={rise(300)}>
          <p class="panel-label">{texts.deck.spikeParticipants}</p>
          <div class="spike-people">
            {people.map((person) => (
              <span key={person.id} class="spike-person">
                <i aria-hidden="true">{person.initials}</i>
                <span>{person.label}</span>
              </span>
            ))}
          </div>
        </div>
        <div class="spike-panel anim-rise" style={rise(360)}>
          <p class="panel-label">{texts.deck.spikeWords}</p>
          <div class="word-chips">
            {data.unusualWords.length > 0 ? (
              data.unusualWords.slice(0, 4).map((word) => (
                <span key={word.w} class="word-chip word-chip--warm">
                  {word.w} <i>{word.c}</i>
                </span>
              ))
            ) : (
              <span class="panel-empty">{texts.slides.noWords}</span>
            )}
          </div>
        </div>
      </div>
      {data.isFallback && (
        <p class="spike-fallback anim-rise" style={rise(420)}>
          {texts.slides.spikeFallbackNote}
        </p>
      )}
    </div>
  );
}

/* ---------- Words ---------- */

function windowSummary(
  snapshot: NonNullable<WordsData["thenNow"]>["before"],
): string[] {
  const parts: string[] = [];
  if (snapshot.peakHour !== null) {
    parts.push(`${String(Math.round(snapshot.peakHour)).padStart(2, "0")}:00`);
  }
  if (snapshot.medianLength !== null) {
    parts.push(
      `${Math.round(snapshot.medianLength)} ${texts.slides.charsShort}`,
    );
  }
  for (const emoji of snapshot.topEmoji.slice(0, 2)) parts.push(emoji.e);
  for (const word of snapshot.topWords.slice(0, 1)) parts.push(`«${word.w}»`);
  return parts.length > 0 ? parts : [texts.slides.noData];
}

function YoyBlock({
  title,
  cards,
  footnote,
}: {
  title: string;
  cards: readonly YoyCard[];
  footnote: string;
}) {
  if (cards.length === 0) return null;
  return (
    <div class="words-panel words-panel--yoy anim-rise" style={rise(460)}>
      <p class="panel-label">{title}</p>
      <div class="yoy-cards">
        {cards.slice(0, 3).map((card) => (
          <div key={card.code} class="yoy-card">
            <span class="yoy-card__title">{card.title}</span>
            {card.rows.slice(0, 2).map((row) => (
              <span key={row.label} class="yoy-card__row">
                <i>{row.label}</i>
                <b>{row.current}</b>
                <em>{row.delta}</em>
              </span>
            ))}
          </div>
        ))}
      </div>
      <p class="words-footnote">{footnote}</p>
    </div>
  );
}

function WordsSlide({
  slide,
  deck,
  index,
  accentA,
  accentB,
}: {
  slide: DeckSlide & { kind: "words" };
  deck: Deck;
  index: number;
  accentA: string;
  accentB: string;
}) {
  const data: WordsData = slide.data;
  const isDm = deck.mode === "dm";
  const words = data.topWords.slice(0, 6).map((word) => word.w);
  const marquee = `${words.join(" ✦ ")}${words.length > 0 ? " ✦ " : ""}`;
  const hasPair = data.pairWords !== null;
  return (
    <div class="slide-inner slide-words">
      <GradientASCII
        className="slide-bg"
        colors={[accentA, accentB, PALETTE.lilac, PALETTE.peach]}
        opacity={0.52}
        fontSize={19}
        speed={0.8}
      />
      <div class="slide-scrim" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.slides.wordsKicker}
        </span>
        <span class="slide-tag">
          {isDm ? texts.deck.personalChat : texts.deck.groupChat}
        </span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div class="words-hero">
        <p class="slide-kicker anim-rise" style={rise(60)}>
          {texts.slides.topWord}
        </p>
        <div class="words-rotator anim-pop" style={rise(120)}>
          {words.length > 0 ? (
            <RotatingText texts={words} rotationInterval={2200} />
          ) : (
            <span>{texts.slides.noWords}</span>
          )}
        </div>
      </div>
      <div class="words-loop anim-rise" style={rise(180)}>
        <CurvedLoop
          marqueeText={marquee || texts.slides.noWords}
          curveAmount={22}
          speed={1.15}
          color={PALETTE.ink}
          fontSize={25}
        />
      </div>

      {data.topWords.length > 0 && (
        <div class="words-top-strip anim-rise" style={rise(210)}>
          {data.topWords.slice(0, 5).map((word) => (
            <span key={word.w} class="words-top-chip">
              {word.w} <i>{word.c}</i>
            </span>
          ))}
        </div>
      )}
      <div class="words-grid">
        {hasPair && data.pairWords !== null ? (
          <div class="words-panel anim-rise" style={rise(240)}>
            <p class="panel-label">{texts.slides.pairWords}</p>
            <div class="pair-words">
              <div>
                <span class="pair-words__label">{texts.slides.pairShared}</span>
                <div class="word-chips">
                  {data.pairWords.shared.slice(0, 4).map((word) => (
                    <span key={word.w} class="word-chip">
                      {word.w} <i>{word.c}</i>
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <span class="pair-words__label">
                  {texts.slides.pairPersonal}
                </span>
                <div class="word-chips">
                  {data.pairWords.personal.slice(0, 2).flatMap((entry) =>
                    entry.words.slice(0, 2).map((word) => (
                      <span
                        key={`${entry.participantId}-${word.w}`}
                        class="word-chip"
                      >
                        {word.w} <i>{word.c}</i>
                      </span>
                    )),
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div class="words-pair-grid">
            <div class="words-panel anim-rise" style={rise(240)}>
              <p class="panel-label">{texts.slides.born}</p>
              <div class="word-chips">
                {data.born.length > 0 ? (
                  data.born.slice(0, 4).map((word) => (
                    <span key={word.w} class="word-chip word-chip--mint">
                      {word.w} <i>{word.c}</i>
                    </span>
                  ))
                ) : (
                  <span class="panel-empty">{texts.slides.noWords}</span>
                )}
              </div>
            </div>
            <div class="words-panel anim-rise" style={rise(280)}>
              <p class="panel-label">{texts.slides.died}</p>
              <div class="word-chips">
                {data.died.length > 0 ? (
                  data.died.slice(0, 3).map((word) => (
                    <span key={word.w} class="word-chip word-chip--muted">
                      {word.w} <i>{word.c}</i>
                    </span>
                  ))
                ) : (
                  <span class="panel-empty">{texts.slides.noWords}</span>
                )}
              </div>
            </div>
          </div>
        )}

        {data.thenNow !== null && (
          <div
            class="words-panel words-panel--then anim-rise"
            style={rise(320)}
          >
            <p class="panel-label">{texts.slides.thenNow}</p>
            <div class="then-now">
              <div>
                <span class="then-now__label">{texts.slides.thenLabel}</span>
                <span>{windowSummary(data.thenNow.before).join(" · ")}</span>
              </div>
              <span class="then-now__arrow" aria-hidden="true">
                →
              </span>
              <div>
                <span class="then-now__label">{texts.slides.now}</span>
                <span>{windowSummary(data.thenNow.after).join(" · ")}</span>
              </div>
            </div>
          </div>
        )}

        {data.tilt !== null && (
          <div
            class="words-panel words-panel--tilt anim-rise"
            style={rise(380)}
          >
            <p class="panel-label">{texts.slides.tilt}</p>
            <div class="tilt-row">
              <GradientText
                className="tilt-value"
                colors={[accentA, accentB, PALETTE.gold, accentA]}
                animationSpeed={5}
              >
                {data.tilt.label}
              </GradientText>
              <span class="tilt-share">{formatPercent(data.tilt.share)}</span>
            </div>
            <div class="tilt-signs">
              {data.tilt.signs.slice(0, 3).map((sign) => (
                <span key={sign} class="word-chip">
                  {sign}
                </span>
              ))}
            </div>
          </div>
        )}

        {data.yoy !== undefined && (
          <YoyBlock
            title={`${texts.slides.yoy} · ${data.yoy.windowLabel}`}
            cards={data.yoy.cards}
            footnote={data.yoy.anomalyNote ?? data.yoy.footnote}
          />
        )}
      </div>
    </div>
  );
}

/* ---------- Mirror ---------- */

function MirrorSlide({
  slide,
  deck,
  index,
  accentA,
  accentB,
}: {
  slide: DeckSlide & { kind: "mirror" };
  deck: Deck;
  index: number;
  accentA: string;
  accentB: string;
}) {
  const data: MirrorData = slide.data;
  const isDm = deck.mode === "dm";
  const names = new Map(
    data.participants.map((participant) => [participant.id, participant.name]),
  );
  const deckLike = {
    participants: data.participants.map((participant) => ({
      id: participant.id,
      name: participant.name,
      msgCount: participant.msgCount,
    })),
  };
  const cards = data.cards;
  const primary = cards[0];
  const secondary = cards[1];
  const others = cards.slice(isDm ? 2 : 1, isDm ? 4 : 3);
  const labelFor = (id: string | null): string => {
    if (id === null) return texts.slides.unknownPerson;
    const found = names.get(id);
    if (typeof found === "string" && found.trim() !== "") return found;
    const meta = participantMeta(deckLike, id);
    return meta.label;
  };
  const initialsForId = (id: string | null, fallback: string): string => {
    if (id === null) return fallback;
    const meta = participantMeta(deckLike, id);
    if (meta.participant && typeof meta.participant.name === "string") {
      return initialsFor(meta.participant.name, meta.initials);
    }
    return meta.initials;
  };
  const profileOf = (card: MirrorCard) => {
    const label = labelFor(card.participantId);
    const stats: Array<{ label: string; value: string }> = [
      {
        label: texts.slides.fpEmojiPer100,
        value: formatScalar(card.fingerprint.emojiPer100),
      },
      {
        label: texts.slides.fpMedianReply,
        value: formatMedianReply(card.fingerprint.medianReplySec),
      },
      {
        label: texts.slides.fpInitiated,
        value: formatPercent(card.fingerprint.initiatedShare),
      },
      {
        label: texts.slides.fpNight,
        value: formatPercent(card.fingerprint.nightShare),
      },
    ];
    return {
      label,
      initials: initialsForId(card.participantId, label.slice(0, 1) || "•"),
      typeLabel: card.type.label,
      words: (card.favoriteWords ?? []).slice(0, 5).map((word) => word.w),
      stats,
      axes: card.axes.map((axis) => ({
        code: axis.code,
        label: axisLabel(axis.code),
        value: axis.value,
      })),
    };
  };

  return (
    <div class="slide-inner slide-mirror">
      <NeonGlyphs
        className="slide-bg"
        colors={[accentA, accentB, PALETTE.gold]}
        opacity={0.25}
        depth={5}
        cellSize={22}
      />
      <div class="slide-scrim" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.slides.mirrorKicker}
        </span>
        <span class="slide-tag">
          {isDm ? texts.deck.personalChat : texts.deck.groupChat}
        </span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>

      {primary === undefined ? (
        <div class="mirror-empty anim-rise" style={rise(100)}>
          <p>{texts.slides.noData}</p>
        </div>
      ) : (
        <>
          <div class="mirror-heading anim-rise" style={rise(60)}>
            <p class="slide-kicker">{texts.deck.profileLabel}</p>
            <h2 class="mirror-title">
              {isDm ? "Вы вдвоём" : "Вы в этом чате"}
            </h2>
          </div>
          <div class="mirror-card-wrap anim-pop" style={rise(120)}>
            <ProfileCard
              name={profileOf(primary).label}
              initials={profileOf(primary).initials}
              typeLabel={profileOf(primary).typeLabel}
              status={
                primary.superpower === null
                  ? texts.slides.noSuperpower
                  : `${texts.slides.superpower}: ${primary.superpower.label}`
              }
              words={profileOf(primary).words}
              stats={profileOf(primary).stats}
              axes={profileOf(primary).axes}
              accentA={accentA}
              accentB={accentB}
            >
              {primary.became !== null && (
                <div class="mirror-became">
                  <span class="mirror-became__label">
                    {texts.slides.became}
                  </span>
                  <span>
                    {formatScalar(primary.became.before.medianLength)}
                    {texts.slides.charsShort} →{" "}
                    {formatScalar(primary.became.after.medianLength)}
                    {texts.slides.charsShort}
                  </span>
                  {primary.became.after.newWord !== null && (
                    <span>
                      {texts.slides.newWord}: «{primary.became.after.newWord}»
                    </span>
                  )}
                </div>
              )}
            </ProfileCard>
          </div>

          <div class="mirror-bottom">
            {secondary !== undefined ? (
              <div class="mirror-holo anim-pop" style={rise(300)}>
                <HoloCard
                  initials={profileOf(secondary).initials}
                  name={profileOf(secondary).label}
                  label={texts.deck.superpowerOf(profileOf(secondary).label)}
                  hint={
                    secondary.superpower === null
                      ? texts.slides.noSuperpower
                      : `${secondary.superpower.label} · ${formatPercent(secondary.superpower.evidence)}`
                  }
                  accentA={accentA}
                  accentB={accentB}
                >
                  <p class="holo-card__type">
                    {profileOf(secondary).typeLabel}
                  </p>
                </HoloCard>
              </div>
            ) : (
              <div class="mirror-holo anim-pop" style={rise(300)}>
                <HoloCard
                  initials={profileOf(primary).initials}
                  name={profileOf(primary).label}
                  label={texts.deck.superpowerOf(profileOf(primary).label)}
                  hint={
                    primary.superpower === null
                      ? texts.slides.noSuperpower
                      : `${primary.superpower.label} · ${formatPercent(primary.superpower.evidence)}`
                  }
                  accentA={accentB}
                  accentB={accentA}
                />
              </div>
            )}
            <div class="mirror-side anim-rise" style={rise(360)}>
              {otherCards(others, profileOf, labelFor, initialsForId)}
              {data.pairRoles !== null && data.pairRoles.length > 0 && (
                <div class="mirror-roles">
                  <p class="panel-label">{texts.slides.pairRoles}</p>
                  {data.pairRoles.slice(0, 2).map((role) => (
                    <p key={role.participantId} class="mirror-role">
                      <strong>{labelFor(role.participantId)}</strong>
                      <span>{role.role}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function formatMedianReply(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return texts.slides.emptyValue;
  if (value < 60) return `${Math.round(value)} ${texts.slides.secShort}`;
  return `${Math.round(value / 60)} ${texts.slides.minShort}`;
}

function otherCards(
  cards: readonly MirrorCard[],
  profileOf: (card: MirrorCard) => {
    label: string;
    initials: string;
    typeLabel: string;
  },
  labelFor: (id: string | null) => string,
  initialsForId: (id: string | null, fallback: string) => string,
) {
  if (cards.length === 0) return null;
  return (
    <div class="mirror-more">
      <p class="panel-label">{texts.deck.mirrorMore}</p>
      {cards.map((card) => {
        const profile = profileOf(card);
        return (
          <div key={card.participantId} class="mirror-mini">
            <span class="mirror-mini__avatar" aria-hidden="true">
              {initialsForId(card.participantId, profile.initials)}
            </span>
            <div>
              <span class="mirror-mini__name">
                {labelFor(card.participantId)}
              </span>
              <span class="mirror-mini__type">{card.type.label}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Finale ---------- */

function LazyPass({
  name,
  subtitle,
  initials,
  stats,
  accentA,
  accentB,
}: {
  name: string;
  subtitle: string;
  initials: string;
  stats: Array<{ label: string; value: string }>;
  accentA: string;
  accentB: string;
}) {
  const [LanyardComponent, setLanyardComponent] =
    useState<ComponentType<LanyardProps> | null>(null);
  const [useFallback, setUseFallback] = useState(false);
  useEffect(() => {
    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const narrow = window.innerWidth <= 640;
    if (reduce || narrow) {
      setUseFallback(true);
      return;
    }
    let active = true;
    void import("../reactbits/Lanyard.tsx")
      .then((mod) => {
        if (active) setLanyardComponent(() => mod.default);
      })
      .catch(() => {
        if (active) setUseFallback(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (LanyardComponent !== null && !useFallback) {
    const Pass = LanyardComponent;
    return (
      <Pass
        name={name}
        subtitle={subtitle}
        initials={initials}
        badge={texts.deck.finalePass}
        stats={stats}
        accentA={accentA}
        accentB={accentB}
      />
    );
  }
  return (
    <ReflectiveCard
      name={name}
      initials={initials}
      role={subtitle}
      badge="Telegram Wrapped 2026"
      stats={stats}
      accentA={accentA}
      accentB={accentB}
      webcam={false}
      className="finale-reflective"
    />
  );
}

function FinaleSlide({
  slide,
  deck,
  index,
  accentA,
  accentB,
  onShare,
  canShare,
  shareBusy,
}: {
  slide: DeckSlide & { kind: "finale" };
  deck: Deck;
  index: number;
  accentA: string;
  accentB: string;
  onShare?: (() => void) | undefined;
  canShare?: boolean | undefined;
  shareBusy?: boolean | undefined;
}) {
  const data: FinaleData = slide.data;
  const isDm = deck.mode === "dm";
  const chatTitle = deck.chatTitle ?? (isDm ? "Ваш личный чат" : "Ваш чат");
  const summaryStats = data.summary.slice(0, 4).map((item) => ({
    label: item.label,
    value: formatScalar(item.value),
  }));
  const passName = chatTitle;
  const passSubtitle = isDm
    ? `${deck.year} · ${texts.deck.personalChat}`
    : `${deck.year} · ${texts.deck.groupChat}`;
  const initials = initialsFor(passName, "✦");
  const tracks = deck.tracks.slice(0, 3);
  return (
    <div class="slide-inner slide-finale">
      <LightTunnel
        className="slide-bg slide-bg--full"
        colors={[accentA, accentB, PALETTE.gold]}
        opacity={0.75}
        speed={1}
      />
      <div class="slide-scrim" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.slides.finaleKicker}
        </span>
        <span class="slide-tag">{String(deck.year)}</span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div class="finale-heading anim-rise" style={rise(60)}>
        <p class="slide-kicker">{texts.deck.finalePass}</p>
        <h2 class="finale-title">{chatTitle}</h2>
      </div>

      <div class="finale-pass anim-pop" style={rise(140)}>
        <LazyPass
          name={passName}
          subtitle={passSubtitle}
          initials={initials}
          stats={summaryStats.map((item) => ({
            label: item.label,
            value: item.value,
          }))}
          accentA={accentA}
          accentB={accentB}
        />
      </div>

      <div class="finale-meta anim-rise" style={rise(320)}>
        <p class="finale-hint">{texts.deck.lanyardHint}</p>
        {tracks.length > 0 ? (
          <div class="finale-tracks">
            <p class="panel-label">{texts.slides.finaleTracks}</p>
            <div class="track-chips">
              {tracks.map((track) => (
                <span key={track.id} class="track-chip">
                  {track.artist} — {track.title}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <p class="finale-no-tracks">{texts.slides.finaleNoTracks}</p>
        )}
        <div class="finale-actions">
          {canShare === true && onShare !== undefined && (
            <SpecularButton
              className="specular-button--solid"
              type="button"
              size="md"
              data-nav-ignore="true"
              disabled={shareBusy}
              tint={PALETTE.peach}
              tintOpacity={0.95}
              textColor={PALETTE.darkInk}
              lineColor={PALETTE.ink}
              onClick={onShare}
            >
              {texts.deck.shareOutro}
            </SpecularButton>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- Record fallback ---------- */

function RecordSlide({
  slide,
  index,
  accentA,
  accentB,
}: {
  slide: DeckSlide & { kind: "record" };
  index: number;
  accentA: string;
  accentB: string;
}) {
  const data: RecordData = slide.data;
  return (
    <div class="slide-inner slide-record">
      <GradientASCII
        className="slide-bg"
        colors={[accentA, accentB, PALETTE.lilac]}
        opacity={0.42}
        fontSize={21}
        speed={0.7}
      />
      <div class="slide-scrim" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {slide.title}
        </span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div class="record-heading anim-rise" style={rise(60)}>
        <p class="slide-kicker">{texts.slides.recordKicker}</p>
        <h2 class="record-title">
          <GradientText
            colors={[accentA, PALETTE.ink, accentB, accentA]}
            animationSpeed={5}
          >
            {texts.slides.recordKicker}
          </GradientText>
        </h2>
      </div>
      <div class="record-grid">
        {data.records.slice(0, 4).map((record, i) => (
          <div
            key={`${record.code}-${i}`}
            class="record-tile anim-pop"
            style={
              {
                ...rise(130 + i * 80),
                "--tile-a": accentA,
                "--tile-b": accentB,
              } as CSSProperties
            }
          >
            <span class="record-tile__value">{formatScalar(record.value)}</span>
            <span class="record-tile__label">{record.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Switch ---------- */

export interface SlideDomProps {
  slide: DeckSlide;
  deck: Deck;
  index: number;
  riddleRevealed: boolean;
  riddleRemainingMs: number | null;
  onRevealRiddle: () => void;
  onShare?: (() => void) | undefined;
  canShare?: boolean | undefined;
  shareBusy?: boolean | undefined;
}

export function SlideDom({
  slide,
  deck,
  index,
  riddleRevealed,
  riddleRemainingMs,
  onRevealRiddle,
  onShare,
  canShare,
  shareBusy,
}: SlideDomProps) {
  const [accentA, accentB] = accentsForSlide(index);
  const transition = transitionForSlide(index);
  return (
    <div
      class={`deck-slide deck-slide--${slide.kind} slide-enter--${transition}`}
      data-slide-kind={slide.kind}
      data-slide-index={index}
      style={
        {
          "--accent-a": accentA,
          "--accent-b": accentB,
        } as CSSProperties
      }
    >
      {slide.kind === "prologue" ? (
        <PrologueSlide
          slide={slide}
          deck={deck}
          index={index}
          accentA={accentA}
          accentB={accentB}
        />
      ) : slide.kind === "chapter" ? (
        <ChapterSlide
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
      ) : slide.kind === "spikeDay" ? (
        <SpikeDaySlide
          slide={slide}
          deck={deck}
          index={index}
          accentA={accentA}
          accentB={accentB}
        />
      ) : slide.kind === "words" ? (
        <WordsSlide
          slide={slide}
          deck={deck}
          index={index}
          accentA={accentA}
          accentB={accentB}
        />
      ) : slide.kind === "mirror" ? (
        <MirrorSlide
          slide={slide}
          deck={deck}
          index={index}
          accentA={accentA}
          accentB={accentB}
        />
      ) : slide.kind === "finale" ? (
        <FinaleSlide
          slide={slide}
          deck={deck}
          index={index}
          accentA={accentA}
          accentB={accentB}
          onShare={onShare}
          canShare={canShare}
          shareBusy={shareBusy}
        />
      ) : (
        <RecordSlide
          slide={slide}
          index={index}
          accentA={accentA}
          accentB={accentB}
        />
      )}
    </div>
  );
}
