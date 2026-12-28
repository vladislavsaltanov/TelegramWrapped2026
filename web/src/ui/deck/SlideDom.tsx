import type {
  ChapterData,
  Deck,
  DeckSlide,
  EmotionsData,
  Fingerprint,
  MirrorCard,
  MirrorData,
  MirrorWindow,
  PrivacyDate,
  RecordFact,
  TiltCode,
  WindowSnapshot,
  WordCount,
  WordsData,
} from "@tgwrapped/contracts";
import type { ComponentChildren } from "preact";
import { MIRROR_HIGHLIGHT_COUNT } from "../../deck/mirrorHighlights.ts";
import { texts } from "../texts.ts";
import {
  axisLabel,
  axisNote,
  formatCompactNumber,
  formatNumber,
  formatPercent,
  formatScalar,
  humanDay,
  humanMonthDay,
  participantLabel,
} from "./format.ts";
import { ScratchReveal } from "./ScratchReveal.tsx";

export interface SlideDomProps {
  slide: DeckSlide;
  deck: Deck;
  index?: number;
  subIndex?: number;
  riddleRevealed?: boolean;
  riddleRemainingMs?: number | null;
  onRevealRiddle?: () => void;
  chosenOptionId?: string | null;
  onSelectRiddleOption?: (slideId: string, optionId: string) => void;
  selectedMirrorId?: string | null;
  onSelectMirror?: (participantId: string) => void;
  revealedScratches?: ReadonlySet<string>;
  onRevealScratch?: (revealKey: string) => void;
  scratchAutoReveal?: boolean;
  onPlayTrack?: (trackIndex: number) => void;
  onShare?: () => void;
  canShare?: boolean;
  shareBusy?: boolean;
}

function formatDurationSec(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return texts.slides.emptyValue;
  }
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} ${texts.slides.secShort}`;
  const min = Math.floor(total / 60);
  const rem = total % 60;
  return `${min} ${texts.slides.minShort} ${rem} ${texts.slides.secShort}`;
}

function formatHour(hour: number | null): string {
  if (hour === null || !Number.isFinite(hour)) return texts.slides.emptyValue;
  return `${String(Math.round(hour) % 24).padStart(2, "0")}:00`;
}

/** Честное значение суперсилы по её коду (никогда не печатаем evidence влоб как %). */
export function superpowerFact(card: MirrorCard): {
  value: string;
  label: string;
} {
  const fp = card.fingerprint;
  switch (card.superpower?.code) {
    case "initiator":
      return {
        value: formatPercent(fp.initiatedShare),
        label: texts.scenes.superpowerEvidence.initiator,
      };
    case "fastReply":
      return {
        value: formatDurationSec(fp.medianReplySec),
        label: texts.scenes.superpowerEvidence.fastReply,
      };
    case "longMessages":
      return {
        value: `${formatNumber(fp.medianLength)} ${texts.scenes.superpowerCharsSuffix}`,
        label: texts.scenes.superpowerEvidence.longMessages,
      };
    case "emoji":
      return {
        value: formatScalar(fp.emojiPer100),
        label: texts.scenes.superpowerEvidence.emoji,
      };
    case "night":
      return {
        value: formatPercent(fp.nightShare),
        label: texts.scenes.superpowerEvidence.night,
      };
    case "voice":
      return {
        value: formatPercent(fp.voiceShare),
        label: texts.scenes.superpowerEvidence.voice,
      };
    case "questions":
      return {
        value: formatPercent(fp.questionShare),
        label: texts.scenes.superpowerEvidence.questions,
      };
    default:
      return { value: "", label: texts.scenes.superpowerEvidence.universal };
  }
}

function formatDay(value: PrivacyDate): string {
  return humanDay(value);
}

function formatRecordValue(record: RecordFact): string {
  if (typeof record.value === "string") return record.value;
  if (record.code.includes("share") || record.code.endsWith("Share")) {
    return `${Math.round(record.value)}%`;
  }
  return formatNumber(record.value);
}

function WordList({
  words,
  limit = 20,
}: {
  words: readonly WordCount[];
  limit?: number;
}) {
  if (words.length === 0) {
    return <p class="hint">{texts.slides.noWords}</p>;
  }
  return (
    <ul class="plain-list word-list">
      {words.slice(0, limit).map((item, index) => (
        <li key={`${item.w}-${index}`}>
          <span class="word-text">{item.w}</span>{" "}
          <span class="word-count">({formatNumber(item.c)})</span>
        </li>
      ))}
    </ul>
  );
}

function EmojiList({
  emojis,
}: {
  emojis: ReadonlyArray<{ e: string; c: number }>;
}) {
  if (emojis.length === 0) return <span>{texts.slides.emptyValue}</span>;
  return (
    <span>
      {emojis
        .slice(0, 5)
        .map((item) => `${item.e} ${formatNumber(item.c)}`)
        .join(", ")}
    </span>
  );
}

function EmotionsBlock({
  emotions,
  heading,
}: {
  emotions: EmotionsData;
  heading: string;
}) {
  if (emotions.labels.length === 0) return null;
  return (
    <section class="emotions-block">
      <h4>{heading}</h4>
      <p class="hint">
        {texts.slides.emotionsPrefix} {formatNumber(emotions.sampleSize)}
        {emotions.note ? `. ${emotions.note}` : ""}
      </p>
      <ul class="plain-list">
        {emotions.labels.map((entry, index) => (
          <li key={`${entry.label}-${index}`}>
            {entry.label}:{" "}
            {entry.value >= 0 && entry.value <= 1
              ? formatPercent(entry.value)
              : formatScalar(entry.value)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function TiltLabels(): Record<TiltCode, string> {
  return {
    work: "Работа",
    study: "Учёба",
    friendly: "Дружеское общение",
    gaming: "Игры",
    smalltalk: "Повседневное общение",
  };
}

function WindowSnapshotBlock({
  title,
  snap,
}: {
  title: string;
  snap: WindowSnapshot | MirrorWindow;
}) {
  const snapWords = "topWords" in snap ? snap.topWords : [];
  const activePeople = "activePeople" in snap ? snap.activePeople : null;
  const newWord = "newWord" in snap ? snap.newWord : null;
  return (
    <div class="snapshot-block">
      <h4>{title}</h4>
      <ul class="plain-list">
        <li>
          {texts.slides.peakHour}: {formatHour(snap.peakHour)}
        </li>
        <li>
          {texts.slides.medianLength}:{" "}
          {snap.medianLength === null
            ? texts.slides.emptyValue
            : `${formatNumber(snap.medianLength)} ${texts.slides.charsShort}`}
        </li>
        {activePeople !== null ? (
          <li>
            {texts.slides.activePeople}: {formatNumber(activePeople)}
          </li>
        ) : null}
        {newWord !== null ? (
          <li>
            {texts.slides.newWord}: {newWord}
          </li>
        ) : null}
        {"topEmoji" in snap ? (
          <li>
            {texts.slides.topEmoji}: <EmojiList emojis={snap.topEmoji} />
          </li>
        ) : null}
      </ul>
      {snapWords.length > 0 ? <WordList words={snapWords} limit={5} /> : null}
    </div>
  );
}

function FingerprintBlock({ fp }: { fp: Fingerprint }) {
  return (
    <section class="fingerprint-block">
      <h4>{texts.slides.fingerprint}</h4>
      <ul class="plain-list">
        <li>
          {texts.slides.fpEmojiPer100}: {formatScalar(fp.emojiPer100)}
        </li>
        <li>
          {texts.slides.medianLength}: {formatNumber(fp.medianLength)}{" "}
          {texts.slides.charsShort}
        </li>
        <li>
          {texts.slides.fpParentheses}: {formatPercent(fp.parenthesesShare)}
        </li>
        <li>
          {texts.slides.fpCaps}: {formatPercent(fp.capsShare)}
        </li>
        <li>
          {texts.slides.fpQuestions}: {formatPercent(fp.questionShare)}
        </li>
        <li>
          {texts.slides.fpVoice}: {formatPercent(fp.voiceShare)}
        </li>
        <li>
          {texts.slides.fpStickers}: {formatPercent(fp.stickerShare)}
        </li>
        <li>
          {texts.slides.fpNight}: {formatPercent(fp.nightShare)}
        </li>
        <li>
          {texts.slides.fpMedianReply}: {formatDurationSec(fp.medianReplySec)}
        </li>
        <li>
          {texts.slides.fpInitiated}: {formatPercent(fp.initiatedShare)}
        </li>
        <li>
          {texts.slides.topEmoji}: <EmojiList emojis={fp.topEmoji} />
        </li>
      </ul>
    </section>
  );
}

function MirrorCardFull({ card, deck }: { card: MirrorCard; deck: Deck }) {
  const superFact = superpowerFact(card);
  return (
    <section class="mirror-person" data-participant-id={card.participantId}>
      <h3>{participantLabel(deck, card.participantId)}</h3>
      <p>
        {texts.slides.conditionalType}: <strong>{card.type.label}</strong>{" "}
        <span class="hint">({texts.slides.conditionalTypeNote})</span>
      </p>
      <p>
        {texts.slides.superpower}:{" "}
        {card.superpower ? (
          <>
            <strong>{card.superpower.label}</strong>
            {superFact.value ? ` — ${superFact.value}` : ""} ({superFact.label})
          </>
        ) : (
          texts.slides.noSuperpower
        )}
      </p>

      {card.highlights && card.highlights.length > 0 ? (
        <section class="mirror-highlights">
          <h4>{texts.slides.highlightsTitle}</h4>
          <ul class="plain-list">
            {card.highlights.slice(0, MIRROR_HIGHLIGHT_COUNT).map((h) => (
              <li key={h.code} data-highlight-code={h.code}>
                <strong>{h.label}:</strong> {h.value}
                {h.detail ? ` — ${h.detail}` : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section class="mirror-axes">
        <h4>{texts.slides.axes}</h4>
        <ul class="plain-list">
          {card.axes.map((axis) => (
            <li key={axis.code}>
              {axisLabel(axis.code)}: {formatPercent(axis.value)}
              {axisNote(axis.code) ? ` — ${axisNote(axis.code)}` : ""}
            </li>
          ))}
        </ul>
      </section>

      <FingerprintBlock fp={card.fingerprint} />

      {card.favoriteWords && card.favoriteWords.length > 0 ? (
        <section>
          <h4>{texts.slides.favoriteWords}</h4>
          <WordList words={card.favoriteWords} limit={5} />
        </section>
      ) : null}

      {card.fastestReplyToId ? (
        <p>
          {texts.slides.fastestReply}:{" "}
          {participantLabel(deck, card.fastestReplyToId)}
        </p>
      ) : null}
      {card.twinId ? (
        <p>
          {texts.slides.twin}: {participantLabel(deck, card.twinId)}
        </p>
      ) : null}

      {card.became ? (
        <section class="mirror-became">
          <h4>{texts.slides.became}</h4>
          <WindowSnapshotBlock
            title={texts.slides.thenLabel}
            snap={card.became.before}
          />
          <WindowSnapshotBlock
            title={texts.slides.now}
            snap={card.became.after}
          />
        </section>
      ) : null}

      {card.emotions ? (
        <EmotionsBlock
          emotions={card.emotions}
          heading={texts.slides.moodTitle}
        />
      ) : null}
    </section>
  );
}

function MirrorBody({
  slide,
  deck,
  props,
}: {
  slide: DeckSlide & { kind: "mirror" };
  deck: Deck;
  props: SlideDomProps;
}) {
  const data: MirrorData = slide.data;
  const participantsWithCards = new Set(data.cards.map((c) => c.participantId));
  const selectableList = data.selectable
    ? data.participants.filter((p) => participantsWithCards.has(p.id))
    : [];
  const activeId =
    (props.selectedMirrorId !== null &&
    props.selectedMirrorId !== undefined &&
    participantsWithCards.has(props.selectedMirrorId)
      ? props.selectedMirrorId
      : null) ??
    data.cards[0]?.participantId ??
    null;

  const activeCard = data.cards.find((c) => c.participantId === activeId);
  const otherCards = data.cards.filter((c) => c.participantId !== activeId);
  const fullList = data.cards.length <= 2;

  return (
    <div class="mirror-body">
      {selectableList.length > 1 ? (
        <fieldset class="mirror-select">
          <legend>{texts.slides.chooseYourself}</legend>
          {selectableList.map((p) => (
            <button
              key={p.id}
              type="button"
              data-nav-ignore="true"
              aria-pressed={p.id === activeId}
              onClick={() => props.onSelectMirror?.(p.id)}
            >
              {participantLabel(deck, p.id)}
            </button>
          ))}
        </fieldset>
      ) : null}

      {activeCard ? <MirrorCardFull card={activeCard} deck={deck} /> : null}

      {fullList
        ? otherCards.map((card) => (
            <MirrorCardFull key={card.participantId} card={card} deck={deck} />
          ))
        : null}

      {!fullList && otherCards.length > 0 ? (
        <section class="mirror-others">
          <h3>{texts.deck.mirrorMore}</h3>
          <ul class="plain-list">
            {otherCards.map((card) => {
              const fact = superpowerFact(card);
              return (
                <li key={card.participantId}>
                  <strong>{participantLabel(deck, card.participantId)}</strong>
                  {" — "}
                  {card.type.label}
                  {card.superpower
                    ? `, ${card.superpower.label}${fact.value ? ` (${fact.value})` : ""}`
                    : ""}
                  {(card.highlights ?? [])
                    .slice(0, 2)
                    .map((h) => ` · ${h.label}: ${h.value}`)
                    .join("")}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {data.pairRoles && data.pairRoles.length > 0 ? (
        <section class="mirror-pair-roles">
          <h4>{texts.slides.pairRoles}</h4>
          <ul class="plain-list">
            {data.pairRoles.map((role) => (
              <li key={role.participantId}>
                <strong>{participantLabel(deck, role.participantId)}</strong>:{" "}
                {role.role} — {role.evidence}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.emotions ? (
        <EmotionsBlock
          emotions={data.emotions}
          heading={texts.slides.moodTitle}
        />
      ) : null}
    </div>
  );
}

function RecordFactLine({
  record,
  deck,
  slideId,
  props,
}: {
  record: RecordFact;
  deck: Deck;
  slideId: string;
  props: SlideDomProps;
}) {
  const label =
    record.code === "topAuthor" && record.participantId
      ? participantLabel(deck, record.participantId)
      : record.label;
  const value = formatRecordValue(record);
  const personSuffix =
    record.participantId && record.code !== "topAuthor"
      ? ` (${participantLabel(deck, record.participantId)})`
      : "";

  if (record.code === "topAuthor" && !deck.privacy.hideNames) {
    return (
      <li class="record-fact" data-record-code={record.code}>
        <ScratchReveal
          revealKey={`${slideId}:record:${record.code}`}
          label={texts.slides.topAuthorCode}
          revealed={
            props.revealedScratches?.has(`${slideId}:record:${record.code}`) ??
            false
          }
          onReveal={(key) => props.onRevealScratch?.(key)}
          autoReveal={props.scratchAutoReveal ?? false}
        >
          <strong>{label}</strong> ({value})
        </ScratchReveal>
      </li>
    );
  }

  return (
    <li class="record-fact" data-record-code={record.code}>
      <span>{record.label}</span>: <strong>{value}</strong>
      {personSuffix}
    </li>
  );
}

function WordsBody({
  slide,
  data,
  props,
}: {
  slide: DeckSlide & { kind: "words" };
  data: WordsData;
  props: SlideDomProps;
}) {
  const topWord = data.topWords[0];
  const restWords = topWord
    ? data.topWords.slice(1, 21)
    : data.topWords.slice(0, 20);
  const tiltLabels = TiltLabels();
  return (
    <div class="words-body">
      {topWord ? (
        <section class="words-hero">
          <p class="section-label">{texts.scenes.wordsHeroLabel}</p>
          <p class="hero-word">
            <ScratchReveal
              revealKey={`${slide.id}:topWord`}
              revealed={
                props.revealedScratches?.has(`${slide.id}:topWord`) ?? false
              }
              onReveal={(key) => props.onRevealScratch?.(key)}
              autoReveal={props.scratchAutoReveal ?? false}
            >
              <strong>{topWord.w}</strong> ({formatNumber(topWord.c)})
            </ScratchReveal>
          </p>
        </section>
      ) : null}

      <section>
        <h3>{texts.slides.topWords}</h3>
        <WordList words={restWords.length > 0 ? restWords : data.topWords} />
      </section>

      {data.monthlyTop && data.monthlyTop.length > 0 ? (
        <section class="monthly-top">
          <h3>{texts.slides.monthlyTopTitle}</h3>
          <ul class="plain-list">
            {data.monthlyTop.map((entry) => (
              <li key={entry.month}>
                <strong>{humanMonthDay(entry.month)}</strong>:{" "}
                {entry.words.map((w) => w.w).join(", ")}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div class="words-lifecycle">
        <section>
          <h3>{texts.slides.born}</h3>
          <WordList words={data.born} limit={10} />
        </section>
        <section>
          <h3>{texts.slides.died}</h3>
          <p class="hint">{texts.scenes.diedLead}</p>
          <WordList words={data.died} limit={10} />
        </section>
      </div>

      {data.thenNow ? (
        <section class="then-now">
          <h3>{texts.slides.thenNow}</h3>
          <WindowSnapshotBlock
            title={texts.slides.thenLabel}
            snap={data.thenNow.before}
          />
          <WindowSnapshotBlock
            title={texts.slides.now}
            snap={data.thenNow.after}
          />
        </section>
      ) : null}

      {data.tilt ? (
        <section class="tilt-block">
          <h3>
            {texts.slides.tilt}: {data.tilt.label} (
            {formatPercent(data.tilt.share)})
          </h3>
          {data.tilt.shares ? (
            <ul class="plain-list">
              {(Object.keys(tiltLabels) as TiltCode[])
                .filter((code) => data.tilt?.shares?.[code] !== undefined)
                .map((code) => (
                  <li key={code}>
                    {tiltLabels[code]}:{" "}
                    {formatPercent(data.tilt?.shares?.[code] ?? 0)}
                  </li>
                ))}
            </ul>
          ) : null}
          {data.tilt.signs.length > 0 ? (
            <ul class="plain-list">
              {data.tilt.signs.map((sign, i) => (
                <li key={`${sign}-${i}`}>{sign}</li>
              ))}
            </ul>
          ) : null}
          {data.tilt.confidenceNote ? (
            <p class="hint">{data.tilt.confidenceNote}</p>
          ) : null}
        </section>
      ) : null}

      {data.mood ? (
        <EmotionsBlock emotions={data.mood} heading={texts.slides.moodTitle} />
      ) : null}

      {data.pairWords ? (
        <section class="pair-words">
          <h3>{texts.slides.pairWords}</h3>
          <p>{texts.slides.pairShared}:</p>
          <WordList words={data.pairWords.shared} limit={10} />
          <p>{texts.slides.pairPersonal}:</p>
          <ul class="plain-list">
            {data.pairWords.personal.map((item) => (
              <li key={item.participantId}>
                <strong>
                  {participantLabel(props.deck, item.participantId)}
                </strong>
                : {item.words.map((w) => w.w).join(", ")}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.yoy ? (
        <section class="yoy-block">
          <h3>{texts.slides.yoy}</h3>
          <p class="hint">
            {data.yoy.windowLabel}
            {data.yoy.anomalyNote ? ` — ${data.yoy.anomalyNote}` : ""}
          </p>
          {data.yoy.cards.slice(0, 3).map((card) => (
            <div key={card.code} class="yoy-card">
              <h4>{card.title}</h4>
              <ul class="plain-list">
                {card.rows.map((row, i) => (
                  <li key={`${row.label}-${i}`}>
                    {row.label}: {row.current} ({texts.slides.yoyPrevious}:{" "}
                    {row.previous}, {row.delta})
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p class="hint">{data.yoy.footnote}</p>
        </section>
      ) : null}
    </div>
  );
}

function ChapterBody({
  slide,
  data,
  props,
}: {
  slide: DeckSlide & { kind: "chapter" };
  data: ChapterData;
  props: SlideDomProps;
}) {
  const isCalendar = slide.id === "s12";
  const isHours = slide.id === "s15";
  return (
    <div class="chapter-body">
      {isCalendar || isHours ? (
        <ul class="plain-list month-or-hour-list">
          {data.topWords.map((item) => (
            <li key={item.w}>
              {item.w}: {formatNumber(item.c)}
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p class="chapter-meta">
            {formatDay(data.period.from)} — {formatDay(data.period.to)}
          </p>
          <p>
            {formatNumber(data.msgCount)} {texts.deck.chapterMessages}
          </p>
          {data.topParticipantId ? (
            <p>
              {texts.slides.topParticipant}:{" "}
              <strong>
                {participantLabel(props.deck, data.topParticipantId)}
              </strong>
            </p>
          ) : null}
          <section>
            <h3>{texts.slides.chapterWords}</h3>
            <WordList words={data.topWords} limit={10} />
          </section>
        </>
      )}
      {data.record ? (
        <section class="chapter-record">
          <h3>{texts.slides.recordKicker}</h3>
          <ul class="plain-list">
            <RecordFactLine
              record={data.record}
              deck={props.deck}
              slideId={slide.id}
              props={props}
            />
          </ul>
        </section>
      ) : null}
      {data.spikeMemory ? (
        <section class="chapter-memory">
          <h3>{texts.slides.spikeMemory}</h3>
          <p>
            {formatDay(data.spikeMemory.day)} —{" "}
            {formatNumber(data.spikeMemory.msgCount)} {texts.slides.messages}
          </p>
        </section>
      ) : null}
    </div>
  );
}

function RiddleBody({
  slide,
  props,
}: {
  slide: DeckSlide & { kind: "riddle" };
  props: SlideDomProps;
}) {
  const data = slide.data;
  const revealed = props.riddleRevealed === true;
  const chosenId = props.chosenOptionId ?? null;
  const correctOption = data.options.find(
    (option) => option.id === data.correctOptionId,
  );
  const remainingSec =
    props.riddleRemainingMs !== null && props.riddleRemainingMs !== undefined
      ? Math.max(0, Math.ceil(props.riddleRemainingMs / 1000))
      : null;

  const choose = (optionId: string) => {
    if (props.onSelectRiddleOption) {
      props.onSelectRiddleOption(slide.id, optionId);
    } else {
      props.onRevealRiddle?.();
    }
  };

  return (
    <div class="riddle-body slide-riddle">
      <p class="riddle-question">{data.question}</p>
      <ul class="plain-list riddle-options">
        {data.options.map((option, index) => {
          const isCorrect = option.id === data.correctOptionId;
          const isChosen = chosenId === option.id;
          return (
            <li key={option.id}>
              <button
                type="button"
                class={`riddle-option${
                  revealed && isCorrect ? " is-correct" : ""
                }${revealed && isChosen && !isCorrect ? " is-wrong" : ""}`}
                data-nav-ignore="true"
                aria-pressed={isChosen}
                {...(revealed
                  ? { "data-correct": isCorrect ? "true" : "false" }
                  : {})}
                onClick={() => choose(option.id)}
              >
                {texts.slides.optionLetters[index] ?? String(index + 1)}.{" "}
                {option.label}
              </button>
            </li>
          );
        })}
      </ul>

      {revealed ? (
        <div class="riddle-reveal" role="status">
          {chosenId !== null ? (
            <p class="riddle-verdict">
              {chosenId === data.correctOptionId
                ? texts.slides.riddleCorrect
                : `${texts.scenes.riddleWrongPrefix} ${
                    correctOption?.label ?? ""
                  }`.trim()}
            </p>
          ) : null}
          <p class="riddle-answer">
            {texts.slides.riddleAnswer}: {data.reveal}
          </p>
        </div>
      ) : (
        <div class="riddle-waiting">
          <p class="hint">
            {texts.slides.riddleChoose}
            {remainingSec !== null
              ? ` · ${texts.scenes.riddleTimerLabel(remainingSec)}`
              : ""}
          </p>
          <button
            type="button"
            class="riddle-reveal-btn"
            data-nav-ignore="true"
            onClick={() => props.onRevealRiddle?.()}
          >
            {texts.deck.riddleReveal}
          </button>
        </div>
      )}
    </div>
  );
}

function renderBody(props: SlideDomProps): ComponentChildren {
  const { slide, deck } = props;
  switch (slide.kind) {
    case "prologue": {
      const data = slide.data;
      return (
        <div class="prologue-body">
          <p class="lead-stat">
            {formatCompactNumber(data.msgCount)} {texts.slides.messages}
          </p>
          <ul class="plain-list prologue-facts">
            <li>
              {formatNumber(data.activeDays)} {texts.slides.activeDays}
            </li>
            <li>
              {formatNumber(data.participantCount)} {texts.slides.participants}
            </li>
            {data.firstMessage ? (
              <li>
                {texts.slides.firstMessage}: {formatDay(data.firstMessage.day)}
                {data.firstMessage.authorId
                  ? ` (${participantLabel(deck, data.firstMessage.authorId)})`
                  : ""}
              </li>
            ) : null}
          </ul>
          {data.balance && data.balance.length === 2 ? (
            <section class="prologue-balance">
              <h3>{texts.slides.balance}</h3>
              <ul class="plain-list">
                {data.balance.map((entry) => (
                  <li key={entry.participantId}>
                    <strong>
                      {participantLabel(deck, entry.participantId)}
                    </strong>
                    : {texts.scenes.shareMessages}{" "}
                    {formatPercent(entry.msgShare)}, {texts.scenes.shareWords}{" "}
                    {formatPercent(entry.wordShare)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      );
    }
    case "chapter":
      return <ChapterBody slide={slide} data={slide.data} props={props} />;
    case "riddle":
      return <RiddleBody slide={slide} props={props} />;
    case "spikeDay": {
      const data = slide.data;
      return (
        <div class="spike-body">
          <p class="lead-stat">
            {formatDay(data.day)} — {formatNumber(data.msgCount)}{" "}
            {texts.slides.messages}
          </p>
          {data.isFallback ? (
            <p class="hint">{texts.slides.spikeFallbackNote}</p>
          ) : null}
          {data.participantIds.length > 0 ? (
            <section>
              <h3>{texts.slides.spikeParticipants}</h3>
              <ul class="plain-list">
                {data.participantIds.map((id) => (
                  <li key={id}>{participantLabel(deck, id)}</li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.unusualWords.length > 0 ? (
            <section>
              <h3>{texts.slides.unusualWords}</h3>
              <WordList words={data.unusualWords} limit={10} />
            </section>
          ) : null}
        </div>
      );
    }
    case "words":
      return <WordsBody slide={slide} data={slide.data} props={props} />;
    case "mirror":
      return <MirrorBody slide={slide} deck={deck} props={props} />;
    case "finale": {
      const data = slide.data;
      return (
        <div class="finale-body">
          <ul class="plain-list finale-summary">
            {data.summary.map((item, i) => (
              <li key={`${item.label}-${i}`}>
                {item.label}:{" "}
                <strong>
                  {typeof item.value === "number"
                    ? formatNumber(item.value)
                    : item.value}
                </strong>
              </li>
            ))}
          </ul>
          <section class="finale-tracks">
            <h3>{texts.slides.finaleTracks}</h3>
            {deck.tracks.length > 0 ? (
              <>
                <ul class="plain-list">
                  {deck.tracks.map((track, trackIndex) => (
                    <li key={`${track.id}-${trackIndex}`}>
                      <button
                        type="button"
                        class="track-replay-btn"
                        data-nav-ignore="true"
                        onClick={() => props.onPlayTrack?.(trackIndex)}
                      >
                        {track.artist} — {track.title}
                      </button>
                    </li>
                  ))}
                </ul>
                <p class="hint">{texts.slides.finaleTracksNote}</p>
              </>
            ) : (
              <p class="hint">{texts.slides.finaleNoTracks}</p>
            )}
          </section>
          {props.canShare && props.onShare ? (
            <div class="finale-share">
              <button
                type="button"
                data-nav-ignore="true"
                disabled={props.shareBusy === true}
                onClick={props.onShare}
              >
                {props.shareBusy ? texts.share.creating : texts.share.button}
              </button>
            </div>
          ) : null}
        </div>
      );
    }
    case "record": {
      return (
        <ul class="plain-list records-list">
          {slide.data.records.map((record, i) => (
            <RecordFactLine
              key={`${record.code}-${i}`}
              record={record}
              deck={deck}
              slideId={slide.id}
              props={props}
            />
          ))}
        </ul>
      );
    }
    default:
      return <p class="hint">{texts.slides.noData}</p>;
  }
}

/**
 * DOM renderer for every DeckSlide kind.
 * Pure function of props (no hooks, no innerHTML). Includes scratch reveals
 * and mechanics (3 seeded riddles, monthlyTop, YoY, NLP highlights/mood).
 */
export function SlideDom(props: SlideDomProps) {
  const { slide } = props;
  return (
    <article
      class={`deck-slide slide-kind-${slide.kind}`}
      data-slide-id={slide.id}
      data-kind={slide.kind}
    >
      <header class="slide-header">
        <p class="slide-kicker">
          {slide.kind === "riddle" && slide.data.riddle
            ? texts.slides.riddleKinds[slide.data.riddle]
            : slide.kind === "chapter"
              ? `${texts.slides.chapterKicker} ${texts.slides.roman[slide.data.chapterIndex] ?? slide.data.chapterIndex + 1}`
              : slide.title}
        </p>
        <h2 class="slide-title">{slide.title}</h2>
        {slide.subtitle ? <p class="slide-subtitle">{slide.subtitle}</p> : null}
      </header>
      <div class="slide-content">{renderBody(props)}</div>
    </article>
  );
}
