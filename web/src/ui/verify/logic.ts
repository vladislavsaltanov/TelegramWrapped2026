import type { ChatKind, PrivacyToggles } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import { verifyTexts } from "./verifyTexts.ts";

/** "single" = single-chat export, "full" = full-account export with a chosen chat. */
export type VerifyExportMode = "single" | "full";

export type NoisyFindingId = "typoOfYear" | "fingerprint";

export interface VerifyParticipant {
  id: string;
  name: string | null;
  msgCount: number;
}

export interface VerifyChatInfo {
  id: string | null;
  name: string | null;
  type: string | null;
  kind: ChatKind;
}

export interface VerifyChapter {
  index: number;
  name: string;
}

/** Structural subset of TelegramChatSummary needed by the verification screen. */
export interface VerifyChatSource {
  chat: VerifyChatInfo;
  tz: string;
  meId: string | null;
  participants: readonly VerifyParticipant[];
  firstMessageDay: string | null;
  lastMessageDay: string | null;
}

export interface CreateVerifyOptions {
  exportMode: VerifyExportMode;
  chapters: readonly { name: string }[];
  year?: number;
}

export type HiddenFindings = Record<NoisyFindingId, boolean>;

export interface VerifyState {
  chat: VerifyChatInfo;
  exportMode: VerifyExportMode;
  year: number;
  firstMessageDay: string | null;
  lastMessageDay: string | null;
  tz: string;
  meId: string | null;
  participants: VerifyParticipant[];
  chapters: VerifyChapter[];
  hiddenFindings: HiddenFindings;
  privacy: PrivacyToggles;
}

export interface VerifyPeriod {
  year: number;
  from: string;
  to: string;
  complete: boolean;
  label: string;
}

export interface VerifyValidation {
  ok: boolean;
  timezone: string | null;
  me: string | null;
  /** Per chapter.index error messages. */
  chapters: Record<number, string>;
}

export interface VerifiedSettings {
  chat: VerifyChatInfo;
  exportMode: VerifyExportMode;
  period: VerifyPeriod;
  tz: string;
  meId: string | null;
  participants: VerifyParticipant[];
  chapters: VerifyChapter[];
  hiddenFindings: HiddenFindings;
  privacy: PrivacyToggles;
}

export type VerifyConfirmResult =
  | { ok: true; settings: VerifiedSettings }
  | { ok: false; validation: VerifyValidation };

export type PrivacyKey = keyof PrivacyToggles;

export const NOISY_FINDING_IDS: readonly NoisyFindingId[] = [
  "typoOfYear",
  "fingerprint",
];

export const defaultHiddenFindings: HiddenFindings = {
  typoOfYear: false,
  fingerprint: false,
};

/** Quotes are hidden by default (CATEGORIES_SPEC §11, buildDeck defaults). */
export const defaultPrivacy: PrivacyToggles = {
  hideNames: false,
  hideQuotes: true,
  hideDates: false,
};

/** Fallback for engines without Intl.supportedValuesOf("timeZone"). */
export const FALLBACK_TIME_ZONES: readonly string[] = [
  "UTC",
  "Europe/Kaliningrad",
  "Europe/Moscow",
  "Europe/Samara",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Yekaterinburg",
  "Asia/Omsk",
  "Asia/Novosibirsk",
  "Asia/Krasnoyarsk",
  "Asia/Irkutsk",
  "Asia/Yakutsk",
  "Asia/Vladivostok",
  "Asia/Magadan",
  "Asia/Kamchatka",
  "Asia/Almaty",
  "Asia/Tbilisi",
  "Asia/Yerevan",
  "Asia/Baku",
  "Asia/Tashkent",
  "Asia/Dubai",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "America/New_York",
  "America/Los_Angeles",
];

const TIME_ZONE_SHAPE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/;

function supportedTimeZones(): string[] {
  const intl = Intl as typeof Intl & {
    supportedValuesOf?: (key: string) => string[];
  };
  if (typeof intl.supportedValuesOf !== "function") return [];
  try {
    const zones = intl.supportedValuesOf("timeZone");
    return Array.isArray(zones)
      ? zones.filter(
          (zone): zone is string => typeof zone === "string" && zone.length > 0,
        )
      : [];
  } catch {
    return [];
  }
}

/** Trims, rejects offset strings like "+03:00" and checks Intl accepts the zone. */
export function isValidTimeZone(value: string): boolean {
  const tz = value.trim();
  if (tz.length === 0 || tz.length > 64) return false;
  if (!TIME_ZONE_SHAPE.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Returns the canonical IANA id or null for an invalid zone. */
export function canonicalTimeZone(value: string): string | null {
  const tz = value.trim();
  if (!isValidTimeZone(tz)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions()
      .timeZone;
  } catch {
    return null;
  }
}

export function browserTimeZone(): string {
  try {
    const tz = canonicalTimeZone(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    if (tz !== null) return tz;
  } catch {
    // fall through to UTC
  }
  return "UTC";
}

/** IANA zones for the selector; `current` is always present. */
export function listTimeZones(current?: string | null): string[] {
  const supported = supportedTimeZones();
  const zones = new Set<string>(
    supported.length > 0 ? supported : FALLBACK_TIME_ZONES,
  );
  // Engines omit UTC from supportedValuesOf("timeZone").
  zones.add("UTC");
  const currentZone = current?.trim() ?? "";
  zones.add(currentZone.length > 0 ? currentZone : browserTimeZone());
  return [...zones].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

const MONTHS_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDay(
  day: string,
): { year: number; month: number; day: number } | null {
  const match = ISO_DAY.exec(day);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  if (month < 1 || month > 12 || date < 1 || date > 31) return null;
  return { year, month, day: date };
}

/** "2026-12-21" → "21 декабря". */
export function formatDayMonth(isoDay: string): string {
  const parsed = parseIsoDay(isoDay);
  if (parsed === null) return isoDay;
  const month = MONTHS_GENITIVE[parsed.month - 1] ?? "";
  return `${parsed.day} ${month}`.trim();
}

/**
 * Calendar year period. Incomplete when the last message is inside the year
 * before 31 December (YOY_COMPARISON_SPEC R1): label "по состоянию на ...".
 */
export function periodForYear(
  year: number,
  lastMessageDay: string | null,
): VerifyPeriod {
  const from = `${year}-01-01`;
  const end = `${year}-12-31`;
  const last =
    lastMessageDay !== null && parseIsoDay(lastMessageDay) !== null
      ? lastMessageDay
      : null;
  const incomplete = last !== null && last >= from && last < end;
  if (incomplete && last !== null) {
    return {
      year,
      from,
      to: last,
      complete: false,
      label: `${year} год · по состоянию на ${formatDayMonth(last)}`,
    };
  }
  return { year, from, to: end, complete: true, label: `${year} год` };
}

export function getVerifyPeriod(state: VerifyState): VerifyPeriod {
  return periodForYear(state.year, state.lastMessageDay);
}

export function requiresMeSelection(exportMode: VerifyExportMode): boolean {
  return exportMode === "single";
}

function isValidYear(value: number): boolean {
  return Number.isInteger(value) && value >= 1970 && value <= 9999;
}

function resolveYear(
  year: number | undefined,
  lastMessageDay: string | null,
): number {
  if (year !== undefined && isValidYear(year)) return year;
  const parsed = lastMessageDay === null ? null : parseIsoDay(lastMessageDay);
  if (parsed !== null && isValidYear(parsed.year)) return parsed.year;
  return thresholds.common.defaultYear;
}

export function createVerifyState(
  source: VerifyChatSource,
  options: CreateVerifyOptions,
): VerifyState {
  const participants = source.participants.map((participant) => ({
    ...participant,
  }));
  const participantIds = new Set(
    participants.map((participant) => participant.id),
  );
  let meId: string | null = null;
  if (source.meId !== null && participantIds.has(source.meId)) {
    meId = source.meId;
  } else if (source.chat.kind === "solo" && participants.length === 1) {
    meId = participants[0]?.id ?? null;
  }
  return {
    chat: { ...source.chat },
    exportMode: options.exportMode,
    year: resolveYear(options.year, source.lastMessageDay),
    firstMessageDay: source.firstMessageDay,
    lastMessageDay: source.lastMessageDay,
    tz: canonicalTimeZone(source.tz) ?? browserTimeZone(),
    meId,
    participants,
    chapters: options.chapters.map((chapter, index) => ({
      index,
      name: chapter.name,
    })),
    hiddenFindings: { ...defaultHiddenFindings },
    privacy: { ...defaultPrivacy },
  };
}

/** Trims edges and collapses inner whitespace. */
export function normalizeChapterName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function setTimezone(state: VerifyState, tz: string): VerifyState {
  const nextTz = canonicalTimeZone(tz) ?? tz.trim();
  return nextTz === state.tz ? state : { ...state, tz: nextTz };
}

export function setMe(state: VerifyState, meId: string | null): VerifyState {
  return meId === state.meId ? state : { ...state, meId };
}

export function renameChapter(
  state: VerifyState,
  index: number,
  name: string,
): VerifyState {
  const target = state.chapters.find((chapter) => chapter.index === index);
  if (target === undefined || target.name === name) return state;
  return {
    ...state,
    chapters: state.chapters.map((chapter) =>
      chapter.index === index ? { ...chapter, name } : chapter,
    ),
  };
}

export function setFindingHidden(
  state: VerifyState,
  finding: NoisyFindingId,
  hidden: boolean,
): VerifyState {
  if (state.hiddenFindings[finding] === hidden) return state;
  return {
    ...state,
    hiddenFindings: { ...state.hiddenFindings, [finding]: hidden },
  };
}

export function toggleFinding(
  state: VerifyState,
  finding: NoisyFindingId,
): VerifyState {
  return setFindingHidden(state, finding, !state.hiddenFindings[finding]);
}

export function setPrivacy(
  state: VerifyState,
  key: PrivacyKey,
  value: boolean,
): VerifyState {
  if (state.privacy[key] === value) return state;
  const privacy: PrivacyToggles = { ...state.privacy, [key]: value };
  return { ...state, privacy };
}

export function togglePrivacy(
  state: VerifyState,
  key: PrivacyKey,
): VerifyState {
  return setPrivacy(state, key, !state.privacy[key]);
}

export function validateVerifyState(state: VerifyState): VerifyValidation {
  const timezone = isValidTimeZone(state.tz)
    ? null
    : verifyTexts.validation.timezone;

  const participantIds = new Set(state.participants.map((p) => p.id));
  let me: string | null = null;
  if (state.meId === null) {
    if (requiresMeSelection(state.exportMode)) {
      me = verifyTexts.validation.meRequired;
    }
  } else if (!participantIds.has(state.meId)) {
    me = verifyTexts.validation.meUnknown;
  }

  const chapters: Record<number, string> = {};
  const seen = new Map<string, number[]>();
  for (const chapter of state.chapters) {
    const name = normalizeChapterName(chapter.name);
    if (name.length === 0) {
      chapters[chapter.index] = verifyTexts.validation.chapterEmpty;
      continue;
    }
    const key = name.toLowerCase();
    const indexes = seen.get(key) ?? [];
    indexes.push(chapter.index);
    seen.set(key, indexes);
  }
  for (const indexes of seen.values()) {
    if (indexes.length < 2) continue;
    for (const index of indexes) {
      chapters[index] = verifyTexts.validation.chapterDuplicate;
    }
  }

  const ok =
    timezone === null && me === null && Object.keys(chapters).length === 0;
  return { ok, timezone, me, chapters };
}

export function confirmVerifyState(state: VerifyState): VerifyConfirmResult {
  const validation = validateVerifyState(state);
  if (!validation.ok) return { ok: false, validation };
  return {
    ok: true,
    settings: {
      chat: { ...state.chat },
      exportMode: state.exportMode,
      period: getVerifyPeriod(state),
      tz: canonicalTimeZone(state.tz) ?? state.tz.trim(),
      meId: state.meId,
      participants: state.participants.map((participant) => ({
        ...participant,
      })),
      chapters: state.chapters.map((chapter) => ({
        index: chapter.index,
        name: normalizeChapterName(chapter.name),
      })),
      hiddenFindings: { ...state.hiddenFindings },
      privacy: { ...state.privacy },
    },
  };
}
