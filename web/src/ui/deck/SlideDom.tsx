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
import {
  accentPair,
  type FieldTone,
  fieldForSlide,
  PALETTE,
  transitionForSlide,
} from "../theme.ts";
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

function parseDayMs(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return Date.UTC(year ?? 2026, (month ?? 1) - 1, date ?? 15, 12);
}

/** Доля года 0..1 — горизонт тепловой волны на слайде всплеска. */
function dayOfYearFraction(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  if (year === undefined || month === undefined) return 0.5;
  if (date === undefined) return (month - 1 + 0.5) / 12;
  const start = Date.UTC(year, 0, 1);
  const days = (Date.UTC(year + 1, 0, 1) - start) / 86400000;
  return Math.min(
    1,
    Math.max(0, (parseDayMs(day) - start) / (days * 86400000)),
  );
}

function daysInPeriod(deck: Deck): number {
  return Math.max(
    1,
    Math.round(
      (parseDayMs(deck.period.to) - parseDayMs(deck.period.from)) / 86400000,
    ) + 1,
  );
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

/** Стабильный seed мозаики из id участника. */
function seedOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash % 100000);
}

/** Уникальные буквы строки — поток глифов мозаики. */
function glyphChars(text: string): string {
  return Array.from(
    new Set(text.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase()),
  ).join("");
}

function fieldVars(tone: FieldTone): CSSProperties {
  return {
    "--field": tone.field,
    "--field-2": tone.fieldEnd,
    "--ink": tone.ink,
    "--soft-ink": tone.softInk,
    "--tone-accent": tone.accent,
    "--tone-second": tone.second,
    ...(tone.dark ? { "--dark-field": "1" } : {}),
  } as CSSProperties;
}

/* ---------- 1. Пролог: диагональный баланс пары, год-монолит ---------- */

function PrologueSlide({
  slide,
  deck,
}: {
  slide: DeckSlide & { kind: "prologue" };
  deck: Deck;
  index: number;
}) {
  const data: PrologueData = slide.data;
  const isDm = deck.mode === "dm";
  const chatTitle = deck.chatTitle ?? (isDm ? "Ваш личный чат" : "Ваш чат");
  const balance = data.balance ?? [];
  const duoPeople = balance.slice(0, 2).map((entry) => ({
    ...entry,
    ...participantMeta(deck, entry.participantId),
  }));
  const topVoices = deck.participants.slice(0, 3).map((participant) => ({
    participant,
    label: participantLabel(deck, participant.id),
  }));
  const rotating = isDm
    ? ["только ваше", "слово за слово", "ваш личный год"]
    : ["год вашей беседы", "год общих шуток", "ваш год в чате"];
  const duo = isDm && duoPeople.length === 2;
  const shareA = duo ? Math.round((duoPeople[0]?.msgShare ?? 0.5) * 100) : 50;
  const loopText = duo
    ? `${duoPeople.map((p) => p.label).join(" ✦ ")} ✦ ${deck.year} ✦ `
    : `${chatTitle} ✦ ${deck.year} ✦ ${texts.slides.messages} ✦ `;
  return (
    <div class="slide-inner slide-prologue">
      {duo ? (
        <div class="prologue-split" aria-hidden="true">
          <span
            class="prologue-half prologue-half--a"
            style={{
              clipPath: `polygon(0 0, ${shareA}% 0, ${shareA - 8}% 100%, 0 100%)`,
            }}
          />
          <span
            class="prologue-half prologue-half--b"
            style={{
              clipPath: `polygon(${shareA}% 0, 100% 0, 100% 100%, ${shareA - 8}% 100%)`,
            }}
          />
          <GradientASCII
            className="prologue-glyphs"
            colors={[PALETTE.brick, PALETTE.honey, PALETTE.apricot]}
            characters={glyphChars(`${chatTitle} ${deck.year}`)}
            opacity={0.24}
            fontSize={18}
            speed={0.45}
          />
        </div>
      ) : (
        <>
          <NeonGlyphs
            className="slide-bg"
            colors={[PALETTE.brick, PALETTE.honey, PALETTE.mint]}
            characters={glyphChars(`${chatTitle} ${deck.year}`)}
            opacity={0.34}
            depth={3}
            cellSize={26}
          />
          <Topography
            className="slide-bg prologue-contours"
            color={PALETTE.brick}
            secondaryColor={PALETTE.honey}
            lineCount={13}
            lineWidth={0.2}
            speed={0.18}
            opacity={0.22}
          />
        </>
      )}

      <div class="prologue-hero">
        <p class="slide-label anim-rise" style={rise(60)}>
          {slide.title}
        </p>
        <div class="prologue-year anim-pop" style={rise(110)}>
          <ShinyText
            text={String(deck.year)}
            color={PALETTE.ink}
            shineColor={PALETTE.honey}
            speed={3.2}
          />
        </div>
        <h2 class="prologue-title anim-rise" style={rise(180)}>
          {chatTitle}
        </h2>
        <p class="prologue-rotating anim-rise" style={rise(230)}>
          <RotatingText texts={rotating} rotationInterval={2400} />
        </p>
      </div>

      {duo ? (
        <div class="prologue-duo anim-rise" style={rise(290)}>
          {duoPeople.map((person) => (
            <div key={person.participantId} class="prologue-person">
              <span class="prologue-person__name">{person.label}</span>
              <strong class="prologue-person__share">
                {formatPercent(person.msgShare)}
              </strong>
              <p class="prologue-person__meta">
                {formatPercent(person.wordShare)} {texts.slides.wordsShort}
              </p>
            </div>
          ))}
          <p class="prologue-duo__note">{texts.deck.balanceHint}</p>
        </div>
      ) : (
        topVoices.length > 0 && (
          <p class="prologue-voices anim-rise" style={rise(290)}>
            <span class="slide-label">{texts.deck.topVoice}</span>{" "}
            {topVoices.map((person, i) => (
              <span
                key={person.participant.id}
                class={i === 0 ? "is-first" : ""}
              >
                {person.label}
              </span>
            ))}
          </p>
        )
      )}

      <div class="prologue-loop anim-rise" style={rise(340)}>
        <CurvedLoop
          marqueeText={loopText}
          curveAmount={18}
          speed={0.9}
          color={duo ? PALETTE.ink : PALETTE.brick}
          fontSize={22}
        />
      </div>

      <div class="prologue-facts">
        <div class="prologue-total anim-rise" style={rise(400)}>
          <span class="prologue-total__value">
            <Counter value={data.msgCount} locale="ru-RU" duration={1.4} />
          </span>
          <span class="prologue-total__label">{texts.slides.messages}</span>
        </div>
        <p class="prologue-line anim-rise" style={rise(460)}>
          <strong>
            <CountUp to={data.activeDays} duration={1.5} />
          </strong>{" "}
          {texts.slides.activeDays},{" "}
          <strong>
            <CountUp to={data.participantCount} duration={1.5} />
          </strong>{" "}
          {texts.slides.participants}
        </p>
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

/* ---------- 2. Глава I: бумажное поле, контуры, лестница слов ---------- */

function ChapterOneSlide({
  slide,
  deck,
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
  const lineCount = 12 + Math.round(10 * Math.min(1, data.msgCount / 6000));
  return (
    <div class="slide-inner slide-chapter slide-chapter--one">
      <Topography
        className="slide-bg chapter-contours"
        color={PALETTE.brick}
        secondaryColor={PALETTE.honey}
        lineCount={lineCount}
        lineWidth={0.24}
        speed={0.2}
        opacity={0.32}
      />
      <GradientASCII
        className="slide-bg chapter-ascii"
        colors={[PALETTE.brick, PALETTE.honey]}
        characters={topWords.map((word) => word.w).join(" ")}
        opacity={0.18}
        fontSize={19}
        speed={0.4}
      />

      <div class="chapter-lead">
        <p class="slide-label anim-rise" style={rise(60)}>
          {isDm ? texts.deck.chapterNumber(roman) : texts.slides.chapterKicker}{" "}
          <span class="chapter-period">
            {fmtDay(data.period.from)} — {fmtDay(data.period.to)}
          </span>
        </p>
        <h2 class="chapter-title anim-rise" style={rise(110)}>
          {title}
        </h2>
      </div>

      <div class="chapter-one__count anim-pop" style={rise(160)}>
        <span
          class="chapter-one__value"
          data-digits={String(data.msgCount).length}
        >
          <CountUp to={data.msgCount} duration={1.4} separator=" " />
        </span>
        <span class="slide-label">{texts.deck.chapterMessages}</span>
      </div>

      {data.topParticipantId !== null && (
        <p class="chapter-leader anim-rise" style={rise(220)}>
          <span class="slide-label">{texts.slides.topParticipant}</span>
          <strong>{leader.label}</strong>
        </p>
      )}

      <div
        class="chapter-one__ruler anim-rise"
        style={rise(250)}
        aria-hidden="true"
      >
        {Array.from({ length: 12 }, (_, month) => {
          const [fromY, fromM] = data.period.from.split("-").map(Number);
          const [toY, toM] = data.period.to.split("-").map(Number);
          const active =
            fromY !== undefined &&
            toY !== undefined &&
            fromM !== undefined &&
            toM !== undefined &&
            month + 1 >= fromM &&
            month + 1 <= toM &&
            fromY === toY;
          return <i key={month} class={active ? "is-active" : ""} />;
        })}
      </div>

      <div class="chapter-stairs anim-rise" style={rise(280)}>
        <p class="slide-label">{texts.deck.chapterWord}</p>
        {topWords.length > 0 ? (
          <div class="chapter-stairs__list">
            {topWords.map((word, wordIndex) => (
              <span
                key={word.w}
                class="chapter-stair"
                style={{
                  fontSize: `${(7.2 - wordIndex * 1.4).toFixed(1)}cqw`,
                }}
              >
                {word.w}
                <i>{formatNumber(word.c)}</i>
              </span>
            ))}
          </div>
        ) : (
          <span class="slide-label">{texts.slides.noWords}</span>
        )}
      </div>

      <div class="chapter-foot anim-rise" style={rise(380)}>
        {data.record !== null && (
          <p class="chapter-record">
            <span class="slide-label">{texts.deck.chapterRecord}</span>
            <strong>{formatScalar(data.record.value)}</strong>
            <span>
              {data.record.label}
              {data.record.participantId !== null
                ? `, ${participantLabel(deck, data.record.participantId)}`
                : ""}
            </span>
          </p>
        )}
        <p class="chapter-memory">
          <span class="slide-label">{texts.deck.chapterMemory}</span>
          <strong>{fmtDay(data.spikeMemory?.day ?? data.period.from)}</strong>
          <span>
            {formatNumber(data.spikeMemory?.msgCount ?? data.msgCount)}{" "}
            {texts.slides.messages}
          </span>
        </p>
      </div>
    </div>
  );
}

/* ---------- 3 & 6. Загадки: две несхожие сцены, спираль и ночной лист ---------- */

function RiddleSlideView({
  slide,
  deck,
  index,
  accentA,
  accentB,
  revealed,
  remainingMs,
  onReveal,
}: {
  slide: DeckSlide & { kind: "riddle" };
  deck: Deck;
  index: number;
  accentA: string;
  accentB: string;
  revealed: boolean;
  remainingMs: number | null;
  onReveal: () => void;
}) {
  const data: RiddleData = slide.data;
  const night = index === 5 || data.riddle === "nightOwl";
  const totalMs = Math.max(1000, (data.revealAfterSec || 15) * 1000);
  const remaining = Math.max(0, remainingMs ?? 0);
  const progress = revealed
    ? 1
    : Math.min(1, Math.max(0, 1 - remaining / totalMs));
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const duo = data.options.length === 2;
  const spiralSpeed = revealed ? 3.2 : 0.3 + 1.3 * (1 - progress);
  const nightShare =
    night && deck.mode === "dm"
      ? (() => {
          const card = (
            deck.segments[8]?.slides[0]?.data as MirrorData | undefined
          )?.cards[1];
          return card?.fingerprint.nightShare ?? null;
        })()
      : null;
  return (
    <div
      class={`slide-inner slide-riddle ${night ? "slide-riddle--night" : "slide-riddle--crown"}`}
    >
      {night ? (
        <div class="riddle-night-triangle" aria-hidden="true" />
      ) : (
        <div class="riddle-crown-field" aria-hidden="true" />
      )}
      {night ? (
        <NeonGlyphs
          className="slide-bg riddle-glyphs"
          colors={[PALETTE.brick, PALETTE.honey, PALETTE.apricot]}
          characters={glyphChars(
            `${texts.slides.riddleKinds[data.riddle]} 03:00`,
          )}
          opacity={0.4}
          depth={2}
          cellSize={22}
        />
      ) : (
        <GradientASCII
          className="slide-bg riddle-glyphs"
          colors={[PALETTE.honey, PALETTE.apricot, PALETTE.brick]}
          characters={glyphChars(slide.title)}
          opacity={0.28}
          fontSize={20}
          speed={0.5}
        />
      )}
      <LineSpiral
        className="slide-bg riddle-spiral"
        colors={
          night
            ? [PALETTE.honey, PALETTE.brick, PALETTE.apricot]
            : [accentA, accentB, PALETTE.honey]
        }
        opacity={revealed ? 0.24 : 0.52}
        speed={night ? -spiralSpeed : spiralSpeed}
        lines={night ? 20 : 28}
      />
      {revealed && (
        <PixelCard
          className="slide-bg riddle-reveal-field"
          colors={[PALETTE.honey, PALETTE.brick, PALETTE.apricot]}
          gap={11}
          pixelSize={2.6}
          opacity={0.42}
          speed={0.65}
        />
      )}
      <div class="riddle-content">
        <p class="slide-label anim-rise" style={rise(60)}>
          {slide.title}
        </p>
        <h2 class="riddle-question anim-rise" style={rise(100)}>
          {data.question}
        </h2>
        {night && !revealed && (
          <>
            <p class="riddle-rotating anim-rise" style={rise(150)}>
              <RotatingText
                texts={["три ночи", "два часа ночи", "снова не спим"]}
                rotationInterval={2300}
              />
            </p>
            <div class="riddle-hours anim-rise" style={rise(180)} aria-hidden="true">
              {["00", "01", "02", "03", "04", "05"].map((hour) => (
                <span key={hour} class={hour === "03" ? "is-peak" : ""}>
                  {hour}
                </span>
              ))}
            </div>
          </>
        )}
        <div
          class={`riddle-options ${duo ? "riddle-options--duo" : ""} anim-rise`}
          style={rise(190)}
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
                style={
                  duo
                    ? ({
                        "--option-accent":
                          optionIndex === 0 ? PALETTE.honey : PALETTE.apricot,
                      } as CSSProperties)
                    : undefined
                }
              >
                <span class="riddle-option__letter" aria-hidden="true">
                  {texts.slides.optionLetters[optionIndex] ??
                    String.fromCharCode(65 + optionIndex)}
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
          <div class="riddle-reveal anim-rise" role="status" style={rise(230)}>
            <p class="slide-label">{texts.slides.riddleAnswer}</p>
            <p class="riddle-reveal__text">
              <ShinyText
                text={data.reveal}
                color={PALETTE.ink}
                shineColor={PALETTE.honey}
                speed={3}
              />
            </p>
            {nightShare !== null && (
              <p class="riddle-reveal__extra">
                {texts.slides.fpNight}: {formatPercent(nightShare)}
              </p>
            )}
          </div>
        ) : (
          <div class="riddle-wait anim-rise" style={rise(260)}>
            <div class="riddle-timer">
              <span class="riddle-timer__count">
                {texts.deck.riddleNextIn(seconds)}
              </span>
              <span class="riddle-timer__hint">
                {texts.deck.riddleRevealHint}
              </span>
            </div>
            <SpecularButton
              className="specular-button--solid riddle-reveal-button"
              type="button"
              size="md"
              data-nav-ignore="true"
              tint={PALETTE.honey}
              tintOpacity={0.96}
              textColor={PALETTE.darkInk}
              lineColor={PALETTE.ink}
              onClick={onReveal}
            >
              {texts.deck.riddleReveal}
            </SpecularButton>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- 4. Глава II: термальные полосы и дуга слов ---------- */

function ChapterTwoSlide({
  slide,
  deck,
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
  const words = data.topWords.slice(0, 4).map((word) => word.w);
  const periodFocus = dayOfYearFraction(data.period.from);
  return (
    <div class="slide-inner slide-chapter slide-chapter--two">
      <Heatwave
        className="slide-bg chapter-heat"
        colors={[
          PALETTE.butter,
          PALETTE.apricot,
          PALETTE.honey,
          PALETTE.brick,
          PALETTE.bg2,
        ]}
        opacity={0.42}
        speed={0.3}
        intensity={0.55}
        focusX={periodFocus}
      />
      <div class="chapter-two__title anim-rise" style={rise(80)}>
        <p class="slide-label">
          {texts.deck.chapterNumber(roman)}, {fmtDay(data.period.from)} —{" "}
          {fmtDay(data.period.to)}
        </p>
        <h2>
          <GradientText
            colors={[PALETTE.darkInk, "#8E432D", PALETTE.darkInk]}
            animationSpeed={9}
          >
            {title}
          </GradientText>
        </h2>
      </div>

      <div class="chapter-two__middle">
        <div class="chapter-two__arc anim-rise" style={rise(210)}>
          <CurvedLoop
            marqueeText={`${words.join(" ✦ ") || title} ✦ `}
            curveAmount={24}
            speed={0.85}
            color={PALETTE.darkInk}
            fontSize={23}
          />
        </div>
        <p class="chapter-two__ladder anim-rise" style={rise(250)}>
          {data.topWords.slice(0, 4).map((word) => (
            <span key={word.w}>
              {word.w} <i>{formatNumber(word.c)}</i>
            </span>
          ))}
        </p>
      </div>

      <div class="chapter-two__count anim-pop" style={rise(260)}>
        <span
          class="chapter-two__value"
          data-digits={String(data.msgCount).length}
        >
          <CountUp to={data.msgCount} duration={1.5} separator=" " />
        </span>
        <span class="slide-label">{texts.deck.chapterMessages}</span>
      </div>

      <div class="chapter-two__foot anim-rise" style={rise(360)}>
        {data.topParticipantId !== null && (
          <p>
            <span class="slide-label">{texts.slides.topParticipant}</span>
            <strong>{leader.label}</strong>
          </p>
        )}
        {data.record !== null && (
          <p>
            <span class="slide-label">{texts.deck.chapterRecord}</span>
            <strong>{formatScalar(data.record.value)}</strong>
            <span>{data.record.label}</span>
          </p>
        )}
        <p>
          <span class="slide-label">{texts.deck.chapterMemory}</span>
          <strong>{fmtDay(data.spikeMemory?.day ?? data.period.to)}</strong>
          <span>
            {formatNumber(data.spikeMemory?.msgCount ?? data.msgCount)}{" "}
            {texts.slides.messages}
          </span>
        </p>
      </div>
    </div>
  );
}

/* ---------- 5. День взрыва: удар термальной полосой ---------- */

function SpikeDaySlide({
  slide,
  deck,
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
    return { id, label: meta.label, initials: meta.initials };
  });
  const yearMsgs = deck.chapters.reduce(
    (sum, chapter) => sum + chapter.msgCount,
    0,
  );
  const avgPerDay = yearMsgs / daysInPeriod(deck);
  const ratio = avgPerDay > 0 ? data.msgCount / avgPerDay : 0;
  const intensity = Math.max(0.5, Math.min(1.2, 0.45 + data.msgCount / 700));
  const focusX = dayOfYearFraction(data.day);
  const words = data.unusualWords.slice(0, 3);
  return (
    <div class="slide-inner slide-spike">
      <div
        class="spike-slash"
        aria-hidden="true"
        style={
          {
            "--slash-w": `${Math.min(58, 22 + ratio * 5).toFixed(1)}%`,
          } as CSSProperties
        }
      >
        <Heatwave
          className="slide-bg"
          colors={[PALETTE.bg2, accentA, accentB, PALETTE.brick, PALETTE.honey]}
          opacity={0.9}
          speed={0.7}
          intensity={intensity}
          focusX={focusX}
        />
      </div>
      <div class="spike-heading">
        <p class="slide-label anim-rise" style={rise(60)}>
          {slide.title}
        </p>
        <div class="spike-date anim-pop" style={rise(100)}>
          {fmtDay(data.day)}
        </div>
      </div>
      <div class="spike-hero">
        <span
          class="spike-hero__value anim-pop"
          style={rise(150)}
          data-digits={String(data.msgCount).length}
        >
          <Counter value={data.msgCount} locale="ru-RU" duration={1.4} />
        </span>
        <span class="spike-hero__label anim-rise" style={rise(210)}>
          {texts.deck.spikeDayCaption}
        </span>
        {!data.isFallback && ratio >= 1.3 && (
          <span class="spike-times anim-rise" style={rise(270)}>
            {texts.deck.spikeTimes(
              (Math.round(ratio * 10) / 10).toFixed(1).replace(".", ","),
            )}
          </span>
        )}
      </div>
      <div class="spike-meta">
        {words.length > 0 && (
          <p class="spike-words anim-rise" style={rise(330)}>
            <span class="slide-label">{texts.deck.spikeWords}</span>
            {words.map((word, i) => (
              <span
                key={word.w}
                class="spike-word"
                style={
                  {
                    "--word-accent": i === 0 ? PALETTE.honey : PALETTE.apricot,
                  } as CSSProperties
                }
              >
                <span class="spike-word__text">{word.w}</span>
                <i>{formatNumber(word.c)}</i>
              </span>
            ))}
          </p>
        )}
        <div class="spike-people anim-rise" style={rise(390)}>
          <span class="slide-label">{texts.deck.spikeParticipants}</span>
          {people.map((person) => (
            <span key={person.id} class="spike-person">
              <i aria-hidden="true">{person.initials}</i>
              {person.label}
            </span>
          ))}
        </div>
        {data.isFallback && (
          <p class="spike-fallback anim-rise" style={rise(430)}>
            {texts.slides.spikeFallbackNote}
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------- 7. Глава III: три наклонных горизонта, хроника ---------- */

function ChapterThreeSlide({
  slide,
  deck,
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
  const topWords = data.topWords.slice(0, 4);
  const timeline = [
    fmtDay(data.period.from),
    data.record !== null
      ? `${formatScalar(data.record.value)} ${data.record.label}`
      : `${formatNumber(data.msgCount)} ${texts.slides.messages}`,
    `${texts.deck.chapterMemory}: ${fmtDay(data.spikeMemory?.day ?? data.period.to)}`,
  ];
  return (
    <div class="slide-inner slide-chapter slide-chapter--three">
      <div class="chapter-three__bands" aria-hidden="true">
        <span class="chapter-three__band chapter-three__band--a" />
        <span class="chapter-three__band chapter-three__band--b" />
        <span class="chapter-three__band chapter-three__band--c" />
      </div>
      <Topography
        className="slide-bg chapter-three__contours"
        color={PALETTE.darkInk}
        secondaryColor={PALETTE.brick}
        lineCount={11}
        lineWidth={0.2}
        speed={0.16}
        opacity={0.22}
      />
      <div class="chapter-three__head">
        <p class="slide-label anim-rise" style={rise(60)}>
          {texts.deck.chapterNumber(roman)}, {fmtDay(data.period.from)} —{" "}
          {fmtDay(data.period.to)}
        </p>
        <h2 class="anim-rise" style={rise(110)}>
          <ShinyText
            text={title}
            color={PALETTE.darkInk}
            shineColor={PALETTE.brick}
            speed={3.6}
          />
        </h2>
      </div>
      <div class="chapter-three__count anim-pop" style={rise(170)}>
        <span data-digits={String(data.msgCount).length}>
          <CountUp to={data.msgCount} duration={1.4} separator=" " />
        </span>
        <span class="slide-label">{texts.deck.chapterMessages}</span>
      </div>
      {data.topParticipantId !== null && (
        <p class="chapter-three__leader anim-rise" style={rise(220)}>
          <span class="slide-label">{texts.slides.topParticipant}</span>
          <strong>{leader.label}</strong>
        </p>
      )}
      <div class="chapter-three__words anim-rise" style={rise(280)}>
        <p class="slide-label">{texts.deck.chapterWord}</p>
        {topWords.map((word, wordIndex) => (
          <span
            key={word.w}
            class="chapter-three__word"
            style={{ fontSize: `${(6.4 - wordIndex * 1).toFixed(1)}cqw` }}
          >
            {word.w} <i>{formatNumber(word.c)}</i>
          </span>
        ))}
      </div>
      <div class="chapter-three__timeline anim-rise" style={rise(360)}>
        <p class="slide-label">{texts.deck.chapterNumber(roman)}</p>
        {timeline.map((step) => (
          <p key={step}>
            <span aria-hidden="true">✦</span> {step}
          </p>
        ))}
      </div>
    </div>
  );
}

/* ---------- 8. Слова: дождь глифов, дуга, пара и уклон ---------- */

function windowSummary(
  snapshot: NonNullable<WordsData["thenNow"]>["before"],
): string {
  const parts: string[] = [];
  if (snapshot.peakHour !== null) {
    parts.push(`${String(Math.round(snapshot.peakHour)).padStart(2, "0")}:00`);
  }
  if (snapshot.medianLength !== null) {
    parts.push(
      `${Math.round(snapshot.medianLength)} ${texts.slides.charsShort}`,
    );
  }
  for (const emoji of snapshot.topEmoji.slice(0, 1)) parts.push(emoji.e);
  for (const word of snapshot.topWords.slice(0, 1)) parts.push(`«${word.w}»`);
  return parts.length > 0 ? parts.join(", ") : texts.slides.noData;
}

function WordsSlide({
  slide,
  deck,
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
  const words = data.topWords.slice(0, 6).map((word) => word.w);
  const maxCount = data.topWords.reduce(
    (max, word) => Math.max(max, word.c),
    1,
  );
  const characters = data.topWords
    .slice(0, 6)
    .map((word) =>
      `${word.w} `.repeat(Math.max(1, Math.round((word.c / maxCount) * 4))),
    )
    .join("");
  const hasPair = data.pairWords !== null;
  const loopText =
    hasPair && data.pairWords !== null
      ? `${data.pairWords.shared
          .slice(0, 4)
          .map((w) => w.w)
          .join(" ✦ ")} ✦ `
      : `${data.born
          .slice(0, 3)
          .map((w) => w.w)
          .join(" ✦ ")} ✦ `;
  return (
    <div class="slide-inner slide-words">
      <div class="words-band" aria-hidden="true" />
      <GradientASCII
        className="slide-bg words-ascii"
        colors={[accentA, accentB, PALETTE.honey, PALETTE.rose]}
        characters={characters}
        opacity={0.42}
        fontSize={19}
        speed={0.65}
      />
      <div class="words-hero">
        <p class="slide-label anim-rise" style={rise(60)}>
          {texts.slides.topWords}
        </p>
        <div class="words-rotator anim-pop" style={rise(100)}>
          {words.length > 0 ? (
            <RotatingText texts={words} rotationInterval={2200} />
          ) : (
            <span>{texts.slides.noWords}</span>
          )}
        </div>
      </div>

      <div class="words-arc anim-rise" style={rise(180)}>
        <CurvedLoop
          marqueeText={loopText}
          curveAmount={12}
          speed={1}
          color={PALETTE.ink}
          fontSize={20}
        />
      </div>

      <div class="words-body">
        {hasPair && data.pairWords !== null ? (
          <div class="pair-words anim-rise" style={rise(230)}>
            <p class="words-line">
              <span class="slide-label">{texts.slides.pairShared}</span>
              {data.pairWords.shared.slice(0, 4).map((word) => (
                <span key={word.w} class="word-chip">
                  {word.w} <i>{formatNumber(word.c)}</i>
                </span>
              ))}
            </p>
            <div class="pair-words__personal">
              {data.pairWords.personal.slice(0, 2).map((entry, i) => (
                <p
                  key={entry.participantId}
                  class={`pair-words__col pair-words__col--${i === 0 ? "a" : "b"}`}
                >
                  <span class="slide-label">
                    {participantLabel(deck, entry.participantId)}
                  </span>
                  {entry.words.slice(0, 2).map((word) => (
                    <span key={word.w} class="word-chip">
                      {word.w} <i>{formatNumber(word.c)}</i>
                    </span>
                  ))}
                </p>
              ))}
            </div>
          </div>
        ) : (
          <div class="words-life anim-rise" style={rise(230)}>
            <p class="words-line">
              <span class="slide-label">{texts.slides.born}</span>
              {data.born.length > 0 ? (
                data.born.slice(0, 4).map((word) => (
                  <span key={word.w} class="word-chip">
                    {word.w} <i>{formatNumber(word.c)}</i>
                  </span>
                ))
              ) : (
                <span class="slide-label">{texts.slides.noWords}</span>
              )}
            </p>
            <p class="words-line words-line--died">
              <span class="slide-label">{texts.slides.died}</span>
              {data.died.length > 0 ? (
                data.died.slice(0, 3).map((word) => (
                  <span key={word.w} class="word-chip">
                    {word.w} <i>{formatNumber(word.c)}</i>
                  </span>
                ))
              ) : (
                <span class="slide-label">{texts.slides.noWords}</span>
              )}
            </p>
          </div>
        )}

        {data.thenNow !== null && (
          <p class="words-thennow anim-rise" style={rise(300)}>
            <span>
              {texts.slides.thenLabel}: {windowSummary(data.thenNow.before)}
            </span>
            <span class="words-arrow" aria-hidden="true">
              →
            </span>
            <span>
              {texts.slides.now}: {windowSummary(data.thenNow.after)}
            </span>
          </p>
        )}

        {data.tilt !== null && (
          <p class="words-tilt anim-rise" style={rise(360)}>
            <span class="slide-label">{texts.slides.tilt}</span>
            <strong class="words-tilt__value">
              <GradientText
                colors={[PALETTE.honey, PALETTE.apricot, PALETTE.rose]}
                animationSpeed={7}
              >
                {data.tilt.label}
              </GradientText>
            </strong>
            <span>{formatPercent(data.tilt.share)}</span>
          </p>
        )}

        {data.yoy !== undefined && data.yoy.cards.length > 0 && (
          <div class="words-yoy anim-rise" style={rise(420)}>
            <p class="words-yoy__row">
              <span class="slide-label">{texts.slides.yoy}</span>{" "}
              {data.yoy.cards.slice(0, 3).map((card) => (
                <span key={card.code} class="words-yoy__delta">
                  {card.rows.slice(0, 1).map((row) => (
                    <span key={row.label}>
                      {card.title} <strong>{row.current}</strong>
                      <em> ({row.delta})</em>
                    </span>
                  ))}
                </span>
              ))}
            </p>
            <p class="words-yoy__note">
              {data.yoy.anomalyNote ?? data.yoy.footnote}
            </p>
          </div>
        )}
        <p class="words-toprow anim-rise" style={rise(460)}>
          <span class="slide-label">{texts.slides.topWords}</span>
          {data.topWords.slice(1, 6).map((word) => (
            <span key={word.w}>
              {word.w} <i>{formatNumber(word.c)}</i>
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}

/* ---------- 9. Зеркало: диптих для пары, мозаика из букв ---------- */

function formatMedianReply(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return texts.slides.emptyValue;
  if (value < 60) return `${Math.round(value)} ${texts.slides.secShort}`;
  return `${Math.round(value / 60)} ${texts.slides.minShort}`;
}

function MirrorSlide({
  slide,
  deck,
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
  const cards = data.cards;
  const primary = cards[0];
  const secondary = cards[1];
  const labelFor = (id: string | null): string => {
    if (id === null) return texts.slides.unknownPerson;
    return participantMeta(deck, id).label;
  };
  const profileOf = (card: MirrorCard) => {
    const label = labelFor(card.participantId);
    return {
      label,
      initials: participantMeta(deck, card.participantId).initials,
      typeLabel: card.type.label,
      words: (card.favoriteWords ?? []).slice(0, 4).map((word) => word.w),
      fingerprintLine: [
        `${texts.slides.fpEmojiPer100} ${formatScalar(card.fingerprint.emojiPer100)}`,
        `${texts.slides.fpMedianReply} ${formatMedianReply(card.fingerprint.medianReplySec)}`,
        `${texts.slides.fpInitiated} ${formatPercent(card.fingerprint.initiatedShare)}`,
        `${texts.slides.fpNight} ${formatPercent(card.fingerprint.nightShare)}`,
        `${texts.slides.fpVoice} ${formatPercent(card.fingerprint.voiceShare)}`,
      ],
      axes: card.axes.map((axis) => ({
        code: axis.code,
        label: axisLabel(axis.code),
        value: axis.value,
      })),
    };
  };
  const duo = isDm && primary !== undefined && secondary !== undefined;

  if (primary === undefined) {
    return (
      <div class="slide-inner slide-mirror">
        <NeonGlyphs
          className="slide-bg"
          colors={[accentA, accentB, PALETTE.honey]}
          opacity={0.34}
          depth={3}
          cellSize={24}
        />
        <div class="mirror-empty anim-rise" style={rise(100)}>
          <p>{texts.slides.noData}</p>
        </div>
      </div>
    );
  }

  const primaryProfile = profileOf(primary);
  const secondaryProfile =
    secondary !== undefined ? profileOf(secondary) : null;
  const roles =
    data.pairRoles !== null && data.pairRoles.length > 0
      ? data.pairRoles.slice(0, 2)
      : [];
  const topAxes = primaryProfile.axes
    .slice()
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);

  return (
    <div class="slide-inner slide-mirror">
      {duo ? (
        <div class="mirror-portraits" aria-hidden="true">
          <span class="mirror-diptych" />
          <NeonGlyphs
            className="mirror-portrait"
            colors={[PALETTE.honey, PALETTE.brick, PALETTE.apricot]}
            characters={glyphChars(
              `${primaryProfile.label} ${primaryProfile.words.join(" ")}`,
            )}
            seed={seedOf(primary.participantId)}
            opacity={0.44}
            depth={3}
            cellSize={20}
          />
          <NeonGlyphs
            className="mirror-portrait mirror-portrait--b"
            colors={[PALETTE.apricot, PALETTE.brick, PALETTE.rose]}
            characters={glyphChars(
              `${secondaryProfile?.label ?? ""} ${secondaryProfile?.words.join(" ") ?? ""}`,
            )}
            seed={seedOf(secondary?.participantId ?? "b")}
            opacity={0.44}
            depth={3}
            cellSize={20}
          />
        </div>
      ) : (
        <NeonGlyphs
          className="slide-bg"
          colors={[accentA, accentB, PALETTE.honey]}
          characters={glyphChars(
            `${primaryProfile.label} ${primaryProfile.words.join(" ")}`,
          )}
          seed={seedOf(primary.participantId)}
          opacity={0.28}
          depth={3}
          cellSize={22}
        />
      )}

      <div class="mirror-heading">
        <p class="slide-label">{texts.deck.profileLabel}</p>
        <h2>{isDm ? "Вы вдвоём" : "Портрет года"}</h2>
      </div>

      {duo ? (
        <>
          <div class="mirror-plate mirror-plate--a anim-rise" style={rise(140)}>
            <div class="mirror-person">
              <span class="mirror-person__name">{primaryProfile.label}</span>
              <span class="mirror-person__type">
                {primaryProfile.typeLabel}
              </span>
            </div>
            <p class="mirror-superpower">
              <span class="slide-label">{texts.slides.superpower}</span>
              <strong>
                <GradientText
                  colors={[PALETTE.honey, PALETTE.apricot, PALETTE.rose]}
                  animationSpeed={8}
                >
                  {primary.superpower === null
                    ? texts.slides.noSuperpower
                    : primary.superpower.label}
                </GradientText>
              </strong>
            </p>
            <p class="mirror-fingerprint">
              {primaryProfile.fingerprintLine.map((item) => (
                <span key={item}>{item}</span>
              ))}
            </p>
            {primaryProfile.words.length > 0 && (
              <p class="mirror-favwords">{primaryProfile.words.join(", ")}</p>
            )}
          </div>

          <div class="mirror-spine anim-rise" style={rise(260)}>
            {roles.length > 0 && (
              <div class="mirror-roles">
                <span class="slide-label">{texts.slides.pairRoles}</span>
                <RotatingText
                  texts={roles.map(
                    (role) =>
                      `${labelFor(role.participantId)} — ${role.role} (${role.evidence})`,
                  )}
                  rotationInterval={2800}
                  className="mirror-roles__rotator"
                />
              </div>
            )}
            {topAxes.length > 0 && (
              <p class="mirror-axes-line">
                {topAxes
                  .map(
                    (axis) => `${axis.label} ${Math.round(axis.value * 100)}`,
                  )
                  .join(", ")}
              </p>
            )}
            {primary.became !== null && (
              <p class="mirror-became">
                <span>{texts.slides.became}</span>
                <strong>
                  {formatScalar(primary.became.before.medianLength)}
                  {texts.slides.charsShort} →{" "}
                  {formatScalar(primary.became.after.medianLength)}
                  {texts.slides.charsShort}
                </strong>
                {primary.became.after.newWord !== null && (
                  <span>
                    {texts.slides.newWord}: «{primary.became.after.newWord}»
                  </span>
                )}
              </p>
            )}
          </div>

          {secondaryProfile !== null && secondary !== undefined && (
            <div
              class="mirror-plate mirror-plate--b anim-rise"
              style={rise(380)}
            >
              <div class="mirror-person mirror-person--small">
                <span class="mirror-person__name">
                  {secondaryProfile.label}
                </span>
                <span class="mirror-person__type">
                  {secondaryProfile.typeLabel}
                </span>
              </div>
              <p class="mirror-superpower">
                <strong>
                  {secondary.superpower === null
                    ? texts.slides.noSuperpower
                    : `${secondary.superpower.label} — ${formatPercent(secondary.superpower.evidence)}`}
                </strong>
              </p>
              <p class="mirror-fingerprint mirror-fingerprint--short">
                <span>{secondaryProfile.fingerprintLine[1]}</span>
                <span>{secondaryProfile.fingerprintLine[3]}</span>
                <span>{secondaryProfile.fingerprintLine[4]}</span>
              </p>
            </div>
          )}
        </>
      ) : (
        <>
          <div
            class="mirror-plate mirror-plate--full anim-rise"
            style={rise(140)}
          >
            <div class="mirror-person">
              <span class="mirror-person__name">{primaryProfile.label}</span>
              <span class="mirror-person__type">
                {primaryProfile.typeLabel}
              </span>
            </div>
            <p class="mirror-superpower">
              <span class="slide-label">{texts.slides.superpower}</span>
              <strong>
                {primary.superpower === null
                  ? texts.slides.noSuperpower
                  : primary.superpower.label}
              </strong>
            </p>
            <p class="mirror-fingerprint">
              {primaryProfile.fingerprintLine.map((item) => (
                <span key={item}>{item}</span>
              ))}
            </p>
            {primaryProfile.words.length > 0 && (
              <p class="mirror-favwords">{primaryProfile.words.join(", ")}</p>
            )}
            {primary.became !== null && (
              <p class="mirror-became">
                <span>{texts.slides.became}</span>
                <strong>
                  {formatScalar(primary.became.before.medianLength)}
                  {texts.slides.charsShort} →{" "}
                  {formatScalar(primary.became.after.medianLength)}
                  {texts.slides.charsShort}
                </strong>
              </p>
            )}
            <figure
              class="mirror-axes"
              aria-label={primaryProfile.axes
                .map((axis) => `${axis.label} ${Math.round(axis.value * 100)}`)
                .join(", ")}
            >
              {primaryProfile.axes.slice(0, 6).map((axis) => {
                const percent = Math.round(
                  Math.min(1, Math.max(0, axis.value)) * 100,
                );
                return (
                  <div key={axis.code} class="mirror-axis">
                    <span class="mirror-axis__label">{axis.label}</span>
                    <span class="mirror-axis__track">
                      <i style={{ width: `${percent}%` }} />
                    </span>
                  </div>
                );
              })}
            </figure>
          </div>
          {cards.length > 1 && (
            <p class="mirror-more anim-rise" style={rise(360)}>
              <span class="slide-label">{texts.deck.mirrorMore}</span>{" "}
              {cards
                .slice(1, 4)
                .map(
                  (card) =>
                    `${labelFor(card.participantId)} — ${profileOf(card).typeLabel}`,
                )
                .join(", ")}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- 10. Финал: единственная карточка-награда ---------- */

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
  const tracks = deck.tracks.slice(0, 4);
  const trackLoop =
    tracks.length > 0
      ? `${tracks.map((track) => `${track.artist} — ${track.title}`).join("   ✦   ")}   ✦   `
      : `${passName} ✦ ${texts.deck.passRole} ✦ `;
  return (
    <div class="slide-inner slide-finale">
      <LightTunnel
        className="slide-bg"
        colors={[PALETTE.honey, PALETTE.brick, PALETTE.apricot, PALETTE.butter]}
        opacity={0.58}
        speed={0.65}
      />
      <div class="finale-band" aria-hidden="true" />
      <div class="finale-heading">
        <p class="slide-kicker anim-rise" style={rise(60)}>
          {texts.deck.awardKicker}
        </p>
        <h2 class="finale-title anim-rise" style={rise(90)}>
          {chatTitle}
        </h2>
      </div>
      <div class="finale-pass anim-pop" style={rise(150)}>
        <LazyPass
          name={passName}
          subtitle={passSubtitle}
          initials={initials}
          stats={summaryStats}
          accentA={accentA}
          accentB={accentB}
        />
      </div>
      <p class="finale-hint anim-rise" style={rise(300)}>
        {texts.deck.lanyardHint}
      </p>
      <div class="finale-meta anim-rise" style={rise(360)}>
        <p class="slide-label">{texts.slides.finaleTracks}</p>
        <div class="finale-loop">
          <CurvedLoop
            marqueeText={trackLoop}
            curveAmount={2}
            speed={1}
            color={PALETTE.ink}
            fontSize={16}
          />
        </div>
        <div class="finale-actions">
          {canShare === true && onShare !== undefined && (
            <SpecularButton
              className="specular-button--solid"
              type="button"
              size="md"
              data-nav-ignore="true"
              disabled={shareBusy}
              tint={PALETTE.honey}
              tintOpacity={0.96}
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

/* ---------- Резерв: рекорды без карточек ---------- */

function RecordSlide({
  slide,
  deck,
  accentA,
  accentB,
}: {
  slide: DeckSlide & { kind: "record" };
  deck: Deck;
  index: number;
  accentA: string;
  accentB: string;
}) {
  const data: RecordData = slide.data;
  const characters = data.records
    .slice(0, 4)
    .map((record) => formatScalar(record.value))
    .join(" ");
  return (
    <div class="slide-inner slide-record">
      <GradientASCII
        className="slide-bg"
        colors={[accentA, accentB, PALETTE.honey]}
        characters={characters}
        opacity={0.4}
        fontSize={20}
        speed={0.65}
      />
      <div class="record-heading">
        <p class="slide-label">{texts.slides.recordKicker}</p>
        <h2>{slide.title}</h2>
      </div>
      <div class="record-stack">
        {data.records.slice(0, 4).map((record, i) => (
          <div
            key={`${record.code}-${i}`}
            class={`record-line ${i % 2 === 1 ? "record-line--right" : "record-line--left"} anim-rise`}
            style={
              {
                ...rise(150 + i * 90),
                "--tile-a": i % 2 === 0 ? accentA : accentB,
              } as CSSProperties
            }
          >
            <span class="record-line__value">{formatScalar(record.value)}</span>
            <span class="record-line__label">
              {record.label}
              {record.participantId !== null
                ? `, ${participantLabel(deck, record.participantId)}`
                : ""}
            </span>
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
  const tone = fieldForSlide(index);
  const transition = transitionForSlide(slide.kind, index);
  return (
    <div
      class={`deck-slide deck-slide--${slide.kind} slide-enter--${transition}`}
      data-slide-kind={slide.kind}
      data-slide-index={index}
      style={
        {
          "--accent-a": accentA,
          "--accent-b": accentB,
          ...fieldVars(tone),
        } as CSSProperties
      }
    >
      {slide.kind === "prologue" ? (
        <PrologueSlide slide={slide} deck={deck} index={index} />
      ) : slide.kind === "chapter" ? (
        index === 1 ? (
          <ChapterOneSlide slide={slide} deck={deck} index={index} />
        ) : index === 3 ? (
          <ChapterTwoSlide slide={slide} deck={deck} index={index} />
        ) : (
          <ChapterThreeSlide slide={slide} deck={deck} index={index} />
        )
      ) : slide.kind === "riddle" ? (
        <RiddleSlideView
          slide={slide}
          deck={deck}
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
          deck={deck}
          index={index}
          accentA={accentA}
          accentB={accentB}
        />
      ) : null}
    </div>
  );
}
