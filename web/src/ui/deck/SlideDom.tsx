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
import { NeonSign } from "../effects/NeonSign.tsx";
import { RbMount } from "../effects/RbMount.tsx";
import { texts } from "../texts.ts";
import {
  FoilCanvas,
  FoilSilkBand,
  HourClockDial,
  Sparkle,
  TicketBarcode,
} from "./DeckGraphics.tsx";
import {
  axisLabel,
  axisNote,
  formatNumber,
  formatPercent,
  formatScalar,
  humanDay,
  humanMonthDay,
  participantInitials,
  participantLabel,
} from "./format.ts";
import { ScratchReveal } from "./ScratchReveal.tsx";
import { getSlideTheme } from "./slideTheme.ts";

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
  if (rem === 0) return `${min} ${texts.slides.minShort}`;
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
  if (record.code === "dm:reply-median" || record.code === "dm:reply-p90") {
    return formatDurationSec(record.value);
  }
  if (record.code.includes("share") || record.code.endsWith("Share")) {
    return `${Math.round(record.value)}%`;
  }
  return formatNumber(record.value);
}

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function BarWordList({
  words,
  limit = 20,
  className = "",
}: {
  words: readonly WordCount[];
  limit?: number;
  className?: string;
}) {
  if (words.length === 0) {
    return <p class="hint">{texts.slides.noWords}</p>;
  }
  const shown = words.slice(0, limit);
  let maxCount = 1;
  for (const item of shown) {
    if (item.c > maxCount) maxCount = item.c;
  }
  return (
    <ul class={`plain-list bar-word-list ${className}`.trim()}>
      {shown.map((item, index) => (
        <li key={`${item.w}-${index}`} class="bar-word-row">
          <div class="bar-word-head">
            <span class="word-text">{item.w}</span>
            <span class="word-count">{formatNumber(item.c)}</span>
          </div>
          <div class="bar-track" aria-hidden="true">
            <span
              class="bar-fill"
              style={{ width: `${Math.max(4, (item.c / maxCount) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function WordChipList({
  words,
  limit = 8,
}: {
  words: readonly WordCount[];
  limit?: number;
}) {
  if (words.length === 0) {
    return <p class="hint">{texts.slides.noWords}</p>;
  }
  return (
    <ul class="plain-list word-chip-list">
      {words.slice(0, limit).map((item, index) => (
        <li key={`${item.w}-${index}`} class="word-chip">
          <span class="word-text">{item.w}</span>
          <span class="word-count">{formatNumber(item.c)}</span>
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
    <span class="emoji-inline">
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
  subHeading = false,
}: {
  emotions: EmotionsData;
  heading: string;
  subHeading?: boolean;
}) {
  if (emotions.labels.length === 0) return null;
  return (
    <section class="emotions-block">
      {subHeading ? <h4>{heading}</h4> : <h3>{heading}</h3>}
      <p class="hint emotions-meta">
        {texts.slides.emotionsPrefix} {formatNumber(emotions.sampleSize)}
        {emotions.note ? ` · ${emotions.note}` : ""}
      </p>
      <ul class="plain-list emotion-list">
        {emotions.labels.map((entry, index) => {
          const ratio =
            entry.value >= 0 && entry.value <= 1
              ? clampRatio(entry.value)
              : null;
          return (
            <li key={`${entry.label}-${index}`} class="emotion-row">
              <div class="bar-word-head">
                <span class="emotion-label">{entry.label}</span>
                <span class="emotion-value">
                  {ratio !== null
                    ? formatPercent(ratio)
                    : formatScalar(entry.value)}
                </span>
              </div>
              {ratio !== null ? (
                <div class="bar-track" aria-hidden="true">
                  <span
                    class="bar-fill bar-fill--alt"
                    style={{ width: `${Math.max(3, ratio * 100)}%` }}
                  />
                </div>
              ) : null}
            </li>
          );
        })}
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
      <dl class="snapshot-dl">
        <div class="snapshot-row">
          <dt>{texts.slides.peakHour}</dt>
          <dd>{formatHour(snap.peakHour)}</dd>
        </div>
        <div class="snapshot-row">
          <dt>{texts.slides.medianLength}</dt>
          <dd>
            {snap.medianLength === null
              ? texts.slides.emptyValue
              : `${formatNumber(snap.medianLength)} ${texts.slides.charsShort}`}
          </dd>
        </div>
        {activePeople !== null ? (
          <div class="snapshot-row">
            <dt>{texts.slides.activePeople}</dt>
            <dd>{formatNumber(activePeople)}</dd>
          </div>
        ) : null}
        {newWord !== null ? (
          <div class="snapshot-row">
            <dt>{texts.slides.newWord}</dt>
            <dd>{newWord}</dd>
          </div>
        ) : null}
        {"topEmoji" in snap ? (
          <div class="snapshot-row">
            <dt>{texts.slides.topEmoji}</dt>
            <dd>
              <EmojiList emojis={snap.topEmoji} />
            </dd>
          </div>
        ) : null}
      </dl>
      {snapWords.length > 0 ? (
        <WordChipList words={snapWords} limit={5} />
      ) : null}
    </div>
  );
}

function FingerprintBlock({ fp }: { fp: Fingerprint }) {
  const items: Array<{
    label: string;
    value: string;
    ratio?: number;
  }> = [
    {
      label: texts.slides.fpParentheses,
      value: formatPercent(fp.parenthesesShare),
      ratio: fp.parenthesesShare,
    },
    {
      label: texts.slides.fpCaps,
      value: formatPercent(fp.capsShare),
      ratio: fp.capsShare,
    },
    {
      label: texts.slides.fpQuestions,
      value: formatPercent(fp.questionShare),
      ratio: fp.questionShare,
    },
    {
      label: texts.slides.fpVoice,
      value: formatPercent(fp.voiceShare),
      ratio: fp.voiceShare,
    },
    {
      label: texts.slides.fpStickers,
      value: formatPercent(fp.stickerShare),
      ratio: fp.stickerShare,
    },
    {
      label: texts.slides.fpNight,
      value: formatPercent(fp.nightShare),
      ratio: fp.nightShare,
    },
    { label: texts.slides.fpEmojiPer100, value: formatScalar(fp.emojiPer100) },
    {
      label: texts.slides.medianLength,
      value: `${formatNumber(fp.medianLength)} ${texts.slides.charsShort}`,
    },
    {
      label: texts.slides.fpMedianReply,
      value: formatDurationSec(fp.medianReplySec),
    },
    {
      label: texts.slides.fpInitiated,
      value: formatPercent(fp.initiatedShare),
      ratio: fp.initiatedShare,
    },
  ];
  return (
    <section class="fingerprint-block">
      <h4>{texts.slides.fingerprint}</h4>
      <dl class="fp-grid">
        {items.map((item) => (
          <div key={item.label} class="fp-cell">
            <dt class="fp-term">{item.label}</dt>
            <dd class="fp-val">{item.value}</dd>
            {item.ratio !== undefined ? (
              <span class="meter-line" aria-hidden="true">
                <span
                  class="meter-line-fill"
                  style={{
                    width: `${Math.max(3, clampRatio(item.ratio) * 100)}%`,
                  }}
                />
              </span>
            ) : null}
          </div>
        ))}
      </dl>
      <p class="fp-emoji-line">
        {texts.slides.topEmoji}: <EmojiList emojis={fp.topEmoji} />
      </p>
    </section>
  );
}

function MirrorCardFull({
  card,
  deck,
  personIndex = 0,
}: {
  card: MirrorCard;
  deck: Deck;
  personIndex?: number;
}) {
  const superFact = superpowerFact(card);
  const participant = deck.participants.find(
    (p) => p.id === card.participantId,
  );
  const initials = participantInitials(participant, personIndex);
  return (
    <section class="mirror-person" data-participant-id={card.participantId}>
      <div class="mirror-card-hero">
        <FoilCanvas className="foil-canvas mirror-card-foil" />
        <div class="mirror-card-hero-content">
          <div class="mirror-card-topline" aria-hidden="true">
            <span class="mirror-card-num">№{personIndex + 1}</span>
            <Sparkle size={18} className="foil-sparkle" />
          </div>
          <div class="mirror-medallion" aria-hidden="true">
            <span>{initials}</span>
          </div>
          <h3 class="mirror-person-name">
            {participantLabel(deck, card.participantId)}
          </h3>
          <p class="mirror-type">
            {texts.slides.conditionalType}:{" "}
            <strong class="mirror-type-name">{card.type.label}</strong>
          </p>
          <p class="mirror-type-note hint">
            {texts.slides.conditionalTypeNote}
          </p>
          <div class="mirror-superpower">
            <span class="mirror-field-label">{texts.slides.superpower}</span>
            {card.superpower ? (
              <>
                <strong class="superpower-title">
                  {card.superpower.label}
                </strong>
                <span class="superpower-fact">
                  {superFact.value
                    ? `${superFact.value} · ${superFact.label}`
                    : superFact.label}
                </span>
              </>
            ) : (
              <span class="superpower-fact">{texts.slides.noSuperpower}</span>
            )}
          </div>
        </div>
      </div>

      {card.highlights && card.highlights.length > 0 ? (
        <section class="mirror-highlights">
          <h4>{texts.slides.highlightsTitle}</h4>
          <ul class="plain-list highlight-pairs">
            {card.highlights.slice(0, MIRROR_HIGHLIGHT_COUNT).map((h) => (
              <li
                key={h.code}
                class="highlight-pair"
                data-highlight-code={h.code}
              >
                <span class="highlight-label">{h.label}</span>
                <strong class="highlight-value">{h.value}</strong>
                {h.detail ? (
                  <span class="highlight-detail">{h.detail}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section class="mirror-axes">
        <h4>{texts.slides.axes}</h4>
        <ul class="plain-list axis-list">
          {card.axes.map((axis) => (
            <li key={axis.code} class="axis-row">
              <div class="bar-word-head">
                <span class="axis-name">{axisLabel(axis.code)}</span>
                <strong class="axis-value">{formatPercent(axis.value)}</strong>
              </div>
              <div class="bar-track" aria-hidden="true">
                <span
                  class="bar-fill"
                  style={{
                    width: `${Math.max(3, clampRatio(axis.value) * 100)}%`,
                  }}
                />
              </div>
              {axisNote(axis.code) ? (
                <p class="axis-note">{axisNote(axis.code)}</p>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <FingerprintBlock fp={card.fingerprint} />

      {card.favoriteWords && card.favoriteWords.length > 0 ? (
        <section class="mirror-fav-words">
          <h4>{texts.slides.favoriteWords}</h4>
          <WordChipList words={card.favoriteWords} limit={5} />
        </section>
      ) : null}

      <div class="mirror-links-facts">
        {card.fastestReplyToId ? (
          <p class="mirror-fact-line">
            {texts.slides.fastestReply}:{" "}
            <strong>{participantLabel(deck, card.fastestReplyToId)}</strong>
          </p>
        ) : null}
        {card.twinId ? (
          <p class="mirror-fact-line">
            {texts.slides.twin}:{" "}
            <strong>{participantLabel(deck, card.twinId)}</strong>
          </p>
        ) : null}
      </div>

      {card.became ? (
        <section class="mirror-became">
          <h4>{texts.slides.became}</h4>
          <div class="snapshot-grid">
            <WindowSnapshotBlock
              title={texts.slides.thenLabel}
              snap={card.became.before}
            />
            <WindowSnapshotBlock
              title={texts.slides.now}
              snap={card.became.after}
            />
          </div>
        </section>
      ) : null}

      {card.emotions ? (
        <EmotionsBlock
          emotions={card.emotions}
          heading={texts.slides.moodTitle}
          subHeading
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
  const activePersonIndex = Math.max(
    0,
    data.participants.findIndex((p) => p.id === activeId),
  );
  const otherCards = data.cards.filter((c) => c.participantId !== activeId);
  const fullList = data.cards.length <= 2;

  return (
    <div class="mirror-body">
      {selectableList.length > 1 ? (
        <fieldset class="mirror-select">
          <legend>{texts.slides.chooseYourself}</legend>
          <div class="mirror-select-pills">
            {selectableList.map((p) => (
              <button
                key={p.id}
                type="button"
                class="mirror-person-btn"
                data-nav-ignore="true"
                aria-pressed={p.id === activeId}
                onClick={() => props.onSelectMirror?.(p.id)}
              >
                {participantLabel(deck, p.id)}
              </button>
            ))}
          </div>
        </fieldset>
      ) : !data.selectable ? (
        <p class="hint mirror-noselect-note">{texts.slides.noSelect}</p>
      ) : null}

      {activeCard ? (
        <div class="mirror-stack">
          <span class="mirror-stack-sheet sheet-a" aria-hidden="true" />
          <span class="mirror-stack-sheet sheet-b" aria-hidden="true" />
          <span class="mirror-stack-sheet sheet-c" aria-hidden="true" />
          <div class="mirror-stack-active">
            <MirrorCardFull
              card={activeCard}
              deck={deck}
              personIndex={activePersonIndex}
            />
          </div>
        </div>
      ) : (
        <p class="hint">{texts.slides.noData}</p>
      )}

      {fullList
        ? otherCards.map((card, i) => (
            <div key={card.participantId} class="mirror-secondary-card">
              <MirrorCardFull
                card={card}
                deck={deck}
                personIndex={
                  data.participants.findIndex(
                    (p) => p.id === card.participantId,
                  ) >= 0
                    ? data.participants.findIndex(
                        (p) => p.id === card.participantId,
                      )
                    : i + 1
                }
              />
            </div>
          ))
        : null}

      {!fullList && otherCards.length > 0 ? (
        <section class="mirror-others">
          <h3>{texts.deck.mirrorMore}</h3>
          <ul class="plain-list mirror-others-list">
            {otherCards.map((card) => {
              const fact = superpowerFact(card);
              return (
                <li key={card.participantId} class="mirror-other-item">
                  <div class="mirror-other-head">
                    <strong class="mirror-other-name">
                      {participantLabel(deck, card.participantId)}
                    </strong>
                    <span class="mirror-other-type">{card.type.label}</span>
                  </div>
                  <p class="mirror-other-line">
                    {card.superpower
                      ? `${card.superpower.label}${fact.value ? ` · ${fact.value}` : ""}`
                      : texts.slides.noSuperpower}
                  </p>
                  {(card.highlights ?? []).length > 0 ? (
                    <p class="mirror-other-line hint">
                      {(card.highlights ?? [])
                        .slice(0, 2)
                        .map((h) => `${h.label}: ${h.value}`)
                        .join(" · ")}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {data.pairRoles && data.pairRoles.length > 0 ? (
        <section class="mirror-pair-roles">
          <h3>{texts.slides.pairRoles}</h3>
          <ul class="plain-list pair-role-list">
            {data.pairRoles.map((role) => (
              <li key={role.participantId} class="pair-role-item">
                <div class="bar-word-head">
                  <strong>{participantLabel(deck, role.participantId)}</strong>
                  <span class="pair-role-name">{role.role}</span>
                </div>
                <p class="axis-note">{role.evidence}</p>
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
  const personName =
    record.participantId && record.code !== "topAuthor"
      ? participantLabel(deck, record.participantId)
      : "";
  const showPersonSuffix =
    personName !== "" && !record.label.includes(personName);

  if (record.code === "topAuthor" && !deck.privacy.hideNames) {
    return (
      <div
        class="record-fact record-fact--scratch"
        data-record-code={record.code}
      >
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
          <span class="scratch-person-name">{label}</span>
          <span class="scratch-person-meta">{value}</span>
        </ScratchReveal>
      </div>
    );
  }

  return (
    <div class="record-fact" data-record-code={record.code}>
      <span class="record-fact-label">{label}</span>
      <strong class="record-fact-value">{value}</strong>
      {showPersonSuffix ? (
        <span class="record-fact-person">{personName}</span>
      ) : null}
    </div>
  );
}

function RecordBody({
  slide,
  deck,
  props,
}: {
  slide: DeckSlide & { kind: "record" };
  deck: Deck;
  props: SlideDomProps;
}) {
  const records = slide.data.records;

  if (slide.id === "s20") {
    const topRecord = records.find((r) => r.code === "topAuthor") ?? records[0];
    const topParticipant = topRecord?.participantId
      ? deck.participants.find((p) => p.id === topRecord.participantId)
      : undefined;
    const topPersonIdx = topRecord?.participantId
      ? Math.max(
          0,
          deck.participants.findIndex((p) => p.id === topRecord.participantId),
        )
      : 0;
    const initials = participantInitials(topParticipant, topPersonIdx);
    const rest = records.filter((r) => r.code !== "topAuthor");
    return (
      <div class="record-body record-body--top-author">
        <div class="award-ticket">
          <FoilCanvas className="foil-canvas award-ticket-foil" />
          <span class="award-ticket-side" aria-hidden="true">
            {texts.slides.footer}
          </span>
          <Sparkle size={26} className="foil-sparkle award-sparkle s1" />
          <Sparkle size={16} className="foil-sparkle award-sparkle s2" />
          <Sparkle size={20} className="foil-sparkle award-sparkle s3" />
          <div class="award-ticket-inner">
            <div class="award-medallion" aria-hidden="true">
              <span>{initials}</span>
            </div>
            {topRecord ? (
              <RecordFactLine
                record={topRecord}
                deck={deck}
                slideId={slide.id}
                props={props}
              />
            ) : (
              <p class="hint">{texts.slides.noData}</p>
            )}
            {rest.length > 0 ? (
              <div class="award-ticket-stats">
                {rest.map((record, i) => (
                  <RecordFactLine
                    key={`${record.code}-${i}`}
                    record={record}
                    deck={deck}
                    slideId={slide.id}
                    props={props}
                  />
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  if (slide.id === "s21") {
    const typoRecord = records.find((r) => r.code === "typoOfYear");
    const rest = records.filter((r) => r.code !== "typoOfYear");
    return (
      <div class="record-body record-body--typo">
        {typoRecord ? (
          <div class="typo-hero">
            <div class="typo-wrong-line">
              <span class="typo-wrong-word">{typoRecord.label}</span>
            </div>
            <svg
              class="typo-arrow-svg"
              viewBox="0 0 48 24"
              width="48"
              height="24"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M2 12h42m-11-9 11 9-11 9"
                fill="none"
                stroke="currentColor"
                stroke-width="3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <div class="typo-right-line">
              <span class="typo-right-word">{typoRecord.value}</span>
            </div>
          </div>
        ) : null}
        <div class="typo-facts-list">
          {rest.map((record, i) => (
            <RecordFactLine
              key={`${record.code}-${i}`}
              record={record}
              deck={deck}
              slideId={slide.id}
              props={props}
            />
          ))}
        </div>
      </div>
    );
  }

  // Comparative record rows (DM balance / reply speed / initiator / generic records).
  const numericValues = records
    .map((r) => (typeof r.value === "number" ? r.value : 0))
    .filter((v) => v > 0);
  const maxNumeric = Math.max(1, ...numericValues);
  return (
    <div class="record-body record-body--compare">
      <ul class="plain-list record-compare-list">
        {records.map((record, i) => {
          const ratio =
            typeof record.value === "number"
              ? record.code.includes("share")
                ? clampRatio(record.value / 100)
                : clampRatio(record.value / maxNumeric)
              : 0;
          return (
            <li key={`${record.code}-${i}`} class="record-compare-item">
              <div class="record-compare-top">
                {record.participantId ? (
                  <span class="mini-monogram" aria-hidden="true">
                    {participantInitials(
                      deck.participants.find(
                        (p) => p.id === record.participantId,
                      ),
                      Math.max(
                        0,
                        deck.participants.findIndex(
                          (p) => p.id === record.participantId,
                        ),
                      ),
                    )}
                  </span>
                ) : null}
                <span class="record-compare-label">{record.label}</span>
                <strong class="record-compare-value">
                  {formatRecordValue(record)}
                </strong>
              </div>
              <div class="bar-track record-compare-track" aria-hidden="true">
                <span
                  class="bar-fill"
                  style={{ width: `${Math.max(4, ratio * 100)}%` }}
                />
              </div>
              {record.participantId &&
              !record.label.includes(
                participantLabel(deck, record.participantId),
              ) ? (
                <p class="axis-note">
                  {participantLabel(deck, record.participantId)}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {records.length === 0 ? <p class="hint">{texts.slides.noData}</p> : null}
    </div>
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
  const isBornDied = slide.id === "s16";

  const lifecycle = (
    <div class="words-lifecycle">
      <section class="lifecycle-col lifecycle-born">
        <h3>{texts.slides.born}</h3>
        <BarWordList words={data.born} limit={10} />
      </section>
      <section class="lifecycle-col lifecycle-died">
        <h3>{texts.slides.died}</h3>
        <p class="hint lifecycle-lead">{texts.scenes.diedLead}</p>
        <BarWordList words={data.died} limit={10} />
      </section>
    </div>
  );

  return (
    <div class="words-body">
      {isBornDied ? (
        <>
          {topWord ? (
            <section class="words-hero words-hero--direct">
              <p class="words-hero-label">{texts.scenes.wordsHeroLabel}</p>
              <p class="hero-word-direct">
                <strong>{topWord.w}</strong>
                <span class="hero-word-count">{formatNumber(topWord.c)}</span>
              </p>
            </section>
          ) : null}
          {lifecycle}
        </>
      ) : topWord ? (
        <section class="words-hero">
          <p class="words-hero-label">{texts.scenes.wordsHeroLabel}</p>
          <div class="words-scratch-card">
            <Sparkle size={22} className="foil-sparkle words-sparkle sp-a" />
            <Sparkle size={14} className="foil-sparkle words-sparkle sp-b" />
            <p class="hero-word">
              <ScratchReveal
                revealKey={`${slide.id}:topWord`}
                revealed={
                  props.revealedScratches?.has(`${slide.id}:topWord`) ?? false
                }
                onReveal={(key) => props.onRevealScratch?.(key)}
                autoReveal={props.scratchAutoReveal ?? false}
              >
                <span class="hero-word-value">{topWord.w}</span>
                <span class="hero-word-count">
                  {formatNumber(topWord.c)} {texts.slides.wordsShort}
                </span>
              </ScratchReveal>
            </p>
          </div>
        </section>
      ) : null}

      <section class="words-top-block">
        <h3>{texts.slides.topWords}</h3>
        <BarWordList words={restWords.length > 0 ? restWords : data.topWords} />
      </section>

      {isBornDied ? null : lifecycle}

      {data.monthlyTop && data.monthlyTop.length > 0 ? (
        <section class="monthly-top">
          <h3>{texts.slides.monthlyTopTitle}</h3>
          <ul class="plain-list month-strip">
            {data.monthlyTop.map((entry) => (
              <li key={entry.month} class="month-row">
                <span class="month-tag">{humanMonthDay(entry.month)}</span>
                <ul class="plain-list month-word-chips">
                  {entry.words.map((w, idx) => (
                    <li key={`${w.w}-${idx}`} class="month-word-chip">
                      {w.w}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.tilt ? (
        <section class="tilt-block">
          <h3>{texts.slides.tilt}</h3>
          <p class="tilt-lead">
            <strong>{data.tilt.label}</strong> ·{" "}
            {formatPercent(data.tilt.share)}
          </p>
          {data.tilt.shares ? (
            <ul class="plain-list tilt-shares-list">
              {(Object.keys(tiltLabels) as TiltCode[])
                .filter((code) => data.tilt?.shares?.[code] !== undefined)
                .map((code) => {
                  const val = data.tilt?.shares?.[code] ?? 0;
                  return (
                    <li key={code} class="tilt-share-row">
                      <div class="bar-word-head">
                        <span>{tiltLabels[code]}</span>
                        <span>{formatPercent(val)}</span>
                      </div>
                      <div class="bar-track" aria-hidden="true">
                        <span
                          class="bar-fill"
                          style={{
                            width: `${Math.max(3, clampRatio(val) * 100)}%`,
                          }}
                        />
                      </div>
                    </li>
                  );
                })}
            </ul>
          ) : null}
          {data.tilt.signs.length > 0 ? (
            <ul class="plain-list sign-chip-list">
              {data.tilt.signs.map((sign, i) => (
                <li key={`${sign}-${i}`} class="sign-chip">
                  {sign}
                </li>
              ))}
            </ul>
          ) : null}
          {data.tilt.confidenceNote ? (
            <p class="hint tilt-note">{data.tilt.confidenceNote}</p>
          ) : null}
        </section>
      ) : null}

      {data.mood ? (
        <EmotionsBlock emotions={data.mood} heading={texts.slides.moodTitle} />
      ) : null}

      {data.thenNow ? (
        <section class="then-now">
          <h3>{texts.slides.thenNow}</h3>
          <div class="snapshot-grid">
            <WindowSnapshotBlock
              title={texts.slides.thenLabel}
              snap={data.thenNow.before}
            />
            <WindowSnapshotBlock
              title={texts.slides.now}
              snap={data.thenNow.after}
            />
          </div>
        </section>
      ) : null}

      {data.pairWords ? (
        <section class="pair-words">
          <h3>{texts.slides.pairWords}</h3>
          <p class="group-label">{texts.slides.pairShared}</p>
          <WordChipList words={data.pairWords.shared} limit={10} />
          <p class="group-label">{texts.slides.pairPersonal}</p>
          <ul class="plain-list pair-personal-list">
            {data.pairWords.personal.map((item) => (
              <li key={item.participantId} class="pair-personal-row">
                <strong>
                  {participantLabel(props.deck, item.participantId)}
                </strong>
                <span class="pair-personal-words">
                  {item.words.map((w) => w.w).join(", ")}
                </span>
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
          <div class="yoy-cards">
            {data.yoy.cards.slice(0, 3).map((card) => (
              <div key={card.code} class="yoy-card">
                <h4>{card.title}</h4>
                <ul class="plain-list yoy-row-list">
                  {card.rows.map((row, i) => (
                    <li key={`${row.label}-${i}`} class="yoy-row">
                      <span class="yoy-row-label">{row.label}</span>
                      <span class="yoy-row-values">
                        <strong class="yoy-current">{row.current}</strong>
                        <span class="yoy-prev">
                          {texts.slides.yoyPrevious}: {row.previous}
                        </span>
                        <span class="yoy-delta">{row.delta}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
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

  if (isCalendar) {
    return (
      <div class="chapter-body chapter-body--calendar">
        <p class="chapter-meta-pill">
          {formatDay(data.period.from)} — {formatDay(data.period.to)}
        </p>
        <p class="calendar-total">
          <strong>{formatNumber(data.msgCount)}</strong>
          <span>{texts.slides.messages}</span>
        </p>
        <section class="calendar-bars">
          <h3>{texts.slides.chapterWords}</h3>
          <BarWordList words={data.topWords} limit={12} />
        </section>
        {data.record ? (
          <section class="chapter-record">
            <h3>{texts.slides.recordKicker}</h3>
            <div class="chapter-record-box">
              <RecordFactLine
                record={data.record}
                deck={props.deck}
                slideId={slide.id}
                props={props}
              />
            </div>
          </section>
        ) : null}
      </div>
    );
  }

  if (isHours) {
    return (
      <div class="chapter-body chapter-body--hours">
        <p class="chapter-meta-pill">
          {formatDay(data.period.from)} — {formatDay(data.period.to)}
        </p>
        <div class="hour-dial-wrap">
          <HourClockDial
            words={data.topWords}
            id={`${slide.id}-dial`}
            label={slide.title}
          />
        </div>
        {data.record ? (
          <section class="chapter-record">
            <h3>{texts.scenes.nightShareLabel}</h3>
            <div class="chapter-record-box">
              <RecordFactLine
                record={data.record}
                deck={props.deck}
                slideId={slide.id}
                props={props}
              />
            </div>
          </section>
        ) : null}
        <details class="hours-exact-details">
          <summary>{texts.slides.topWords}</summary>
          <ul class="plain-list month-or-hour-list">
            {data.topWords.map((item) => (
              <li key={item.w} class="hour-value-row">
                <span>{item.w}</span>
                <span>{formatNumber(item.c)}</span>
              </li>
            ))}
          </ul>
        </details>
      </div>
    );
  }

  return (
    <div class="chapter-body">
      <p class="chapter-meta-pill">
        {formatDay(data.period.from)} — {formatDay(data.period.to)}
      </p>
      <p class="chapter-big-count">
        <strong>{formatNumber(data.msgCount)}</strong>
        <span class="chapter-count-unit">{texts.deck.chapterMessages}</span>
      </p>
      {data.topParticipantId ? (
        <p class="chapter-top-person">
          <span>{texts.slides.topParticipant}:</span>{" "}
          <strong>{participantLabel(props.deck, data.topParticipantId)}</strong>
        </p>
      ) : null}
      <section class="chapter-words">
        <h3>{texts.slides.chapterWords}</h3>
        <BarWordList words={data.topWords} limit={10} />
      </section>
      {data.record ? (
        <section class="chapter-record">
          <h3>{texts.slides.recordKicker}</h3>
          <div class="chapter-record-box">
            <RecordFactLine
              record={data.record}
              deck={props.deck}
              slideId={slide.id}
              props={props}
            />
          </div>
        </section>
      ) : null}
      {data.spikeMemory ? (
        <section class="chapter-memory">
          <h3>{texts.slides.spikeMemory}</h3>
          <p class="chapter-memory-fact">
            <strong>{formatDay(data.spikeMemory.day)}</strong> —{" "}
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
  const timerRatio =
    remainingSec !== null && data.revealAfterSec > 0
      ? clampRatio(remainingSec / data.revealAfterSec)
      : null;

  const choose = (optionId: string) => {
    if (props.onSelectRiddleOption) {
      props.onSelectRiddleOption(slide.id, optionId);
    } else {
      props.onRevealRiddle?.();
    }
  };

  const detailEntries = Object.entries(data.detail ?? {}).filter(
    ([, value]) => value !== null && value !== undefined,
  );

  return (
    <div class="riddle-body slide-riddle">
      {data.riddle === "nightOwl" ? (
        <div class="riddle-neon" data-nav-ignore="true">
          <NeonSign
            id={`neon-${slide.id}`}
            text="03:00"
            color="#D5FA69"
            glowColor="#B5A7FF"
            coreColor="#FAFFF0"
          />
        </div>
      ) : null}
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
                <span class="riddle-letter">
                  {texts.slides.optionLetters[index] ?? String(index + 1)}
                </span>
                <span class="riddle-opt-text">{option.label}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {revealed ? (
        <div class="riddle-reveal" role="status">
          {chosenId !== null ? (
            <p
              class={`riddle-verdict${
                chosenId === data.correctOptionId ? " is-right" : " is-miss"
              }`}
            >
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
          {detailEntries.length > 0 ? (
            <ul class="plain-list riddle-detail-list">
              {detailEntries.slice(0, 5).map(([key, value]) => (
                <li key={key} class="riddle-detail-chip">
                  {key}: {formatScalar(value)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <div class="riddle-waiting">
          {timerRatio !== null ? (
            <div class="riddle-timer-track" aria-hidden="true">
              <span
                class="riddle-timer-fill"
                style={{ width: `${timerRatio * 100}%` }}
              />
            </div>
          ) : null}
          <p class="hint riddle-hint-line">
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

function PrologueBody({
  data,
  deck,
}: {
  data: Extract<DeckSlide, { kind: "prologue" }>["data"];
  deck: Deck;
}) {
  return (
    <div class="prologue-body">
      <div class="prologue-hero-stat">
        <RbMount
          effect="countUp"
          needsGlSlot={false}
          className="prologue-count-up"
          props={{
            to: data.msgCount,
            from: 0,
            duration: 1.15,
            separator: " ",
            mode: "count",
            trigger: "load",
            startWhen: true,
          }}
        >
          <span class="prologue-count">{formatNumber(data.msgCount)}</span>
        </RbMount>
        <p class="prologue-count-unit">{texts.slides.messages}</p>
      </div>

      <div class="prologue-stat-grid">
        <div class="stat-pair">
          <span class="stat-pair-label">{texts.slides.activeDays}</span>
          <strong class="stat-pair-value tone-lavender">
            {formatNumber(data.activeDays)}
          </strong>
        </div>
        <div class="stat-pair">
          <span class="stat-pair-label">{texts.slides.participants}</span>
          <strong class="stat-pair-value tone-coral">
            {formatNumber(data.participantCount)}
          </strong>
        </div>
      </div>

      {data.firstMessage ? (
        <p class="prologue-first">
          <span>{texts.slides.firstMessage}:</span>{" "}
          <strong>{formatDay(data.firstMessage.day)}</strong>
          {data.firstMessage.authorId ? (
            <span> ({participantLabel(deck, data.firstMessage.authorId)})</span>
          ) : null}
        </p>
      ) : null}

      {data.balance && data.balance.length === 2 ? (
        <section class="prologue-balance">
          <h3>{texts.slides.balance}</h3>
          <div class="balance-split-track" aria-hidden="true">
            <span
              class="balance-split-a"
              style={{
                width: `${clampRatio(data.balance[0]?.msgShare ?? 0.5) * 100}%`,
              }}
            />
          </div>
          <ul class="plain-list balance-list">
            {data.balance.map((entry, idx) => (
              <li key={entry.participantId} class="balance-row">
                <strong class="balance-name">
                  {participantLabel(deck, entry.participantId)}
                </strong>
                <span class="balance-nums">
                  {texts.scenes.shareMessages} {formatPercent(entry.msgShare)},{" "}
                  {texts.scenes.shareWords} {formatPercent(entry.wordShare)}
                </span>
                <span class={`balance-dot tone-${idx}`} aria-hidden="true" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function SpikeBody({
  data,
  deck,
}: {
  data: Extract<DeckSlide, { kind: "spikeDay" }>["data"];
  deck: Deck;
}) {
  return (
    <div class="spike-body">
      <p class="spike-date">{formatDay(data.day)}</p>
      <p class="spike-count">
        <strong>{formatNumber(data.msgCount)}</strong>
        <span class="spike-count-unit">{texts.slides.messages}</span>
      </p>
      {data.isFallback ? (
        <p class="hint spike-fallback-note">{texts.slides.spikeFallbackNote}</p>
      ) : null}
      {data.participantIds.length > 0 ? (
        <section class="spike-people">
          <h3>{texts.slides.spikeParticipants}</h3>
          <ul class="plain-list person-chip-list">
            {data.participantIds.map((id) => {
              const idx = deck.participants.findIndex((p) => p.id === id);
              const participant = idx >= 0 ? deck.participants[idx] : undefined;
              return (
                <li key={id} class="person-chip">
                  <span class="mini-monogram" aria-hidden="true">
                    {participantInitials(participant, Math.max(0, idx))}
                  </span>
                  <span>{participantLabel(deck, id)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {data.unusualWords.length > 0 ? (
        <section class="spike-words">
          <h3>{texts.slides.unusualWords}</h3>
          <BarWordList words={data.unusualWords} limit={10} />
        </section>
      ) : null}
    </div>
  );
}

function PlayGlyph() {
  return (
    <svg
      class="track-play-glyph"
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4.5 2.4v11.2L13.5 8z" fill="currentColor" />
    </svg>
  );
}

function FinaleBody({
  slide,
  deck,
  props,
}: {
  slide: DeckSlide & { kind: "finale" };
  deck: Deck;
  props: SlideDomProps;
}) {
  const data = slide.data;
  return (
    <div class="finale-body">
      <div class="finale-ticket">
        <FoilSilkBand id={`silk-${slide.id}`} className="foil-silk-band" />
        <div class="finale-ticket-body">
          <ul class="plain-list finale-summary">
            {data.summary.map((item, i) => (
              <li key={`${item.label}-${i}`} class="finale-summary-item">
                <span class="finale-item-label">{item.label}</span>
                <strong class="finale-item-value">
                  {typeof item.value === "number"
                    ? formatNumber(item.value)
                    : item.value}
                </strong>
              </li>
            ))}
          </ul>
          <div class="finale-barcode-row">
            <TicketBarcode className="ticket-barcode" />
            <span class="finale-year-mark">{deck.year}</span>
          </div>
        </div>
        <div class="finale-ticket-stub">
          <section class="finale-tracks">
            <h3>{texts.slides.finaleTracks}</h3>
            {deck.tracks.length > 0 ? (
              <>
                <ul class="plain-list finale-track-list">
                  {deck.tracks.map((track, trackIndex) => (
                    <li key={`${track.id}-${trackIndex}`}>
                      <button
                        type="button"
                        class="track-replay-btn"
                        data-nav-ignore="true"
                        onClick={() => props.onPlayTrack?.(trackIndex)}
                      >
                        <PlayGlyph />
                        <span class="track-replay-label">
                          {track.artist} — {track.title}
                        </span>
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
        </div>
      </div>

      <div class="curved-loop-stamp" data-nav-ignore="true" aria-hidden="true">
        <RbMount
          effect="curvedLoop"
          needsGlSlot={false}
          decorative
          className="curved-loop-mount"
          props={{
            marqueeText: `${texts.slides.footer} • ${deck.year} • `,
            speed: 26,
            curveAmount: 90,
            shape: "arc",
            fontSize: 28,
            fontWeight: 800,
            color: "#B5A7FF",
            interactive: false,
            pauseOnHover: false,
            separator: "•",
            edgeFade: 0.12,
          }}
        >
          <span>{texts.slides.footer}</span>
        </RbMount>
      </div>

      {props.canShare && props.onShare ? (
        <div class="finale-share">
          <button
            type="button"
            class="finale-share-btn"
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

function renderBody(props: SlideDomProps): ComponentChildren {
  const { slide, deck } = props;
  switch (slide.kind) {
    case "prologue":
      return <PrologueBody data={slide.data} deck={deck} />;
    case "chapter":
      return <ChapterBody slide={slide} data={slide.data} props={props} />;
    case "riddle":
      return <RiddleBody slide={slide} props={props} />;
    case "spikeDay":
      return <SpikeBody data={slide.data} deck={deck} />;
    case "words":
      return <WordsBody slide={slide} data={slide.data} props={props} />;
    case "mirror":
      return <MirrorBody slide={slide} deck={deck} props={props} />;
    case "finale":
      return <FinaleBody slide={slide} deck={deck} props={props} />;
    case "record":
      return <RecordBody slide={slide} deck={deck} props={props} />;
    default:
      return <p class="hint">{texts.slides.noData}</p>;
  }
}

function colophonTag(slide: DeckSlide): string {
  switch (slide.kind) {
    case "riddle":
      return slide.data.riddle
        ? texts.slides.riddleKinds[slide.data.riddle]
        : texts.slides.riddleKicker;
    case "chapter":
      return `${texts.slides.chapterKicker} ${
        texts.slides.roman[slide.data.chapterIndex] ??
        slide.data.chapterIndex + 1
      }`;
    case "prologue":
      return texts.slides.prologueKicker;
    case "spikeDay":
      return slide.data.isFallback
        ? texts.slides.spikeFallbackKicker
        : texts.slides.spikeKicker;
    case "words":
      return texts.slides.wordsKicker;
    case "mirror":
      return texts.slides.mirrorKicker;
    case "finale":
      return texts.slides.finaleKicker;
    case "record":
      return texts.slides.recordsKicker;
    default:
      return "";
  }
}

/**
 * DOM renderer for every DeckSlide kind.
 * Pure function of props (no hooks, no innerHTML). Interactive/stateful
 * React Bits effects mount lazily via hook-free <RbMount> portals.
 */
export function SlideDom(props: SlideDomProps) {
  const { slide } = props;
  const theme = getSlideTheme(slide);
  return (
    <article
      class={`deck-slide slide-kind-${slide.kind} slide-variant-${theme.variant}`}
      data-slide-id={slide.id}
      data-kind={slide.kind}
      style={theme.style}
    >
      <header class="slide-header">
        <h2 class="slide-title">{slide.title}</h2>
        {slide.subtitle && slide.subtitle !== slide.title ? (
          <p class="slide-subtitle">{slide.subtitle}</p>
        ) : null}
      </header>
      <div class="slide-content">{renderBody(props)}</div>
      <footer class="slide-colophon">
        <span class="slide-colophon-brand">{texts.slides.footer}</span>
        <span class="slide-colophon-tag">{colophonTag(slide)}</span>
      </footer>
    </article>
  );
}
