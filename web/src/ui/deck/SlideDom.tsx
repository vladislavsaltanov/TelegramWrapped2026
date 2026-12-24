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
  LightTunnel,
  LineSpiral,
  NeonGlyphs,
  PixelCard,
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
        className="slide-bg"
        colors={[accentA, accentB, PALETTE.gold, PALETTE.ice]}
        opacity={0.62}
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

      <div class="prologue-hero">
        <p class="slide-kicker anim-rise" style={rise(60)}>
          {slide.title}
        </p>
        <div class="prologue-year anim-pop" style={rise(120)}>
          <ShinyText
            text={String(deck.year)}
            color={PALETTE.ink}
            shineColor={accentA}
            speed={3.5}
          />
        </div>
        <h2 class="prologue-title anim-rise" style={rise(180)}>
          {chatTitle}
        </h2>
        <p class="prologue-rotating anim-rise" style={rise(240)}>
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
                <div class="prologue-person__top">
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
              fontSize={23}
            />
          </div>
        </>
      ) : (
        topVoices.length > 0 && (
          <div class="prologue-voices anim-rise" style={rise(300)}>
            <p class="panel-label">{texts.deck.topVoice}</p>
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

      <div class="prologue-numbers">
        <div class="prologue-total anim-rise" style={rise(360)}>
          <span class="prologue-total__value">
            <Counter value={data.msgCount} locale="ru-RU" duration={1.35} />
          </span>
          <span class="prologue-total__label">{texts.slides.messages}</span>
        </div>
        <div class="prologue-stats anim-rise" style={rise(440)}>
          <div class="prologue-stat">
            <span class="prologue-stat__value">
              <CountUp to={data.activeDays} duration={1.6} />
            </span>
            <span class="prologue-stat__label">{texts.slides.activeDays}</span>
          </div>
          <div class="prologue-stat">
            <span class="prologue-stat__value">
              <CountUp to={data.participantCount} duration={1.6} />
            </span>
            <span class="prologue-stat__label">
              {texts.slides.participants}
            </span>
          </div>
        </div>
        {data.firstMessage !== null && (
          <p class="prologue-foot anim-rise" style={rise(520)}>
            <span>{texts.deck.firstMessage}</span>
            <strong>{fmtDay(data.firstMessage.day)}</strong>
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------- Chapter ---------- */

function formatDayCount(from: string, to: string): string {
  return `${fmtDay(from)} — ${fmtDay(to)}`;
}

function ChapterSlide({
  slide,
  deck,
  index,
}: {
  slide: DeckSlide & { kind: "chapter" };
  deck: Deck;
  index: number;
}) {
  const data: ChapterData = slide.data;
  const roman =
    texts.slides.roman[data.chapterIndex] ?? String(data.chapterIndex + 1);
  const title = slide.title.trim() !== "" ? slide.title : data.name;
  const leader = participantMeta(deck, data.topParticipantId);
  const isDm = deck.mode === "dm";
  const topWords = data.topWords.slice(0, 4);
  const maxTopCount = topWords.reduce((max, word) => Math.max(max, word.c), 1);
  return (
    <div class="slide-inner slide-chapter">
      <Topography
        className="slide-bg chapter-contours"
        color={PALETTE.darkInk}
        secondaryColor={PALETTE.darkInk}
        lineCount={18}
        lineWidth={0.22}
        speed={0.2}
        opacity={0.26}
      />
      <span class="chapter-ghost" aria-hidden="true">
        {roman}
      </span>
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

      <div class="chapter-lead">
        <p class="slide-kicker anim-rise" style={rise(60)}>
          {isDm ? texts.deck.chapterNumber(roman) : texts.slides.chapterKicker}
        </p>
        <h2 class="chapter-title anim-rise" style={rise(90)}>
          {title}
        </h2>
        <p class="chapter-period anim-rise" style={rise(120)}>
          {fmtDay(data.period.from)} — {fmtDay(data.period.to)}
        </p>
      </div>

      <div class="chapter-hero anim-pop" style={rise(140)}>
        <span
          class="chapter-hero__value"
          data-digits={String(data.msgCount).length}
        >
          <CountUp to={data.msgCount} duration={1.4} separator=" " />
        </span>
        <span class="chapter-hero__label">{texts.deck.chapterMessages}</span>
      </div>

      <div class="chapter-leader anim-rise" style={rise(190)}>
        <span class="chapter-leader__avatar" aria-hidden="true">
          {leader.initials}
        </span>
        <span class="chapter-leader__label">{texts.slides.topParticipant}</span>
        <strong class="chapter-leader__name">{leader.label}</strong>
      </div>

      <div
        class={`chapter-data${data.record === null ? " chapter-data--single" : ""}`}
      >
        <div class="chapter-words anim-rise" style={rise(240)}>
          <p class="panel-label">{texts.deck.chapterWord}</p>
          {topWords.length > 0 ? (
            <div class="chapter-word-list">
              {topWords.map((word, wordIndex) => (
                <div
                  key={word.w}
                  class={`chapter-word${wordIndex === 0 ? " is-top" : ""}`}
                >
                  <span class="chapter-word__rank" aria-hidden="true">
                    0{wordIndex + 1}
                  </span>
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
          <div class="chapter-record anim-rise" style={rise(300)}>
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
        opacity={0.9}
        speed={1}
      />
      <PixelCard
        className="riddle-field"
        colors={[accentA, accentB, PALETTE.ink]}
        gap={11}
        speed={0.9}
        opacity={0.65}
      />
      <div class="slide-scrim slide-scrim--soft" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.slides.riddleKicker}
        </span>
        <span class="slide-tag">{slide.title}</span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>

      <div class="riddle-content">
        <p class="slide-kicker anim-rise" style={rise(60)}>
          {slide.title}
        </p>
        <h2 class="riddle-question anim-rise" style={rise(100)}>
          {data.question}
        </h2>
        <div
          class={`riddle-options ${data.options.length <= 2 ? "riddle-options--wide" : ""} anim-rise`}
          style={rise(170)}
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
          <div class="riddle-reveal anim-rise" role="status" style={rise(220)}>
            <p class="riddle-reveal__label">{texts.slides.riddleAnswer}</p>
            <p class="riddle-reveal__text">{data.reveal}</p>
          </div>
        ) : (
          <div class="riddle-wait anim-rise" style={rise(220)}>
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
        className="slide-bg heatwave-field"
        colors={[
          PALETTE.bg2,
          accentA,
          accentB,
          PALETTE.rose,
          PALETTE.lilac,
          PALETTE.gold,
          PALETTE.bg,
        ]}
        opacity={0.98}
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

      <div class="spike-heading anim-rise" style={rise(60)}>
        <p class="slide-kicker">{slide.title}</p>
        <div class="spike-date anim-pop" style={rise(100)}>
          <GradientText
            colors={[PALETTE.ink, accentA, PALETTE.gold, accentB, PALETTE.ink]}
            animationSpeed={5}
          >
            {fmtDay(data.day)}
          </GradientText>
        </div>
      </div>

      <div class="spike-hero anim-pop" style={rise(160)}>
        <span
          class="spike-hero__value"
          data-digits={String(data.msgCount).length}
        >
          <Counter value={data.msgCount} locale="ru-RU" duration={1.5} />
        </span>
        <span class="spike-hero__label">{texts.deck.spikeDayCaption}</span>
      </div>

      <div class="spike-meta">
        <div class="spike-meta__row anim-rise" style={rise(320)}>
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
        <div class="spike-meta__row anim-rise" style={rise(370)}>
          <p class="panel-label">{texts.deck.spikeWords}</p>
          <div class="word-chips">
            {data.unusualWords.length > 0 ? (
              data.unusualWords.slice(0, 4).map((word) => (
                <span key={word.w} class="word-chip">
                  {word.w} <i>{formatNumber(word.c)}</i>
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
    <div class="words-block words-block--yoy anim-rise" style={rise(460)}>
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
        colors={[accentA, accentB, PALETTE.lilac, PALETTE.ice]}
        opacity={0.85}
        fontSize={20}
        speed={0.8}
      />
      <div class="slide-scrim slide-scrim--soft" aria-hidden="true" />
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
        <div class="words-rotator anim-pop" style={rise(100)}>
          {words.length > 0 ? (
            <RotatingText texts={words} rotationInterval={2200} />
          ) : (
            <span>{texts.slides.noWords}</span>
          )}
        </div>
      </div>
      <div class="words-loop anim-rise" style={rise(160)}>
        <CurvedLoop
          marqueeText={marquee || texts.slides.noWords}
          curveAmount={24}
          speed={1.15}
          color={PALETTE.ink}
          fontSize={27}
        />
      </div>

      {data.topWords.length > 0 && (
        <div class="words-rank anim-rise" style={rise(200)}>
          {data.topWords.slice(0, 5).map((word, wordIndex) => (
            <span
              key={word.w}
              class={`words-rank__item${wordIndex === 0 ? " is-top" : ""}`}
            >
              {word.w} <i>{formatNumber(word.c)}</i>
            </span>
          ))}
        </div>
      )}

      <div class="words-body">
        {hasPair && data.pairWords !== null ? (
          <div
            class="words-block words-block--pair anim-rise"
            style={rise(240)}
          >
            <p class="panel-label">{texts.slides.pairWords}</p>
            <div class="pair-words">
              <div>
                <span class="pair-words__label">{texts.slides.pairShared}</span>
                <div class="word-chips">
                  {data.pairWords.shared.slice(0, 4).map((word) => (
                    <span key={word.w} class="word-chip">
                      {word.w} <i>{formatNumber(word.c)}</i>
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
                        {word.w} <i>{formatNumber(word.c)}</i>
                      </span>
                    )),
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div
            class="words-block words-block--life anim-rise"
            style={rise(240)}
          >
            <div>
              <p class="panel-label">{texts.slides.born}</p>
              <div class="word-chips">
                {data.born.length > 0 ? (
                  data.born.slice(0, 4).map((word) => (
                    <span key={word.w} class="word-chip">
                      {word.w} <i>{formatNumber(word.c)}</i>
                    </span>
                  ))
                ) : (
                  <span class="panel-empty">{texts.slides.noWords}</span>
                )}
              </div>
            </div>
            <div>
              <p class="panel-label">{texts.slides.died}</p>
              <div class="word-chips">
                {data.died.length > 0 ? (
                  data.died.slice(0, 3).map((word) => (
                    <span key={word.w} class="word-chip word-chip--muted">
                      {word.w} <i>{formatNumber(word.c)}</i>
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
            class="words-block words-block--then anim-rise"
            style={rise(300)}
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
            class="words-block words-block--tilt anim-rise"
            style={rise(360)}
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
    return participantMeta(deckLike, id).label;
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
    return {
      label,
      initials: initialsForId(card.participantId, label.slice(0, 1) || "•"),
      typeLabel: card.type.label,
      words: (card.favoriteWords ?? []).slice(0, 5).map((word) => word.w),
      stats: [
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
      ],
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
        colors={[accentA, accentB, PALETTE.gold, PALETTE.ice]}
        opacity={0.62}
        depth={5}
        cellSize={22}
      />
      <div class="slide-scrim slide-scrim--soft" aria-hidden="true" />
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
            <h2 class="mirror-title">{isDm ? "Вы вдвоём" : "Портрет года"}</h2>
          </div>

          <div class="mirror-primary anim-rise" style={rise(120)}>
            <div class="mirror-person">
              <span class="mirror-person__name">
                {profileOf(primary).label}
              </span>
              <span class="mirror-person__type">
                {profileOf(primary).typeLabel}
              </span>
            </div>
            <p class="mirror-superpower">
              <span class="mirror-superpower__label">
                {texts.slides.superpower}
              </span>
              <strong>
                {primary.superpower === null
                  ? texts.slides.noSuperpower
                  : primary.superpower.label}
              </strong>
            </p>
            {profileOf(primary).words.length > 0 && (
              <div class="mirror-words">
                {profileOf(primary).words.map((word) => (
                  <span key={word}>{word}</span>
                ))}
              </div>
            )}
            <dl class="mirror-stats">
              {profileOf(primary).stats.map((stat) => (
                <div key={stat.label} class="mirror-stat">
                  <dt>{stat.label}</dt>
                  <dd>{stat.value}</dd>
                </div>
              ))}
            </dl>
            <div class="mirror-axes">
              {profileOf(primary)
                .axes.slice(0, 7)
                .map((axis) => {
                  const percent = Math.round(
                    Math.min(1, Math.max(0, axis.value)) * 100,
                  );
                  return (
                    <div key={axis.code} class="mirror-axis">
                      <span class="mirror-axis__label">{axis.label}</span>
                      <span class="mirror-axis__track">
                        <i style={{ width: `${percent}%` }} />
                      </span>
                      <span class="mirror-axis__value">{percent}</span>
                    </div>
                  );
                })}
            </div>
            {primary.became !== null && (
              <div class="mirror-became">
                <span class="mirror-became__label">{texts.slides.became}</span>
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
          </div>

          <div class="mirror-rest">
            {secondary !== undefined && (
              <div class="mirror-secondary anim-rise" style={rise(300)}>
                <div class="mirror-person mirror-person--small">
                  <span class="mirror-person__name">
                    {profileOf(secondary).label}
                  </span>
                  <span class="mirror-person__type">
                    {profileOf(secondary).typeLabel}
                  </span>
                </div>
                <p class="mirror-secondary__super">
                  {secondary.superpower === null
                    ? texts.slides.noSuperpower
                    : `${secondary.superpower.label} · ${formatPercent(secondary.superpower.evidence)}`}
                </p>
                {profileOf(secondary).words.length > 0 && (
                  <div class="mirror-words mirror-words--small">
                    {profileOf(secondary).words.map((word) => (
                      <span key={word}>{word}</span>
                    ))}
                  </div>
                )}
              </div>
            )}
            {otherCards(others, profileOf, labelFor, initialsForId)}
            {data.pairRoles !== null && data.pairRoles.length > 0 && (
              <div class="mirror-roles anim-rise" style={rise(360)}>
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
    typeLabel: string;
  },
  labelFor: (id: string | null) => string,
  initialsForId: (id: string | null, fallback: string) => string,
) {
  if (cards.length === 0) return null;
  return (
    <div class="mirror-more anim-rise" style={rise(340)}>
      <p class="panel-label">{texts.deck.mirrorMore}</p>
      <div class="mirror-more__list">
        {cards.map((card) => {
          const profile = profileOf(card);
          return (
            <span key={card.participantId} class="mirror-more__item">
              <i aria-hidden="true">
                {initialsForId(card.participantId, profile.label.slice(0, 1))}
              </i>
              <strong>{labelFor(card.participantId)}</strong>
              <span>{profile.typeLabel}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Finale / award ---------- */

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
      <TiltedCard className="award-tilt" maxTiltDeg={7}>
        <Pass
          name={name}
          subtitle={subtitle}
          initials={initials}
          badge={texts.deck.finalePass}
          stats={stats}
          accentA={accentA}
          accentB={accentB}
        />
      </TiltedCard>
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
        className="slide-bg"
        colors={[accentA, accentB, PALETTE.rose, PALETTE.gold]}
        opacity={0.94}
        speed={1}
      />
      <div class="slide-scrim slide-scrim--top" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {texts.slides.finaleKicker}
        </span>
        <span class="slide-tag">{String(deck.year)}</span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div class="finale-heading">
        <p class="slide-kicker anim-rise" style={rise(60)}>
          {texts.deck.awardKicker}
        </p>
        <h2 class="finale-title anim-rise" style={rise(90)}>
          {chatTitle}
        </h2>
      </div>

      <div class="finale-pass anim-pop" style={rise(140)}>
        <LazyPass
          name={passName}
          subtitle={passSubtitle}
          initials={initials}
          stats={summaryStats}
          accentA={accentA}
          accentB={accentB}
        />
      </div>
      <p class="finale-hint anim-rise" style={rise(280)}>
        {texts.deck.lanyardHint}
      </p>

      <div class="finale-meta anim-rise" style={rise(320)}>
        {tracks.length > 0 ? (
          <div class="finale-tracks">
            <p class="panel-label">{texts.slides.finaleTracks}</p>
            <div class="finale-track-list">
              {tracks.map((track) => (
                <span key={track.id} class="finale-track">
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
        opacity={0.66}
        fontSize={21}
        speed={0.7}
      />
      <div class="slide-scrim slide-scrim--soft" aria-hidden="true" />
      <div class="slide-topline" style={rise(0)}>
        <span class="slide-brand">
          <span class="slide-brand__dot" aria-hidden="true" />
          {slide.title}
        </span>
        <span class="slide-index">{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div class="record-heading">
        <p class="slide-kicker anim-rise" style={rise(60)}>
          {texts.slides.recordKicker}
        </p>
        <h2 class="record-title anim-rise" style={rise(90)}>
          <GradientText
            colors={[accentA, PALETTE.ink, accentB, accentA]}
            animationSpeed={5}
          >
            {texts.slides.recordKicker}
          </GradientText>
        </h2>
      </div>
      <div class="record-list">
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
        <ChapterSlide slide={slide} deck={deck} index={index} />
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
      ) : slide.kind === "record" ? (
        <RecordSlide
          slide={slide}
          index={index}
          accentA={accentA}
          accentB={accentB}
        />
      ) : null}
    </div>
  );
}
