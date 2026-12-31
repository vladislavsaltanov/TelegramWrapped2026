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
import { groupMonthlyTopByQuarter } from "../../deck/wordQuarters.ts";
import {
  Beat,
  BlurText,
  CountUp,
  DecryptedText,
  FoilCard,
  GlyphField,
  GradientDisplay,
  Heatwave,
  IconGrid,
  IconMusic,
  IconShare,
  IconSparkle,
  IconTrophy,
  LineSpiral,
  NeonText,
  ShinyText,
  SpecularButton,
  SplitFlapBadge,
  StarBorder,
  type StoryActItem,
  ThoughtLine,
} from "../fx/index.ts";
import { texts } from "../texts.ts";
import {
  axisLabel,
  axisNote,
  formatCompactNumber,
  formatNumber,
  formatPercent,
  formatScalar,
  humanDay,
  participantLabel,
} from "./format.ts";
import { ScratchReveal } from "./ScratchReveal.tsx";

export interface SlideDomProps {
  slide: DeckSlide;
  deck: Deck;
  index?: number;
  subIndex?: number;
  /** Which beat of the slide to render: acts are flattened into sub-slides. */
  actIndex?: number;
  /** True for the 150 ms exit beat before the next slide mounts. */
  leaving?: boolean;
  paused?: boolean;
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
  canOpenRecords?: boolean;
  onOpenRecords?: (mode: "showcase" | "other") => void;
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

/** Honest superpower metric formatted by its code. */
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

/**
 * Number of beats a slide unfolds into. The player flattens every act into
 * its own sub-slide (owner rule: one idea per slide, switched with arrows),
 * so this must stay in sync with the act-building conditions in the bodies.
 */
export function slideActCount(slide: DeckSlide, mode: Deck["mode"]): number {
  const atLeastOne = (count: number) => Math.max(1, count);
  switch (slide.kind) {
    case "prologue":
      return 2;
    case "chapter": {
      if (slide.id === "s12" || slide.id === "s15") return 1;
      const data = slide.data;
      return atLeastOne(
        1 +
          (data.topWords.length > 0 ? 1 : 0) +
          (data.record !== null || data.spikeMemory !== null ? 1 : 0),
      );
    }
    case "riddle":
      return 1;
    case "spikeDay": {
      const data = slide.data;
      return atLeastOne(
        1 +
          (data.participantIds.length > 0 || data.unusualWords.length > 0
            ? 1
            : 0),
      );
    }
    case "words": {
      if (slide.id === "s16") return 1;
      const data = slide.data;
      const hasHero = data.topWords[0] !== undefined;
      const hasMonthly = Boolean(data.monthlyTop && data.monthlyTop.length > 0);
      const hasTilt = Boolean(data.tilt);
      const hasMood = Boolean(data.mood);
      const hasLifecycle =
        mode !== "dm" && (data.born.length > 0 || data.died.length > 0);
      const hasThenNow = Boolean(data.thenNow);
      const hasPairOrYoy = Boolean(data.pairWords) || Boolean(data.yoy);
      return atLeastOne(
        (hasHero ? 1 : 0) +
          1 +
          (hasMonthly ? 1 : 0) +
          (hasTilt ? 1 : 0) +
          (hasMood ? 1 : 0) +
          (hasLifecycle ? 1 : 0) +
          (hasThenNow ? 1 : 0) +
          (hasPairOrYoy ? 1 : 0),
      );
    }
    case "mirror": {
      const data = slide.data;
      // s17 is the award ceremony: one beat per person card (max two).
      if (slide.id === "s17") return atLeastOne(data.cards.slice(0, 2).length);
      const activeCard = data.cards[0];
      if (!activeCard) return 1;
      const highlights = Math.min(
        MIRROR_HIGHLIGHT_COUNT,
        (activeCard.highlights ?? []).length,
      );
      const restHighlights = Math.max(0, highlights - 4);
      const hasRestOrFav =
        restHighlights > 0 || (activeCard.favoriteWords?.length ?? 0) > 0;
      const hasRolesOrOthers =
        (data.pairRoles?.length ?? 0) > 0 || data.cards.length > 1;
      const hasBecame = Boolean(activeCard.became);
      const hasEmotions = Boolean(activeCard.emotions ?? data.emotions);
      return atLeastOne(
        1 +
          (highlights > 0 ? 1 : 0) +
          (hasRestOrFav ? 1 : 0) +
          (hasRolesOrOthers ? 1 : 0) +
          2 +
          (hasBecame ? 1 : 0) +
          (hasEmotions ? 1 : 0),
      );
    }
    case "record":
      return 1;
    case "finale":
      return 3;
    default:
      return 1;
  }
}

/**
 * Reading-time duration per sub-slide (ms): short hero numbers move faster
 * while dense lists, axes, fingerprints, and wishes stay on screen longer.
 */
export function slideBeatDurationsMs(
  slide: DeckSlide,
  mode: Deck["mode"],
): number[] {
  switch (slide.kind) {
    case "prologue":
      return [6_500, 9_500];
    case "chapter": {
      if (slide.id === "s12" || slide.id === "s15") return [11_000];
      const data = slide.data;
      const out = [7_500];
      if (data.topWords.length > 0) out.push(11_500);
      if (data.record !== null || data.spikeMemory !== null) out.push(10_500);
      return out;
    }
    case "riddle":
      return [15_000];
    case "spikeDay": {
      const data = slide.data;
      const out = [7_500];
      if (data.participantIds.length > 0 || data.unusualWords.length > 0) {
        out.push(11_500);
      }
      return out;
    }
    case "words": {
      if (slide.id === "s16") return [11_500];
      const data = slide.data;
      const out: number[] = [];
      if (data.topWords[0] !== undefined) out.push(12_000);
      out.push(11_500);
      if (data.monthlyTop && data.monthlyTop.length > 0) out.push(12_500);
      if (data.tilt) out.push(11_000);
      if (data.mood) out.push(11_000);
      if (mode !== "dm" && (data.born.length > 0 || data.died.length > 0)) {
        out.push(11_000);
      }
      if (data.thenNow) out.push(12_500);
      if (data.pairWords || data.yoy) out.push(10_500);
      return out.length > 0 ? out : [10_000];
    }
    case "mirror": {
      const data = slide.data;
      if (slide.id === "s17") {
        return Array.from(
          { length: Math.max(1, data.cards.slice(0, 2).length) },
          () => 7_500,
        );
      }
      const activeCard = data.cards[0];
      if (!activeCard) return [9_000];
      const highlights = Math.min(
        MIRROR_HIGHLIGHT_COUNT,
        (activeCard.highlights ?? []).length,
      );
      const restHighlights = Math.max(0, highlights - 4);
      const out = [10_000];
      if (highlights > 0) out.push(13_000);
      if (restHighlights > 0 || (activeCard.favoriteWords?.length ?? 0) > 0) {
        out.push(12_000);
      }
      if ((data.pairRoles?.length ?? 0) > 0 || data.cards.length > 1) {
        out.push(12_000);
      }
      out.push(14_500); // axes
      out.push(14_000); // fingerprint
      if (activeCard.became) out.push(12_500);
      if (activeCard.emotions ?? data.emotions) out.push(12_000);
      return out;
    }
    case "record":
      return [slide.data.records.length >= 3 ? 11_000 : 8_000];
    case "finale":
      return [15_000, 12_500, 14_000];
    default:
      return [9_000];
  }
}

function formatRecordValue(record: RecordFact): string {
  if (typeof record.value === "string") return record.value;
  if (record.code.includes("share") || record.code.endsWith("Share")) {
    return `${Math.round(record.value)}%`;
  }
  return formatNumber(record.value);
}

function RankedWordList({
  words,
  limit = 6,
}: {
  words: readonly WordCount[];
  limit?: number;
}) {
  if (words.length === 0) {
    return <p class="hint">{texts.slides.noWords}</p>;
  }
  return (
    <ol class="editorial-rank-list word-list">
      {words.slice(0, limit).map((item, idx) => (
        <li key={`${item.w}-${idx}`} class="editorial-rank-row">
          <span class="editorial-rank-row__idx tabular-nums">
            {String(idx + 1).padStart(2, "0")}
          </span>
          <span class="editorial-rank-row__word word-text">{item.w}</span>
          <span class="editorial-rank-row__count word-count tabular-nums">
            {formatNumber(item.c)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function InlineWords({
  words,
  limit = 6,
}: {
  words: readonly WordCount[];
  limit?: number;
}) {
  if (words.length === 0) {
    return <p class="hint">{texts.slides.noWords}</p>;
  }
  return (
    <p class="editorial-inline-words word-list">
      {words.slice(0, limit).map((item, idx) => (
        <span key={`${item.w}-${idx}`} class="editorial-inline-word">
          <strong class="word-text">{item.w}</strong>
          <span class="word-count tabular-nums">{formatNumber(item.c)}</span>
          {idx < Math.min(limit, words.length) - 1 ? (
            <span class="editorial-dot" aria-hidden="true">
              ·
            </span>
          ) : null}
        </span>
      ))}
    </p>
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
        .slice(0, 4)
        .map((item) => `${item.e} ${formatNumber(item.c)}`)
        .join("  ")}
    </span>
  );
}

function ThermalBarRow({
  label,
  valueText,
  ratio,
  note,
}: {
  label: string;
  valueText: string;
  ratio: number;
  note?: string;
}) {
  const pct = Math.max(4, Math.min(100, Math.round(ratio * 100)));
  return (
    <li class="thermal-bar-row">
      <div class="thermal-bar-row__head">
        <span class="thermal-bar-row__label">{label}</span>
        <strong class="thermal-bar-row__val tabular-nums">{valueText}</strong>
      </div>
      <div class="thermal-bar-row__track" aria-hidden="true">
        <span class="thermal-bar-row__fill" style={{ width: `${pct}%` }} />
      </div>
      {note ? <p class="thermal-bar-row__note">{note}</p> : null}
    </li>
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
  const maxVal = Math.max(
    0.01,
    ...emotions.labels.map((e) =>
      e.value >= 0 && e.value <= 1 ? e.value : 0.5,
    ),
  );
  return (
    <section class="editorial-section emotions-block">
      <h4 class="editorial-kicker">{heading}</h4>
      <p class="hint">
        {texts.slides.emotionsPrefix} {formatNumber(emotions.sampleSize)}
        {emotions.note ? `. ${emotions.note}` : ""}
      </p>
      <ul class="thermal-bars-list">
        {emotions.labels.map((entry, index) => {
          const isProb = entry.value >= 0 && entry.value <= 1;
          return (
            <ThermalBarRow
              key={`${entry.label}-${index}`}
              label={entry.label}
              valueText={
                isProb ? formatPercent(entry.value) : formatScalar(entry.value)
              }
              ratio={isProb ? entry.value / maxVal : 0.65}
            />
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
    <div class="editorial-col snapshot-block">
      <h4 class="editorial-kicker">{title}</h4>
      <dl class="editorial-kv">
        <div>
          <dt>{texts.slides.peakHour}</dt>
          <dd class="tabular-nums">{formatHour(snap.peakHour)}</dd>
        </div>
        <div>
          <dt>{texts.slides.medianLength}</dt>
          <dd class="tabular-nums">
            {snap.medianLength === null
              ? texts.slides.emptyValue
              : `${formatNumber(snap.medianLength)} ${texts.slides.charsShort}`}
          </dd>
        </div>
        {activePeople !== null ? (
          <div>
            <dt>{texts.slides.activePeople}</dt>
            <dd class="tabular-nums">{formatNumber(activePeople)}</dd>
          </div>
        ) : null}
        {newWord !== null ? (
          <div>
            <dt>{texts.slides.newWord}</dt>
            <dd>{newWord}</dd>
          </div>
        ) : null}
        {"topEmoji" in snap ? (
          <div>
            <dt>{texts.slides.topEmoji}</dt>
            <dd>
              <EmojiList emojis={snap.topEmoji} />
            </dd>
          </div>
        ) : null}
      </dl>
      {snapWords.length > 0 ? (
        <InlineWords words={snapWords} limit={4} />
      ) : null}
    </div>
  );
}

function FingerprintBlock({ fp }: { fp: Fingerprint }) {
  const items: ReadonlyArray<[string, ComponentChildren]> = [
    [texts.slides.fpEmojiPer100, formatScalar(fp.emojiPer100)],
    [
      texts.slides.medianLength,
      `${formatNumber(fp.medianLength)} ${texts.slides.charsShort}`,
    ],
    [texts.slides.fpParentheses, formatPercent(fp.parenthesesShare)],
    [texts.slides.fpCaps, formatPercent(fp.capsShare)],
    [texts.slides.fpQuestions, formatPercent(fp.questionShare)],
    [texts.slides.fpVoice, formatPercent(fp.voiceShare)],
    [texts.slides.fpStickers, formatPercent(fp.stickerShare)],
    [texts.slides.fpNight, formatPercent(fp.nightShare)],
    [texts.slides.fpMedianReply, formatDurationSec(fp.medianReplySec)],
    [texts.slides.fpInitiated, formatPercent(fp.initiatedShare)],
    [texts.slides.topEmoji, <EmojiList key="em" emojis={fp.topEmoji} />],
  ];
  return (
    <section class="editorial-section fingerprint-block">
      <h4 class="editorial-kicker">{texts.slides.fingerprint}</h4>
      <dl class="editorial-kv editorial-kv--grid">
        {items.map(([dt, dd]) => (
          <div key={dt}>
            <dt>{dt}</dt>
            <dd class="tabular-nums">{dd}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function MirrorPersonaCard({ card, deck }: { card: MirrorCard; deck: Deck }) {
  const superFact = superpowerFact(card);
  const name = participantLabel(deck, card.participantId);
  return (
    <FoilCard
      variant="dark"
      spine="2026 WRAPPED"
      serial={texts.slides.mirrorKicker.toUpperCase()}
      class="mirror-holo"
    >
      <div class="mirror-holo__head">
        <span class="mirror-holo__badge">
          <IconSparkle size={14} />
          <ShinyText>
            <DecryptedText text={card.type.label} delayMs={240} />
          </ShinyText>
        </span>
        <h3 class="mirror-holo__name">{name}</h3>
      </div>

      <div class="mirror-holo__rule" />

      <div class="mirror-holo__super">
        <span class="mirror-holo__label">{texts.slides.superpower}</span>
        {card.superpower ? (
          <div class="mirror-holo__super-val">
            <strong>{card.superpower.label}</strong>
            {superFact.value ? (
              <span class="mirror-holo__metric tabular-nums">
                {superFact.value}
              </span>
            ) : null}
            <span class="hint">{superFact.label}</span>
          </div>
        ) : (
          <p class="hint">{texts.slides.noSuperpower}</p>
        )}
      </div>

      {card.fastestReplyToId || card.twinId ? (
        <div class="mirror-holo__links">
          {card.fastestReplyToId ? (
            <div>
              <span class="mirror-holo__label">
                {texts.slides.fastestReply}
              </span>
              <strong>{participantLabel(deck, card.fastestReplyToId)}</strong>
            </div>
          ) : null}
          {card.twinId ? (
            <div>
              <span class="mirror-holo__label">{texts.slides.twin}</span>
              <strong>{participantLabel(deck, card.twinId)}</strong>
            </div>
          ) : null}
        </div>
      ) : null}
    </FoilCard>
  );
}

/** Award ceremony scene (s17): one person, one superpower, one number. */
function AwardBody({
  slide,
  deck,
  props,
}: {
  slide: DeckSlide & { kind: "mirror" };
  deck: Deck;
  props: SlideDomProps;
}) {
  const data: MirrorData = slide.data;
  const acts: StoryActItem[] = data.cards.slice(0, 2).map((card) => {
    const fact = superpowerFact(card);
    return {
      id: `award-${card.participantId}`,
      label: participantLabel(deck, card.participantId),
      content: (
        <div class="award-stage">
          <p class="award-kicker">
            {card.superpower?.label ?? card.type.label}
          </p>
          <p class="award-name">{participantLabel(deck, card.participantId)}</p>
          {fact.value ? (
            <p class="award-metric tabular-nums">
              <NeonText>{fact.value}</NeonText>
            </p>
          ) : null}
          <p class="award-note">{fact.label}</p>
        </div>
      ),
    };
  });

  if (acts.length === 0) {
    return (
      <div class="mirror-body">
        <p class="hint">{texts.slides.noData}</p>
      </div>
    );
  }

  return (
    <div class="mirror-body award-body">{actContent(acts, props.actIndex)}</div>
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
  // The award scene (s17) is its own ceremony, not a persona card copy.
  if (slide.id === "s17") {
    return <AwardBody slide={slide} deck={deck} props={props} />;
  }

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

  const acts: StoryActItem[] = [];

  // Act 0: Pure standalone Collectible HoloCard (Ref #5/#15 — zero outer boxes!)
  if (activeCard) {
    acts.push({
      id: "mirror-card",
      label: texts.slides.acts.mirrorCard,
      content: (
        <div
          class="mirror-act-card"
          data-participant-id={activeCard.participantId}
        >
          <MirrorPersonaCard card={activeCard} deck={deck} />
        </div>
      ),
    });

    // Act 1: top highlights, one screen, four lines max — a wall of seven
    // read like a table, four read like a story.
    const highlights = (activeCard.highlights ?? []).slice(
      0,
      MIRROR_HIGHLIGHT_COUNT,
    );
    if (highlights.length > 0) {
      acts.push({
        id: "mirror-highlights",
        label: texts.slides.acts.mirrorFacets,
        content: (
          <section class="editorial-section mirror-highlights">
            <h4 class="editorial-kicker">{texts.slides.highlightsTitle}</h4>
            <ul class="editorial-list">
              {highlights.slice(0, 4).map((h) => (
                <li
                  key={h.code}
                  class="editorial-list__row"
                  data-highlight-code={h.code}
                >
                  <span class="editorial-list__k">{h.label}</span>
                  <strong class="editorial-list__v">{h.value}</strong>
                  {h.detail ? (
                    <span class="editorial-list__sub">{h.detail}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ),
      });

      // Split remaining highlights + favorite words from roles/others so every
      // beat fits comfortably inside one viewport without vertical scroll.
      const hasFavWords = (activeCard.favoriteWords?.length ?? 0) > 0;
      const restHighlights = highlights.slice(4);
      if (restHighlights.length > 0 || hasFavWords) {
        acts.push({
          id: "mirror-highlights-rest",
          label: texts.slides.acts.mirrorFacets,
          content: (
            <div class="editorial-stack">
              {restHighlights.length > 0 ? (
                <section class="editorial-section mirror-highlights">
                  <h4 class="editorial-kicker">
                    {texts.slides.highlightsTitle}
                  </h4>
                  <ul class="editorial-list">
                    {restHighlights.map((h) => (
                      <li
                        key={h.code}
                        class="editorial-list__row"
                        data-highlight-code={h.code}
                      >
                        <span class="editorial-list__k">{h.label}</span>
                        <strong class="editorial-list__v">{h.value}</strong>
                        {h.detail ? (
                          <span class="editorial-list__sub">{h.detail}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {hasFavWords ? (
                <section class="editorial-section">
                  <h4 class="editorial-kicker">{texts.slides.favoriteWords}</h4>
                  <InlineWords
                    words={activeCard.favoriteWords ?? []}
                    limit={5}
                  />
                </section>
              ) : null}
            </div>
          ),
        });
      }
    }

    const hasPairRoles = (data.pairRoles?.length ?? 0) > 0;
    if (hasPairRoles || otherCards.length > 0) {
      acts.push({
        id: "mirror-roles",
        label: texts.slides.acts.mirrorRoles,
        content: (
          <div class="editorial-stack">
            {hasPairRoles ? (
              <section class="editorial-section mirror-pair-roles">
                <h4 class="editorial-kicker">{texts.slides.pairRoles}</h4>
                <ul class="editorial-list">
                  {(data.pairRoles ?? []).map((role) => (
                    <li key={role.participantId} class="editorial-list__row">
                      <span class="editorial-list__k">
                        {participantLabel(deck, role.participantId)}
                      </span>
                      <strong class="editorial-list__v">{role.role}</strong>
                      <span class="editorial-list__sub">{role.evidence}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {otherCards.length > 0 ? (
              <section class="editorial-section mirror-others">
                <h4 class="editorial-kicker">{texts.deck.mirrorMore}</h4>
                <ul class="editorial-list">
                  {otherCards.slice(0, 4).map((card) => {
                    const fact = superpowerFact(card);
                    return (
                      <li key={card.participantId} class="editorial-list__row">
                        <span class="editorial-list__k">
                          {participantLabel(deck, card.participantId)}
                        </span>
                        <strong class="editorial-list__v">
                          {card.type.label}
                        </strong>
                        {card.superpower ? (
                          <span class="editorial-list__sub">
                            {card.superpower.label}
                            {fact.value ? ` · ${fact.value}` : ""}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </div>
        ),
      });
    }

    // Glowing thermal axes: 2-column grid on desktop, tight single column on mobile.
    acts.push({
      id: "mirror-axes",
      label: texts.slides.acts.mirrorAxes,
      content: (
        <section class="editorial-section mirror-axes">
          <h4 class="editorial-kicker">{texts.slides.axes}</h4>
          <ul class="thermal-bars-list thermal-bars-list--axes">
            {activeCard.axes.map((axis) => (
              <ThermalBarRow
                key={axis.code}
                label={axisLabel(axis.code)}
                valueText={formatPercent(axis.value)}
                ratio={axis.value}
                {...(axisNote(axis.code) ? { note: axisNote(axis.code) } : {})}
              />
            ))}
          </ul>
        </section>
      ),
    });

    // Style fingerprint receipt on its own screen.
    acts.push({
      id: "mirror-fingerprint",
      label: texts.slides.acts.mirrorAxes,
      content: (
        <div class="editorial-stack">
          <FingerprintBlock fp={activeCard.fingerprint} />
        </div>
      ),
    });

    if (activeCard.became) {
      acts.push({
        id: "mirror-became",
        label: texts.slides.acts.mirrorFacets,
        content: (
          <section class="editorial-section mirror-became">
            <h4 class="editorial-kicker">{texts.slides.became}</h4>
            <div class="editorial-two-col">
              <WindowSnapshotBlock
                title={texts.slides.thenLabel}
                snap={activeCard.became.before}
              />
              <WindowSnapshotBlock
                title={texts.slides.now}
                snap={activeCard.became.after}
              />
            </div>
          </section>
        ),
      });
    }

    const mirrorEmotions = activeCard.emotions ?? data.emotions;
    if (mirrorEmotions) {
      acts.push({
        id: "mirror-emotions",
        label: texts.slides.acts.mirrorFacets,
        content: (
          <EmotionsBlock
            emotions={mirrorEmotions}
            heading={texts.slides.moodTitle}
          />
        ),
      });
    }
  }

  return (
    <div class="mirror-body">
      {selectableList.length > 1 ? (
        <fieldset class="mirror-select">
          <legend class="sr-only">{texts.slides.chooseYourself}</legend>
          {selectableList.map((p) => (
            <button
              key={p.id}
              type="button"
              class={`mirror-pill${p.id === activeId ? " is-active" : ""}`}
              data-nav-ignore="true"
              aria-pressed={p.id === activeId}
              onClick={() => props.onSelectMirror?.(p.id)}
            >
              {participantLabel(deck, p.id)}
            </button>
          ))}
        </fieldset>
      ) : null}

      {actContent(acts, props.actIndex)}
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
      : null;
  // DM balance records already carry the name in their label; repeating it
  // below the number reads as a bug ("Человек 1 / 65% / Человек 1").
  const personSuffix =
    personName !== null && personName !== record.label ? personName : null;

  if (record.code === "topAuthor" && !deck.privacy.hideNames) {
    return (
      <li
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
          <span class="scratch-hero-answer">
            <strong>{label}</strong> <span class="tabular-nums">({value})</span>
          </span>
        </ScratchReveal>
      </li>
    );
  }

  return (
    <li
      class="record-fact record-fact--editorial"
      data-record-code={record.code}
    >
      <span class="record-fact__label">{record.label}</span>
      <span class="record-fact__line">
        <strong class="record-fact__value tabular-nums">
          <NeonText>{value}</NeonText>
        </strong>
        {personSuffix ? (
          <span class="record-fact__who">{personSuffix}</span>
        ) : null}
      </span>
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
    ? data.topWords.slice(1, 10)
    : data.topWords.slice(0, 10);
  const tiltLabels = TiltLabels();
  const seedGlyphs = data.topWords
    .slice(0, 8)
    .map((w) => w.w)
    .join("·");

  const acts: StoryActItem[] = [];

  // s16 ("Слова приходили и уходили") mirrors the words slide's data, so it
  // gets exactly one beat — the born/died lists. A hero foil pack here would
  // duplicate the top-word scratch reveal, a tone/flow beat would duplicate
  // s08.
  const isBornDiedSlide = slide.id === "s16";

  // Act 0: Pure standalone Holographic Trading-Card Foil Pack (Ref #5 — zero outer boxes!)
  if (!isBornDiedSlide && topWord) {
    acts.push({
      id: "words-pack",
      label: texts.slides.acts.wordsMain,
      content: (
        <section class="words-hero">
          <p class="editorial-kicker">{texts.scenes.wordsHeroLabel}</p>
          <div class="hero-word">
            <ScratchReveal
              revealKey={`${slide.id}:topWord`}
              revealed={
                props.revealedScratches?.has(`${slide.id}:topWord`) ?? false
              }
              onReveal={(key) => props.onRevealScratch?.(key)}
              autoReveal={props.scratchAutoReveal ?? false}
            >
              <span class="scratch-hero-answer">
                <strong>{topWord.w}</strong>{" "}
                <span class="tabular-nums">({formatNumber(topWord.c)})</span>
              </span>
            </ScratchReveal>
          </div>
        </section>
      ),
    });
  }

  // Ranked top words alone on their own screen so nothing overflows vertically.
  if (!isBornDiedSlide) {
    acts.push({
      id: "words-top",
      label: texts.slides.acts.wordsTop,
      content: (
        <section class="editorial-section">
          <h3 class="editorial-kicker">{texts.slides.topWords}</h3>
          <RankedWordList
            words={restWords.length > 0 ? restWords : data.topWords}
            limit={6}
          />
        </section>
      ),
    });

    if (data.monthlyTop && data.monthlyTop.length > 0) {
      const quarters = groupMonthlyTopByQuarter(data.monthlyTop, 10).filter(
        (entry) => entry.words.length > 0,
      );
      acts.push({
        id: "words-monthly",
        label: texts.slides.monthlyTopTitle,
        content: (
          <section class="editorial-section monthly-top">
            <h3 class="editorial-kicker">{texts.slides.monthlyTopTitle}</h3>
            <ul class="editorial-list">
              {quarters.map((entry) => (
                <li key={entry.quarter} class="editorial-list__row">
                  <span class="editorial-list__k">
                    {texts.slides.monthlyQuarters[entry.quarter]}
                  </span>
                  <strong class="editorial-list__v">
                    {entry.words.map((w) => w.w).join(", ")}
                  </strong>
                </li>
              ))}
            </ul>
          </section>
        ),
      });
    }
  }

  // DM decks show born/died on their dedicated "Слова приходили и уходили"
  // slide (s16); repeating the same lists here read as a duplicate slide.
  const showBornDied = props.deck.mode !== "dm";

  // Separate tilt and mood beats so tall bar stacks stay inside one screen.
  if (!isBornDiedSlide && data.tilt) {
    acts.push({
      id: "words-tilt",
      label: texts.slides.acts.wordsTone,
      content: (
        <section class="editorial-section tilt-block">
          <h3 class="editorial-kicker">{texts.slides.tilt}</h3>
          {data.tilt.shares ? (
            <>
              <p class="hint">
                {data.tilt.label} ({formatPercent(data.tilt.share)})
              </p>
              <ul class="thermal-bars-list">
                {(Object.keys(tiltLabels) as TiltCode[])
                  .filter((code) => data.tilt?.shares?.[code] !== undefined)
                  .map((code) => (
                    <ThermalBarRow
                      key={code}
                      label={tiltLabels[code]}
                      valueText={formatPercent(data.tilt?.shares?.[code] ?? 0)}
                      ratio={data.tilt?.shares?.[code] ?? 0}
                    />
                  ))}
              </ul>
            </>
          ) : (
            <div class="wrapped-hero-stack">
              <p class="wrapped-hero-number">
                <NeonText>{formatPercent(data.tilt.share)}</NeonText>
              </p>
              <p class="wrapped-hero-unit">{data.tilt.label}</p>
            </div>
          )}
        </section>
      ),
    });
  }

  if (!isBornDiedSlide && data.mood) {
    acts.push({
      id: "words-mood",
      label: texts.slides.moodTitle,
      content: (
        <EmotionsBlock emotions={data.mood} heading={texts.slides.moodTitle} />
      ),
    });
  }

  if (
    !isBornDiedSlide &&
    showBornDied &&
    (data.born.length > 0 || data.died.length > 0)
  ) {
    acts.push({
      id: "words-lifecycle",
      label: texts.slides.acts.wordsFlow,
      content: (
        <div class="editorial-two-col words-lifecycle">
          <section class="editorial-col">
            <h3 class="editorial-kicker">{texts.slides.born}</h3>
            <InlineWords words={data.born} limit={6} />
          </section>
          <section class="editorial-col">
            <h3 class="editorial-kicker">{texts.slides.died}</h3>
            <InlineWords words={data.died} limit={6} />
          </section>
        </div>
      ),
    });
  }

  if (!isBornDiedSlide && data.thenNow) {
    acts.push({
      id: "words-then-now",
      label: texts.slides.thenNow,
      content: (
        <section class="editorial-section then-now">
          <h3 class="editorial-kicker">{texts.slides.thenNow}</h3>
          <div class="editorial-two-col">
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
      ),
    });
  }

  if (!isBornDiedSlide && (data.pairWords || data.yoy)) {
    acts.push({
      id: "words-pair-yoy",
      label: texts.slides.pairWords,
      content: (
        <div class="editorial-stack">
          {data.pairWords ? (
            <section class="editorial-section pair-words">
              <h3 class="editorial-kicker">{texts.slides.pairWords}</h3>
              <InlineWords words={data.pairWords.shared} limit={6} />
            </section>
          ) : null}

          {data.yoy ? (
            <section class="editorial-section yoy-block">
              <h3 class="editorial-kicker">{texts.slides.yoy}</h3>
              <p class="hint">{data.yoy.windowLabel}</p>
            </section>
          ) : null}
        </div>
      ),
    });
  }

  // s16's whole point: born/died lists on their own beat.
  if (isBornDiedSlide && (data.born.length > 0 || data.died.length > 0)) {
    acts.push({
      id: "words-lifecycle",
      label: texts.slides.acts.wordsFlow,
      content: (
        <div class="editorial-two-col words-lifecycle">
          <section class="editorial-col">
            <h3 class="editorial-kicker">{texts.slides.born}</h3>
            <InlineWords words={data.born} limit={6} />
          </section>
          <section class="editorial-col">
            <h3 class="editorial-kicker">{texts.slides.died}</h3>
            <InlineWords words={data.died} limit={6} />
          </section>
        </div>
      ),
    });
  }

  return (
    <div class="words-body">
      <GlyphField seedText={seedGlyphs || "2026·СЛОВА"} />
      {actContent(acts, props.actIndex)}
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
  const chapterProgress = Math.min(
    1,
    Math.max(
      0.2,
      (data.chapterIndex + 1) / Math.max(1, props.deck.chapters.length || 3),
    ),
  );

  if (isCalendar || isHours) {
    // topWords omits zero-count hours/months (schema c >= 1): rebuild the full
    // 24-hour / 12-month axis so bars stand at their true time positions
    // instead of collapsing into a shifted row.
    const slots: Array<{ w: string; c: number }> = isHours
      ? Array.from({ length: 24 }, (_, hour) => {
          const label = String(hour).padStart(2, "0");
          return {
            w: label,
            c: data.topWords.find((w) => w.w === label)?.c ?? 0,
          };
        })
      : (() => {
          const labels = texts.scenes.monthsShort;
          return labels.map((label) => ({
            w: label,
            c: data.topWords.find((w) => w.w === label)?.c ?? 0,
          }));
        })();
    const bars = slots.some((slot) => slot.c > 0)
      ? slots
      : data.topWords.map((w) => ({ ...w }));
    const maxSlot = Math.max(1, ...bars.map((w) => w.c));
    return (
      <div class="chapter-body">
        <Beat order={1}>
          <ul
            class={`thermal-vbars month-or-hour-list${bars.length > 14 ? " thermal-vbars--dense" : ""}`}
          >
            {bars.map((item, idx) => {
              const pct =
                item.c > 0
                  ? Math.max(8, Math.round((item.c / maxSlot) * 100))
                  : 0;
              const isPeak = item.c > 0 && item.c === maxSlot;
              return (
                <li
                  key={item.w}
                  class={`thermal-vbar${isPeak ? " is-peak" : ""}`}
                >
                  <span class="thermal-vbar__val tabular-nums">
                    {formatCompactNumber(item.c)}
                  </span>
                  <div class="thermal-vbar__col">
                    <span
                      class="thermal-vbar__fill"
                      style={{
                        height: `${pct}%`,
                        animationDelay: `${240 + idx * 42}ms`,
                      }}
                    />
                  </div>
                  <span class="thermal-vbar__lbl">{item.w}</span>
                </li>
              );
            })}
          </ul>
        </Beat>
      </div>
    );
  }

  const acts: StoryActItem[] = [
    // Act 0: Pure Spotify Wrapped 2026 big tally (Ref #4 — ZERO boxes!)
    {
      id: "chapter-hero",
      label: texts.slides.acts.chapterMain,
      content: (
        <div class="chapter-hero">
          <SplitFlapBadge
            text={`${formatDay(data.period.from)} - ${formatDay(data.period.to)}`}
            fontSize={13}
          />
          <div class="chapter-thought-wrap">
            <ThoughtLine
              progress={chapterProgress}
              steps={Math.max(3, props.deck.chapters.length)}
            />
          </div>
          <div class="wrapped-hero-stack">
            <p class="wrapped-hero-number">
              <NeonText>
                <CountUp value={data.msgCount} format={formatNumber} />
              </NeonText>
            </p>
            <p class="wrapped-hero-unit">
              <GradientDisplay>{texts.deck.chapterMessages}</GradientDisplay>
            </p>
          </div>
          {data.topParticipantId ? (
            <p class="chapter-voice-line">
              <span>{texts.slides.topParticipant}</span>
              <strong>
                {participantLabel(props.deck, data.topParticipantId)}
              </strong>
            </p>
          ) : null}
        </div>
      ),
    },
  ];

  // Act 1: Pure borderless ranked words of the chapter (Ref #6)
  if (data.topWords.length > 0) {
    acts.push({
      id: "chapter-words",
      label: texts.slides.acts.chapterWords,
      content: (
        <section class="editorial-section">
          <h3 class="editorial-kicker">{texts.slides.chapterWords}</h3>
          <RankedWordList words={data.topWords} limit={6} />
        </section>
      ),
    });
  }

  // Act 2: Pure borderless Record + Spike Memory
  if (data.record || data.spikeMemory) {
    acts.push({
      id: "chapter-record",
      label: texts.slides.acts.chapterRecord,
      content: (
        <div class="editorial-stack">
          {data.record ? (
            <section class="editorial-section chapter-record">
              <h3 class="editorial-kicker">{texts.slides.recordKicker}</h3>
              <ul class="records-list">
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
            <section class="editorial-section chapter-memory">
              <h3 class="editorial-kicker">{texts.slides.spikeMemory}</h3>
              <p class="editorial-memory-line tabular-nums">
                <strong>{formatDay(data.spikeMemory.day)}</strong>
                <span class="editorial-dot" aria-hidden="true">
                  ·
                </span>
                <span>
                  {formatNumber(data.spikeMemory.msgCount)}{" "}
                  {texts.slides.messages}
                </span>
              </p>
            </section>
          ) : null}
        </div>
      ),
    });
  }

  return <div class="chapter-body">{actContent(acts, props.actIndex)}</div>;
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
      <LineSpiral active={!revealed} />
      <div class="riddle-stage">
        <Beat order={1}>
          <p class="riddle-question">
            <DecryptedText text={data.question} delayMs={200} />
          </p>
        </Beat>
        <Beat order={2}>
          <ul class="riddle-options">
            {data.options.map((option) => {
              const isCorrect = option.id === data.correctOptionId;
              const isChosen = chosenId === option.id;
              const btn = (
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
                  <span class="riddle-option__text">{option.label}</span>
                </button>
              );
              return (
                <li key={option.id}>
                  {revealed && isCorrect ? (
                    <StarBorder active pill>
                      {btn}
                    </StarBorder>
                  ) : (
                    btn
                  )}
                </li>
              );
            })}
          </ul>
        </Beat>

        <Beat order={3}>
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
              <p class="hint tabular-nums">
                {texts.slides.riddleChoose}
                {remainingSec !== null
                  ? ` · ${texts.scenes.riddleTimerLabel(remainingSec)}`
                  : ""}
              </p>
              <SpecularButton
                variant="primary"
                class="riddle-reveal-btn"
                data-nav-ignore="true"
                onClick={() => props.onRevealRiddle?.()}
              >
                {texts.deck.riddleReveal}
              </SpecularButton>
            </div>
          )}
        </Beat>
      </div>
    </div>
  );
}

/** The beat rendered for this slide instance (acts are flattened upstream). */
function actContent(
  acts: StoryActItem[],
  actIndex: number | undefined,
): ComponentChildren {
  const index = Math.max(0, Math.min(acts.length - 1, actIndex ?? 0));
  const act = acts[index];
  return act ? act.content : null;
}

function renderBody(props: SlideDomProps): ComponentChildren {
  const { slide, deck } = props;
  switch (slide.kind) {
    case "prologue": {
      const data = slide.data;
      const acts: StoryActItem[] = [
        // Act 0: Pure Ref #4 big glowing tally!
        {
          id: "prologue-tally",
          label: "2026",
          content: (
            <div class="wrapped-hero-stack">
              <SplitFlapBadge text="2026 WRAPPED" fontSize={14} />
              <p class="lead-stat wrapped-hero-number">
                <NeonText>
                  <CountUp value={data.msgCount} format={formatCompactNumber} />
                </NeonText>
              </p>
              <p class="wrapped-hero-unit">
                <GradientDisplay>{texts.slides.messages}</GradientDisplay>
              </p>
            </div>
          ),
        },
        // Act 1: raw borderless numbers. Pair balance lives on its own
        // "Кто сколько написал" slide — repeating it here read as a duplicate.
        {
          id: "prologue-details",
          label: texts.slides.acts.details,
          content: (
            <div class="editorial-stack">
              <dl class="editorial-stats-grid prologue-facts">
                <div class="editorial-stat">
                  <dd class="tabular-nums">{formatNumber(data.activeDays)}</dd>
                  <dt>{texts.slides.activeDays}</dt>
                </div>
                <div class="editorial-stat">
                  <dd class="tabular-nums">
                    {formatNumber(data.participantCount)}
                  </dd>
                  <dt>{texts.slides.participants}</dt>
                </div>
                {data.firstMessage ? (
                  <div class="editorial-stat editorial-stat--wide">
                    <dd>{formatDay(data.firstMessage.day)}</dd>
                    <dt>
                      {texts.slides.firstMessage}
                      {data.firstMessage.authorId
                        ? ` · ${participantLabel(deck, data.firstMessage.authorId)}`
                        : ""}
                    </dt>
                  </div>
                ) : null}
              </dl>
            </div>
          ),
        },
      ];

      const prologueAct = actContent(acts, props.actIndex);
      return (
        <div class="prologue-body wrapped-center-stage">{prologueAct}</div>
      );
    }
    case "chapter":
      return <ChapterBody slide={slide} data={slide.data} props={props} />;
    case "riddle":
      return <RiddleBody slide={slide} props={props} />;
    case "spikeDay": {
      const data = slide.data;
      const acts: StoryActItem[] = [
        {
          id: "spike-hero",
          label: formatDay(data.day),
          content: (
            <div class="wrapped-hero-stack">
              <SplitFlapBadge text={formatDay(data.day)} fontSize={14} />
              <p class="lead-stat wrapped-hero-number">
                <NeonText>
                  <CountUp value={data.msgCount} format={formatNumber} />
                </NeonText>
              </p>
              <p class="wrapped-hero-unit">
                <GradientDisplay>{texts.slides.messages}</GradientDisplay>
              </p>
              {data.isFallback ? (
                <p class="hint">{texts.slides.spikeFallbackNote}</p>
              ) : null}
            </div>
          ),
        },
      ];

      if (data.participantIds.length > 0 || data.unusualWords.length > 0) {
        acts.push({
          id: "spike-details",
          label: texts.slides.unusualWords,
          content: (
            <div class="editorial-stack">
              {data.participantIds.length > 0 ? (
                <section class="editorial-section">
                  <h3 class="editorial-kicker">
                    {texts.slides.spikeParticipants}
                  </h3>
                  <p class="editorial-inline-names">
                    {data.participantIds
                      .map((id) => participantLabel(deck, id))
                      .join(" · ")}
                  </p>
                </section>
              ) : null}
              {data.unusualWords.length > 0 ? (
                <section class="editorial-section">
                  <h3 class="editorial-kicker">{texts.slides.unusualWords}</h3>
                  <RankedWordList words={data.unusualWords} limit={5} />
                </section>
              ) : null}
            </div>
          ),
        });
      }

      return (
        <div class="spike-body wrapped-center-stage">
          <Heatwave />
          {actContent(acts, props.actIndex)}
        </div>
      );
    }
    case "words":
      return <WordsBody slide={slide} data={slide.data} props={props} />;
    case "mirror":
      return <MirrorBody slide={slide} deck={deck} props={props} />;
    case "finale": {
      const data = slide.data;
      const allDeckSlides = deck.segments.flatMap((seg) => seg.slides);
      const ownerParticipant = deck.participants[0] ?? null;
      const nickname =
        ownerParticipant?.name?.trim() ||
        deck.chatTitle?.trim() ||
        texts.slides.finaleCard.fallbackRole;
      const mirrorSlide = allDeckSlides.find(
        (item): item is DeckSlide & { kind: "mirror" } =>
          item.kind === "mirror" && item.id !== "s17",
      );
      const ownerMirror =
        mirrorSlide?.data.cards.find(
          (card) => card.participantId === ownerParticipant?.id,
        ) ?? mirrorSlide?.data.cards[0];
      const wordsSlide = allDeckSlides.find(
        (item): item is DeckSlide & { kind: "words" } =>
          item.kind === "words" && item.id !== "s16",
      );
      const prologueSlide = allDeckSlides.find(
        (item): item is DeckSlide & { kind: "prologue" } =>
          item.kind === "prologue",
      );

      // Build 3 concise achievements from mirror superpower + featured library records.
      const achievements: Array<{ label: string; value: string }> = [];
      if (ownerMirror?.superpower) {
        const fact = superpowerFact(ownerMirror);
        achievements.push({
          label: ownerMirror.superpower.label,
          value: fact.value || ownerMirror.type.label,
        });
      }
      if (deck.recordsLibrary) {
        for (const num of deck.recordsLibrary.featuredNums) {
          if (achievements.length >= 3) break;
          const item = deck.recordsLibrary.items.find((r) => r.num === num);
          if (!item?.available) continue;
          const val = String(item.value).trim();
          if (!val || val.length > 26) continue;
          achievements.push({ label: item.title, value: val });
        }
      }
      if (ownerMirror && achievements.length < 3) {
        const fp = ownerMirror.fingerprint;
        if (fp.medianReplySec !== null && achievements.length < 3) {
          achievements.push({
            label: texts.slides.fpMedianReply,
            value: formatDurationSec(fp.medianReplySec),
          });
        }
        if (fp.nightShare > 0 && achievements.length < 3) {
          achievements.push({
            label: texts.slides.fpNight,
            value: formatPercent(fp.nightShare),
          });
        }
        if (fp.emojiPer100 > 0 && achievements.length < 3) {
          achievements.push({
            label: texts.slides.fpEmojiPer100,
            value: formatScalar(fp.emojiPer100),
          });
        }
      }
      if (achievements.length === 0 && ownerMirror) {
        achievements.push({
          label: texts.slides.conditionalType,
          value: ownerMirror.type.label,
        });
      }

      // Build up to 3 compact fun stats for the collectible card.
      const cardStats: Array<{ value: string; label: string }> = [];
      for (const item of data.summary) {
        if (cardStats.length >= 2) break;
        cardStats.push({
          value:
            typeof item.value === "number"
              ? formatNumber(item.value)
              : String(item.value),
          label: item.label,
        });
      }
      if (
        cardStats.length < 3 &&
        prologueSlide &&
        prologueSlide.data.activeDays > 0
      ) {
        const alreadyDays = cardStats.some((s) =>
          s.label.toLowerCase().includes("дн"),
        );
        if (!alreadyDays) {
          cardStats.push({
            value: formatNumber(prologueSlide.data.activeDays),
            label: texts.slides.activeDays,
          });
        }
      }
      const topWord = wordsSlide?.data.topWords[0];
      if (cardStats.length < 3 && topWord) {
        cardStats.push({ value: topWord.w, label: texts.slides.topWord });
      } else if (cardStats.length < 3 && ownerMirror) {
        cardStats.push({
          value: formatPercent(ownerMirror.fingerprint.nightShare),
          label: texts.slides.fpNight,
        });
      }

      const acts: StoryActItem[] = [
        // Act 0: Large clean DOM collectible card (exports identically to PNG, zero mosaic/3D shadow seam).
        {
          id: "finale-trophy",
          label: "2026",
          content: (
            <div class="finale-showcase">
              <div class="finale-card">
                <div class="finale-card__top">
                  <span class="finale-card__kicker">
                    {texts.slides.finaleCard.kicker}
                  </span>
                  <span class="finale-card__year">2026</span>
                </div>

                <div class="finale-card__identity">
                  <h3 class="finale-card__nick">{nickname}</h3>
                  {deck.chatTitle && deck.chatTitle !== nickname ? (
                    <p class="finale-card__sub">{deck.chatTitle}</p>
                  ) : ownerMirror ? (
                    <p class="finale-card__sub">{ownerMirror.type.label}</p>
                  ) : null}
                </div>

                <div class="finale-card__rule" />

                {achievements.length > 0 ? (
                  <div class="finale-card__achievements">
                    <span class="finale-card__label">
                      {texts.slides.finaleCard.achievementsTitle}
                    </span>
                    <ul class="finale-card__ach-list">
                      {achievements.map((ach, idx) => (
                        <li
                          key={`${ach.label}-${idx}`}
                          class="finale-card__ach"
                        >
                          <span class="finale-card__ach-title">
                            {ach.label}
                          </span>
                          <strong class="finale-card__ach-val tabular-nums">
                            {ach.value}
                          </strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {cardStats.length > 0 ? (
                  <dl class="finale-card__stats finale-summary">
                    {cardStats.map((stat, idx) => (
                      <div
                        key={`${stat.label}-${idx}`}
                        class="finale-card__stat finale-summary__row"
                      >
                        <dd>{stat.value}</dd>
                        <dt>{stat.label}</dt>
                      </div>
                    ))}
                  </dl>
                ) : null}

                <div class="finale-card__foot">
                  <span>{texts.slides.footer}</span>
                  <span>{ownerMirror ? ownerMirror.type.label : "2026"}</span>
                </div>
              </div>

              <div class="finale-actions-row" data-export-hide="true">
                {props.canShare && props.onShare ? (
                  <div class="finale-share">
                    <StarBorder active pill>
                      <SpecularButton
                        variant="primary"
                        data-nav-ignore="true"
                        disabled={props.shareBusy === true}
                        onClick={props.onShare}
                      >
                        <IconShare size={16} />
                        <span>
                          {props.shareBusy
                            ? texts.share.creating
                            : texts.share.button}
                        </span>
                      </SpecularButton>
                    </StarBorder>
                  </div>
                ) : null}
                {props.canOpenRecords && props.onOpenRecords ? (
                  <div class="records-finale-actions" data-nav-ignore="true">
                    <SpecularButton
                      variant="ghost"
                      class="records-finale-showcase-btn"
                      data-testid="records-showcase-button"
                      onClick={() => props.onOpenRecords?.("showcase")}
                    >
                      <IconTrophy size={16} />
                      <span>{texts.recordsLibrary.ui.showcaseButton}</span>
                    </SpecularButton>
                    <SpecularButton
                      variant="ghost"
                      class="records-finale-other-btn"
                      data-testid="records-other-stats-button"
                      onClick={() => props.onOpenRecords?.("other")}
                    >
                      <IconGrid size={16} />
                      <span>{texts.recordsLibrary.ui.otherButton}</span>
                    </SpecularButton>
                  </div>
                ) : null}
              </div>
            </div>
          ),
        },
        // Act 1: Compact soundtrack list.
        {
          id: "finale-tracks",
          label: texts.slides.acts.finaleTracks,
          content: (
            <section class="editorial-section finale-tracks">
              <h3 class="editorial-kicker">
                <IconMusic size={15} />
                <span>{texts.slides.finaleTracks}</span>
              </h3>
              {deck.tracks.length > 0 ? (
                <>
                  <ul class="editorial-list finale-track-list finale-tracks-compact">
                    {deck.tracks.map((track, trackIndex) => (
                      <li key={`${track.id}-${trackIndex}`}>
                        <button
                          type="button"
                          class="track-replay-btn"
                          data-nav-ignore="true"
                          onClick={() => props.onPlayTrack?.(trackIndex)}
                        >
                          <span class="track-replay-btn__num tabular-nums">
                            {String(trackIndex + 1).padStart(2, "0")}
                          </span>
                          <span>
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
          ),
        },
        // Act 2: Quiet closing New Year wishes — deck finishes and stays here.
        {
          id: "finale-wishes",
          label: texts.slides.acts.finaleWishes,
          content: (
            <section class="wishes-stage">
              <p class="editorial-kicker">{texts.slides.wishes.kicker}</p>
              <h3 class="wishes-heading">{texts.slides.wishes.title}</h3>
              <div class="wishes-copy">
                {texts.slides.wishes.lines.map((line, idx) => (
                  <p key={idx}>{line}</p>
                ))}
              </div>
              <p class="wishes-sign">{texts.slides.wishes.sign}</p>
            </section>
          ),
        },
      ];

      return <div class="finale-body">{actContent(acts, props.actIndex)}</div>;
    }
    case "record": {
      // No generative backdrop here: this slide renders up to three big
      // numbers, and a second full-screen WebGL layer under them was what made
      // the pair-balance scene drop frames.
      return (
        <div class="records-slide-wrap wrapped-center-stage">
          <Beat order={1}>
            <ul class="records-list">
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
          </Beat>
        </div>
      );
    }
    default:
      return <p class="hint">{texts.slides.noData}</p>;
  }
}

/**
 * Spotify Wrapped 2026 pure borderless multi-act editorial DOM renderer.
 * Pure function of props (no hooks, no innerHTML).
 */
export function SlideDom(props: SlideDomProps) {
  const { slide } = props;
  const chapterKicker =
    slide.kind === "chapter"
      ? `${texts.slides.chapterKicker} ${texts.slides.roman[slide.data.chapterIndex] ?? slide.data.chapterIndex + 1}`
      : null;
  const kickerText =
    slide.kind === "riddle" && slide.data.riddle
      ? texts.slides.riddleKinds[slide.data.riddle]
      : slide.kind === "chapter"
        ? // Neutral chapter titles ("Глава I") would repeat the kicker
          // verbatim — show the kicker only for real chapter names.
          slide.title === chapterKicker
          ? null
          : chapterKicker
        : null;

  return (
    <article
      class={`deck-slide slide-kind-${slide.kind}${props.leaving ? " deck-slide--leaving" : ""}`}
      data-slide-id={slide.id}
      data-kind={slide.kind}
      data-act-index={props.actIndex ?? 0}
    >
      <Beat order={0}>
        <header class="slide-header">
          {kickerText ? <p class="slide-kicker">{kickerText}</p> : null}
          <BlurText
            text={slide.title}
            as="h2"
            class="slide-title"
            delayMs={40}
            stepMs={55}
          />
          {slide.subtitle && slide.kind !== "prologue" ? (
            <p class="slide-subtitle">{slide.subtitle}</p>
          ) : null}
        </header>
      </Beat>
      <div class="slide-content">{renderBody(props)}</div>
    </article>
  );
}
