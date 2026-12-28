import type {
  DeckSlide,
  EmotionsData,
  MirrorCard,
  MirrorData,
  MirrorWindow,
  RecordFact,
  WindowSnapshot,
  WordsData,
  YoyData,
} from "@tgwrapped/contracts";
import { createNameScrubber, type NameScrubber } from "../share/scrub.ts";
import { MIRROR_HIGHLIGHT_COUNT } from "./mirrorHighlights.ts";

function scrubOptionalWord(
  scrubber: NameScrubber,
  value: string | null,
): string | null {
  if (value === null) return null;
  const cleaned = scrubber.scrub(value, "");
  return cleaned.trim().length === 0 ? null : cleaned;
}

export function scrubRecordFact(
  scrubber: NameScrubber,
  record: RecordFact,
): RecordFact {
  return {
    ...record,
    label: scrubber.scrub(record.label, "Рекорд"),
    value:
      typeof record.value === "string"
        ? scrubber.scrub(record.value, "—")
        : record.value,
  };
}

export function scrubWindow(
  scrubber: NameScrubber,
  window: WindowSnapshot,
): WindowSnapshot {
  return { ...window, topWords: scrubber.filterWords(window.topWords) };
}

function scrubMirrorWindow(
  scrubber: NameScrubber,
  window: MirrorWindow,
): MirrorWindow {
  return {
    ...window,
    newWord: scrubOptionalWord(scrubber, window.newWord),
  };
}

export function scrubMirrorCard(
  scrubber: NameScrubber,
  card: MirrorCard,
): MirrorCard {
  return {
    ...card,
    superpower: card.superpower
      ? {
          ...card.superpower,
          label: scrubber.scrub(card.superpower.label, "Суперсила"),
        }
      : null,
    favoriteWords:
      card.favoriteWords === null
        ? null
        : scrubber.filterWords(card.favoriteWords),
    became: card.became
      ? {
          before: scrubMirrorWindow(scrubber, card.became.before),
          after: scrubMirrorWindow(scrubber, card.became.after),
        }
      : null,
    type: {
      ...card.type,
      label: scrubber.scrub(card.type.label, "Условный тип"),
    },
    ...(card.emotions === undefined
      ? {}
      : { emotions: scrubEmotions(scrubber, card.emotions) }),
    ...(card.highlights === undefined
      ? {}
      : {
          highlights: card.highlights
            .slice(0, MIRROR_HIGHLIGHT_COUNT)
            .map((item) => {
              const detail =
                item.detail !== undefined
                  ? scrubber.scrub(item.detail, "").slice(0, 200)
                  : "";
              return {
                code: item.code.slice(0, 64),
                label: scrubber.scrub(item.label, "Факт").slice(0, 100),
                value: scrubber.scrub(item.value, "—").slice(0, 200),
                ...(detail.length > 0 ? { detail } : {}),
              };
            }),
        }),
  };
}

export function scrubEmotions(
  scrubber: NameScrubber,
  emotions: EmotionsData,
): EmotionsData {
  return {
    ...emotions,
    note: scrubber.scrub(emotions.note, "по выборке"),
    labels: emotions.labels.map((label) => ({
      ...label,
      label: scrubber.scrub(label.label, label.label),
    })),
  };
}

function scrubYoy(scrubber: NameScrubber, yoy: YoyData): YoyData {
  const next: YoyData = {
    windowLabel: scrubber.scrub(yoy.windowLabel, yoy.windowLabel),
    footnote: scrubber.scrub(yoy.footnote, yoy.footnote),
    cards: yoy.cards.map((card) => ({
      ...card,
      title: scrubber.scrub(card.title, card.title),
      rows: card.rows.map((row) => ({
        label: scrubber.scrub(row.label, row.label),
        current: scrubber.scrub(row.current, "—"),
        previous: scrubber.scrub(row.previous, "—"),
        delta: scrubber.scrub(row.delta, "—"),
      })),
    })),
  };
  if (yoy.anomalyNote !== undefined) {
    next.anomalyNote = scrubber.scrub(yoy.anomalyNote, yoy.anomalyNote);
  }
  return next;
}

function scrubSlide(scrubber: NameScrubber, slide: DeckSlide): DeckSlide {
  const base = {
    id: slide.id,
    title: scrubber.scrub(slide.title, slide.title),
    ...(slide.subtitle === undefined
      ? {}
      : { subtitle: scrubber.scrub(slide.subtitle, slide.subtitle) }),
  };
  switch (slide.kind) {
    case "chapter":
      return {
        ...base,
        kind: "chapter",
        data: {
          ...slide.data,
          name: scrubber.scrub(slide.data.name, slide.data.name),
          topWords: scrubber.filterWords(slide.data.topWords),
          record: slide.data.record
            ? scrubRecordFact(scrubber, slide.data.record)
            : null,
        },
      };
    case "words": {
      const data: WordsData = {
        ...slide.data,
        topWords: scrubber.filterWords(slide.data.topWords),
        born: scrubber.filterWords(slide.data.born),
        died: scrubber.filterWords(slide.data.died),
        thenNow: slide.data.thenNow
          ? {
              before: scrubWindow(scrubber, slide.data.thenNow.before),
              after: scrubWindow(scrubber, slide.data.thenNow.after),
            }
          : null,
        tilt: slide.data.tilt
          ? {
              ...slide.data.tilt,
              label: scrubber.scrub(
                slide.data.tilt.label,
                slide.data.tilt.label,
              ),
              signs: slide.data.tilt.signs.map((sign) =>
                scrubber.scrub(sign, sign),
              ),
            }
          : null,
        pairWords: slide.data.pairWords
          ? {
              shared: scrubber.filterWords(slide.data.pairWords.shared),
              personal: slide.data.pairWords.personal.map((entry) => ({
                participantId: entry.participantId,
                words: scrubber.filterWords(entry.words),
              })),
            }
          : null,
      };
      if (slide.data.yoy !== undefined) {
        data.yoy = scrubYoy(scrubber, slide.data.yoy);
      }
      if (slide.data.mood !== undefined) {
        data.mood = scrubEmotions(scrubber, slide.data.mood);
      }
      if (slide.data.monthlyTop !== undefined) {
        data.monthlyTop = slide.data.monthlyTop
          .map((entry) => ({
            month: entry.month.slice(0, 7),
            words: scrubber
              .filterWords(entry.words)
              .map((w) => ({
                w: scrubber.scrub(w.w, "").slice(0, 64),
                c: w.c,
              }))
              .filter((w) => w.w.length > 0),
          }))
          .filter((entry) => entry.words.length >= 3);
      }
      return { ...base, kind: "words", data };
    }
    case "mirror": {
      const data: MirrorData = {
        ...slide.data,
        selectable: false,
        participants: slide.data.participants.map((participant) => ({
          ...participant,
          name: null,
        })),
        cards: slide.data.cards.map((card) => scrubMirrorCard(scrubber, card)),
        pairRoles: slide.data.pairRoles
          ? slide.data.pairRoles.map((role) => ({
              ...role,
              role: scrubber.scrub(role.role, role.role),
              evidence: scrubber.scrub(role.evidence, role.evidence),
            }))
          : null,
      };
      if (slide.data.emotions !== undefined) {
        data.emotions = scrubEmotions(scrubber, slide.data.emotions);
      }
      return { ...base, kind: "mirror", data };
    }
    case "record":
      return {
        ...base,
        kind: "record",
        data: {
          records: slide.data.records.map((record) =>
            scrubRecordFact(scrubber, record),
          ),
        },
      };
    case "riddle":
      return {
        ...base,
        kind: "riddle",
        data: {
          ...slide.data,
          question: scrubber.scrub(slide.data.question, slide.data.question),
          options: slide.data.options.map((option) => ({
            ...option,
            label: scrubber.scrub(option.label, option.label),
          })),
          reveal: scrubber.scrub(slide.data.reveal, slide.data.reveal),
          detail: Object.fromEntries(
            Object.entries(slide.data.detail).map(([key, value]) => [
              key,
              typeof value === "string" ? scrubber.scrub(value, value) : value,
            ]),
          ),
        },
      };
    case "spikeDay":
      return {
        ...base,
        kind: "spikeDay",
        data: {
          ...slide.data,
          unusualWords: scrubber.filterWords(slide.data.unusualWords),
        },
      };
    case "finale":
      return {
        ...base,
        kind: "finale",
        data: {
          ...slide.data,
          summary: slide.data.summary.map((item) =>
            typeof item.value === "string"
              ? { ...item, value: scrubber.scrub(item.value, "—") }
              : item,
          ),
        },
      };
    case "prologue":
      return { ...base, kind: "prologue", data: slide.data };
  }
}

export function scrubDeckSlidesForHideNames(
  slides: readonly DeckSlide[],
  names: readonly (string | null | undefined)[],
): DeckSlide[] {
  const scrubber = createNameScrubber(names);
  if (!scrubber.hasNames) return [...slides];
  return slides.map((slide) => scrubSlide(scrubber, slide));
}
