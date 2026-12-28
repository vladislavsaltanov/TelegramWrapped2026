import type {
  ChatKind,
  Deck,
  LinkPayload,
  PrivacyToggles,
} from "@tgwrapped/contracts";
import {
  type BuildPayloadOptions,
  buildPayload,
  MAX_LINK_BYTES,
} from "./buildPayload.ts";
import {
  decryptLinkPayload,
  type EncryptedLink,
  encryptLinkPayload,
  LinkCryptoError,
} from "./linkCrypto.ts";

export type LinkClientErrorCode =
  | "network"
  | "timeout"
  | "aborted"
  | "not_found"
  | "rate_limited"
  | "unavailable"
  | "too_large"
  | "invalid_request"
  | "forbidden"
  | "server_error"
  | "http_error"
  | "invalid_response"
  | "invalid_payload"
  | "decrypt_failed"
  | "crypto_unavailable"
  | "encrypt_failed"
  | "invalid_id"
  | "invalid_token";

export interface LinkClientErrorDetails {
  status?: number | null;
  retryAfter?: number | null;
  apiError?: string | null;
}

export class LinkClientError extends Error {
  readonly code: LinkClientErrorCode;
  readonly status: number | null;
  readonly retryAfter: number | null;
  readonly apiError: string | null;

  constructor(code: LinkClientErrorCode, details: LinkClientErrorDetails = {}) {
    super(code);
    this.name = "LinkClientError";
    this.code = code;
    this.status = details.status ?? null;
    this.retryAfter = details.retryAfter ?? null;
    this.apiError = details.apiError ?? null;
  }
}

export interface LinkRequestOptions {
  /** Defaults to window.location.origin when available. */
  origin?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface CreateLinkOptions extends LinkRequestOptions {
  /** Used when the first argument is a Deck; defaults to deck.privacy. */
  privacy?: PrivacyToggles;
  /** Passed to buildPayload when the first argument is a Deck. */
  build?: BuildPayloadOptions;
}

export interface CreatedLink {
  id: string;
  url: string;
  deleteToken: string;
  expiresAt: string;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const LINK_ID_RE = /^[0-9a-f]{32}$/;
const DELETE_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
const DATE_TIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function resolveOrigin(origin: string | undefined): string {
  const raw =
    origin ??
    (typeof window !== "undefined" &&
    typeof window.location?.origin === "string"
      ? window.location.origin
      : "");
  return raw.replace(/\/+$/, "");
}

interface TimedSignal {
  signal: AbortSignal | undefined;
  timedOut: () => boolean;
  cleanup: () => void;
}

function createRequestSignal(
  external: AbortSignal | undefined,
  timeoutMs: number,
): TimedSignal {
  if (external === undefined && timeoutMs <= 0) {
    return { signal: undefined, timedOut: () => false, cleanup: () => {} };
  }
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onAbort = () => controller.abort();
  if (external !== undefined) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onAbort, { once: true });
  }
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cleanup: () => {
      if (timer !== undefined) clearTimeout(timer);
      external?.removeEventListener("abort", onAbort);
    },
  };
}

async function request(
  url: string,
  init: RequestInit,
  options: LinkRequestOptions,
): Promise<Response> {
  if (options.signal?.aborted) throw new LinkClientError("aborted");
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timed = createRequestSignal(options.signal, timeoutMs);
  const fullInit: RequestInit = {
    ...init,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
  };
  if (timed.signal !== undefined) fullInit.signal = timed.signal;
  try {
    return await fetch(url, fullInit);
  } catch (error) {
    if (error instanceof LinkClientError) throw error;
    if (timed.timedOut()) throw new LinkClientError("timeout");
    if (options.signal?.aborted) throw new LinkClientError("aborted");
    throw new LinkClientError("network");
  } finally {
    timed.cleanup();
  }
}

function parseRetryAfter(value: string | null): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? seconds : null;
  }
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

async function readApiError(res: Response): Promise<string | null> {
  try {
    const text = await res.text();
    if (text.length === 0 || text.length > 4096) return null;
    const parsed: unknown = JSON.parse(text);
    if (!isObject(parsed)) return null;
    const keys = Object.keys(parsed);
    if (keys.length !== 1 || keys[0] !== "error") return null;
    const code = parsed.error;
    return isString(code, 1, 64) ? code : null;
  } catch {
    return null;
  }
}

function statusError(res: Response, apiError: string | null): LinkClientError {
  const status = res.status;
  const retryAfter =
    status === 429 ? parseRetryAfter(res.headers.get("Retry-After")) : null;
  let code: LinkClientErrorCode;
  if (status === 404) code = "not_found";
  else if (status === 401 || status === 403) code = "forbidden";
  else if (status === 429) code = "rate_limited";
  else if (status === 503) code = "unavailable";
  else if (status === 413) code = "too_large";
  else if (status === 400 || status === 415 || status === 422) {
    code = "invalid_request";
  } else if (status >= 500) code = "server_error";
  else code = "http_error";
  return new LinkClientError(code, { status, retryAfter, apiError });
}

function mapCryptoError(error: unknown): LinkClientError {
  if (!(error instanceof LinkCryptoError)) {
    return new LinkClientError("decrypt_failed");
  }
  if (error.code === "crypto_unavailable") {
    return new LinkClientError("crypto_unavailable");
  }
  if (error.code === "decompressed_too_large") {
    return new LinkClientError("too_large");
  }
  if (error.code === "invalid_json") {
    return new LinkClientError("invalid_payload");
  }
  return new LinkClientError("decrypt_failed");
}

function mapEncryptError(error: unknown): LinkClientError {
  if (error instanceof LinkCryptoError && error.code === "crypto_unavailable") {
    return new LinkClientError("crypto_unavailable");
  }
  return new LinkClientError("encrypt_failed");
}

/* ---------- untrusted payload validation ---------- */

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(
  obj: JsonObject,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  for (const key of required) {
    if (!Object.hasOwn(obj, key)) return false;
  }
  const allowed = new Set([...required, ...optional]);
  return Object.keys(obj).every((key) => allowed.has(key));
}

function isString(
  value: unknown,
  min = 0,
  max = Number.POSITIVE_INFINITY,
): value is string {
  return (
    typeof value === "string" && value.length >= min && value.length <= max
  );
}

function isInt(
  value: unknown,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function isNum(
  value: unknown,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  );
}

function isBool(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isOneOf<T extends string>(
  value: unknown,
  values: readonly T[],
): value is T {
  return (
    typeof value === "string" && (values as readonly string[]).includes(value)
  );
}

function isArrayOf(
  value: unknown,
  max: number,
  check: (item: unknown) => boolean,
  min = 0,
): boolean {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    return false;
  }
  const items: unknown[] = value;
  return items.every((item) => check(item));
}

const PRIVACY_DATE_RE =
  /^[0-9]{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?$/;
const MONTH_DATE_RE = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const PARTICIPANT_ID_RE = /^p[0-9]{1,3}$/;
const SLIDE_ID_RE = /^s[0-9]{2}$/;
const TRACK_ID_RE = /^[0-9]+$/;

const CHAT_KINDS: readonly ChatKind[] = ["dm", "group", "solo", "channel"];
const RIDDLE_KINDS = [
  "crownWord",
  "nightOwl",
  "reviver",
  "replyFromPast",
  "fingerprint",
] as const;
const TILT_CODES = [
  "work",
  "study",
  "friendly",
  "gaming",
  "smalltalk",
] as const;
const YOY_CODES = [
  "volume",
  "chronotype",
  "words",
  "initiators",
  "records",
] as const;
const SUPERPOWER_CODES = [
  "initiator",
  "fastReply",
  "longMessages",
  "emoji",
  "night",
  "voice",
  "questions",
  "universal",
] as const;
const PSYCHOTYPE_CODES = [
  "instigator",
  "companion",
  "owl",
  "archivist",
  "memeologist",
  "silenceKeeper",
] as const;

function isPrivacyDate(value: unknown): boolean {
  return typeof value === "string" && PRIVACY_DATE_RE.test(value);
}

function isParticipantId(value: unknown): boolean {
  return typeof value === "string" && PARTICIPANT_ID_RE.test(value);
}

function isPeriod(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["from", "to"])) return false;
  return isPrivacyDate(value.from) && isPrivacyDate(value.to);
}

function isPrivacy(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["hideNames", "hideQuotes", "hideDates"])
  ) {
    return false;
  }
  return (
    isBool(value.hideNames) &&
    isBool(value.hideQuotes) &&
    isBool(value.hideDates)
  );
}

function isWordCount(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["w", "c"])) return false;
  return isString(value.w, 1, 64) && isInt(value.c, 1);
}

function isEmojiCount(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["e", "c"])) return false;
  return isString(value.e, 1, 32) && isInt(value.c, 1);
}

function isParticipant(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["id", "name", "msgCount"])) {
    return false;
  }
  return (
    isParticipantId(value.id) &&
    (value.name === null || isString(value.name, 0, 128)) &&
    isInt(value.msgCount, 0)
  );
}

function isTrack(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["id", "title", "artist"])) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    TRACK_ID_RE.test(value.id) &&
    value.id.length <= 64 &&
    isString(value.title, 1, 256) &&
    isString(value.artist, 1, 256)
  );
}

function isRecordFact(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["code", "label", "value", "participantId"])
  ) {
    return false;
  }
  return (
    isString(value.code, 1, 64) &&
    isString(value.label, 1, 200) &&
    (isString(value.value) || isNum(value.value)) &&
    (value.participantId === null || isParticipantId(value.participantId))
  );
}

function isPrologueData(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, [
      "msgCount",
      "activeDays",
      "participantCount",
      "firstMessage",
      "balance",
    ])
  ) {
    return false;
  }
  if (
    !isInt(value.msgCount, 0) ||
    !isInt(value.activeDays, 0) ||
    !isInt(value.participantCount, 0)
  ) {
    return false;
  }
  if (value.firstMessage !== null) {
    const first = value.firstMessage;
    if (!isObject(first) || !exactKeys(first, ["day", "authorId"])) {
      return false;
    }
    if (
      !isPrivacyDate(first.day) ||
      !(first.authorId === null || isParticipantId(first.authorId))
    ) {
      return false;
    }
  }
  if (value.balance !== null) {
    if (!Array.isArray(value.balance) || value.balance.length > 2) return false;
    for (const entry of value.balance) {
      if (
        !isObject(entry) ||
        !exactKeys(entry, ["participantId", "msgShare", "wordShare"])
      ) {
        return false;
      }
      if (
        !isParticipantId(entry.participantId) ||
        !isNum(entry.msgShare, 0, 1) ||
        !isNum(entry.wordShare, 0, 1)
      ) {
        return false;
      }
    }
  }
  return true;
}

function isChapterData(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, [
      "chapterIndex",
      "name",
      "period",
      "msgCount",
      "topParticipantId",
      "topWords",
      "record",
      "spikeMemory",
    ])
  ) {
    return false;
  }
  if (
    !isInt(value.chapterIndex, 0, 2) ||
    !isString(value.name, 1, 200) ||
    !isPeriod(value.period) ||
    !isInt(value.msgCount, 0) ||
    !(
      value.topParticipantId === null || isParticipantId(value.topParticipantId)
    ) ||
    !isArrayOf(value.topWords, 50, isWordCount) ||
    !(value.record === null || isRecordFact(value.record))
  ) {
    return false;
  }
  if (value.spikeMemory !== null) {
    const memory = value.spikeMemory;
    if (!isObject(memory) || !exactKeys(memory, ["day", "msgCount"])) {
      return false;
    }
    if (!isPrivacyDate(memory.day) || !isInt(memory.msgCount, 0)) return false;
  }
  return true;
}

function isRiddleDetail(value: unknown): boolean {
  if (!isObject(value)) return false;
  for (const entry of Object.values(value)) {
    if (
      entry !== null &&
      typeof entry !== "string" &&
      typeof entry !== "boolean" &&
      !isNum(entry)
    ) {
      return false;
    }
  }
  return true;
}

function isRiddleData(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, [
      "riddle",
      "question",
      "options",
      "correctOptionId",
      "reveal",
      "detail",
      "revealAfterSec",
    ])
  ) {
    return false;
  }
  if (
    !isOneOf(value.riddle, RIDDLE_KINDS) ||
    !isString(value.question, 1, 500) ||
    !isArrayOf(value.options, 4, isRiddleOption, 2) ||
    !isString(value.correctOptionId, 1, 32) ||
    !isString(value.reveal, 1, 500) ||
    !isRiddleDetail(value.detail) ||
    !isInt(value.revealAfterSec, 1, 300)
  ) {
    return false;
  }
  return true;
}

function isRiddleOption(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["id", "label"])) return false;
  return isString(value.id, 1, 32) && isString(value.label, 1, 200);
}

function isSpikeDayData(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, [
      "day",
      "msgCount",
      "participantIds",
      "unusualWords",
      "isFallback",
    ])
  ) {
    return false;
  }
  return (
    isPrivacyDate(value.day) &&
    isInt(value.msgCount, 0) &&
    isArrayOf(value.participantIds, 50, isParticipantId) &&
    isArrayOf(value.unusualWords, 10, isWordCount) &&
    isBool(value.isFallback)
  );
}

function isWindowSnapshot(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, [
      "peakHour",
      "medianLength",
      "topEmoji",
      "topWords",
      "activePeople",
    ])
  ) {
    return false;
  }
  return (
    (value.peakHour === null || isInt(value.peakHour, 0, 23)) &&
    (value.medianLength === null || isNum(value.medianLength, 0)) &&
    isArrayOf(value.topEmoji, 20, isEmojiCount) &&
    isArrayOf(value.topWords, 50, isWordCount) &&
    isInt(value.activePeople, 0)
  );
}

function isTiltShares(value: unknown): boolean {
  if (!isObject(value) || Object.keys(value).length > TILT_CODES.length) {
    return false;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (!isOneOf(key, TILT_CODES) || !isNum(entry, 0, 1)) return false;
  }
  return true;
}

function isTiltSummary(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(
      value,
      ["code", "label", "share", "signs", "confidenceNote"],
      ["shares"],
    )
  ) {
    return false;
  }
  return (
    isOneOf(value.code, TILT_CODES) &&
    isString(value.label, 1, 100) &&
    isNum(value.share, 0, 1) &&
    isArrayOf(value.signs, 20, (item) => isString(item, 0, 100)) &&
    isString(value.confidenceNote, 1, 100) &&
    (value.shares === undefined || isTiltShares(value.shares))
  );
}

function isYoyRow(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["label", "current", "previous", "delta"])
  ) {
    return false;
  }
  return (
    isString(value.label, 1, 200) &&
    isString(value.current, 0, 100) &&
    isString(value.previous, 0, 100) &&
    isString(value.delta, 0, 100)
  );
}

function isYoyCard(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["code", "title", "rows"])) {
    return false;
  }
  return (
    isOneOf(value.code, YOY_CODES) &&
    isString(value.title, 1, 200) &&
    isArrayOf(value.rows, 10, isYoyRow)
  );
}

function isYoyData(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["windowLabel", "footnote", "cards"], ["anomalyNote"])
  ) {
    return false;
  }
  if (
    !isString(value.windowLabel, 0, 200) ||
    !isString(value.footnote, 0, 300) ||
    !isArrayOf(value.cards, 3, isYoyCard)
  ) {
    return false;
  }
  if (
    Object.hasOwn(value, "anomalyNote") &&
    !isString(value.anomalyNote, 0, 300)
  ) {
    return false;
  }
  return true;
}

function isPairWords(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["shared", "personal"]) ||
    !isArrayOf(value.shared, 50, isWordCount) ||
    !Array.isArray(value.personal) ||
    value.personal.length > 2
  ) {
    return false;
  }
  for (const entry of value.personal) {
    if (
      !isObject(entry) ||
      !exactKeys(entry, ["participantId", "words"]) ||
      !isParticipantId(entry.participantId) ||
      !isArrayOf(entry.words, 50, isWordCount)
    ) {
      return false;
    }
  }
  return true;
}

function isMonthlyTopEntry(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["month", "words"])) {
    return false;
  }
  return (
    typeof value.month === "string" &&
    MONTH_DATE_RE.test(value.month) &&
    isArrayOf(value.words, 20, isWordCount, 3)
  );
}

function isWordsData(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(
      value,
      ["topWords", "born", "died", "thenNow", "tilt", "pairWords"],
      ["yoy", "monthlyTop", "mood"],
    )
  ) {
    return false;
  }
  if (
    !isArrayOf(value.topWords, 100, isWordCount) ||
    !isArrayOf(value.born, 50, isWordCount) ||
    !isArrayOf(value.died, 50, isWordCount)
  ) {
    return false;
  }
  if (value.thenNow !== null) {
    const thenNow = value.thenNow;
    if (!isObject(thenNow) || !exactKeys(thenNow, ["before", "after"])) {
      return false;
    }
    if (!isWindowSnapshot(thenNow.before) || !isWindowSnapshot(thenNow.after)) {
      return false;
    }
  }
  if (value.tilt !== null && !isTiltSummary(value.tilt)) return false;
  if (value.pairWords !== null && !isPairWords(value.pairWords)) return false;
  if (Object.hasOwn(value, "yoy") && !isYoyData(value.yoy)) return false;
  if (
    value.monthlyTop !== undefined &&
    !isArrayOf(value.monthlyTop, 12, isMonthlyTopEntry)
  ) {
    return false;
  }
  if (value.mood !== undefined && !isEmotionsData(value.mood)) return false;
  return true;
}

function isEmotionsData(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["sampleSize", "note", "labels"]) ||
    !isInt(value.sampleSize, 0) ||
    !isString(value.note, 1, 200) ||
    !Array.isArray(value.labels) ||
    value.labels.length > 28
  ) {
    return false;
  }
  for (const label of value.labels) {
    if (
      !isObject(label) ||
      !exactKeys(label, ["label", "value"]) ||
      !isString(label.label, 1, 64) ||
      !isNum(label.value, 0, 1)
    ) {
      return false;
    }
  }
  return true;
}

function isFingerprint(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, [
      "emojiPer100",
      "topEmoji",
      "medianLength",
      "parenthesesShare",
      "capsShare",
      "questionShare",
      "voiceShare",
      "stickerShare",
      "nightShare",
      "medianReplySec",
      "initiatedShare",
    ])
  ) {
    return false;
  }
  return (
    isNum(value.emojiPer100, 0) &&
    isArrayOf(value.topEmoji, 20, isEmojiCount) &&
    isNum(value.medianLength, 0) &&
    isNum(value.parenthesesShare, 0, 1) &&
    isNum(value.capsShare, 0, 1) &&
    isNum(value.questionShare, 0, 1) &&
    isNum(value.voiceShare, 0, 1) &&
    isNum(value.stickerShare, 0, 1) &&
    isNum(value.nightShare, 0, 1) &&
    (value.medianReplySec === null || isNum(value.medianReplySec, 0)) &&
    isNum(value.initiatedShare, 0, 1)
  );
}

function isMirrorWindow(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["medianLength", "peakHour", "topEmoji", "newWord"])
  ) {
    return false;
  }
  return (
    (value.medianLength === null || isNum(value.medianLength, 0)) &&
    (value.peakHour === null || isInt(value.peakHour, 0, 23)) &&
    isArrayOf(value.topEmoji, 10, isEmojiCount) &&
    (value.newWord === null || isString(value.newWord, 0, 64))
  );
}

function isMirrorAxis(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["code", "value"])) return false;
  return isString(value.code, 1, 64) && isNum(value.value);
}

function isSuperpower(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["code", "label", "evidence"])) {
    return false;
  }
  return (
    isOneOf(value.code, SUPERPOWER_CODES) &&
    isString(value.label, 1, 100) &&
    isNum(value.evidence)
  );
}

function isMirrorCard(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(
      value,
      [
        "participantId",
        "superpower",
        "fastestReplyToId",
        "became",
        "favoriteWords",
        "fingerprint",
        "axes",
        "type",
        "twinId",
      ],
      ["emotions", "highlights"],
    )
  ) {
    return false;
  }
  if (
    !isParticipantId(value.participantId) ||
    !(value.superpower === null || isSuperpower(value.superpower)) ||
    !(
      value.fastestReplyToId === null || isParticipantId(value.fastestReplyToId)
    )
  ) {
    return false;
  }
  if (value.became !== null) {
    const became = value.became;
    if (!isObject(became) || !exactKeys(became, ["before", "after"])) {
      return false;
    }
    if (!isMirrorWindow(became.before) || !isMirrorWindow(became.after)) {
      return false;
    }
  }
  if (
    !(
      value.favoriteWords === null ||
      isArrayOf(value.favoriteWords, 5, isWordCount)
    ) ||
    !isFingerprint(value.fingerprint) ||
    !isArrayOf(value.axes, 10, isMirrorAxis)
  ) {
    return false;
  }
  const type = value.type;
  if (
    !isObject(type) ||
    !exactKeys(type, ["code", "label", "evidence"]) ||
    !isOneOf(type.code, PSYCHOTYPE_CODES) ||
    !isString(type.label, 1, 100) ||
    !isArrayOf(type.evidence, 10, isMirrorAxis)
  ) {
    return false;
  }
  if (!(value.twinId === null || isParticipantId(value.twinId))) return false;
  if (Object.hasOwn(value, "emotions") && !isEmotionsData(value.emotions)) {
    return false;
  }
  if (
    value.highlights !== undefined &&
    !isArrayOf(value.highlights, 5, isMirrorHighlight)
  ) {
    return false;
  }
  return true;
}

function isMirrorHighlight(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["code", "label", "value"], ["detail"])
  ) {
    return false;
  }
  return (
    isString(value.code, 1, 64) &&
    isString(value.label, 1, 100) &&
    isString(value.value, 1, 200) &&
    (value.detail === undefined || isString(value.detail, 1, 200))
  );
}

function isMirrorData(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(
      value,
      ["selectable", "participants", "cards", "pairRoles"],
      ["emotions"],
    )
  ) {
    return false;
  }
  if (
    !isBool(value.selectable) ||
    !isArrayOf(value.participants, 50, isParticipant) ||
    !isArrayOf(value.cards, 50, isMirrorCard)
  ) {
    return false;
  }
  if (value.pairRoles !== null) {
    if (!Array.isArray(value.pairRoles) || value.pairRoles.length > 2) {
      return false;
    }
    for (const role of value.pairRoles) {
      if (
        !isObject(role) ||
        !exactKeys(role, ["participantId", "role", "evidence"]) ||
        !isParticipantId(role.participantId) ||
        !isString(role.role, 1, 100) ||
        !isString(role.evidence, 1, 200)
      ) {
        return false;
      }
    }
  }
  if (Object.hasOwn(value, "emotions") && !isEmotionsData(value.emotions)) {
    return false;
  }
  return true;
}

function isFinaleData(value: unknown): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["summary", "hasTracks"]) ||
    !Array.isArray(value.summary) ||
    value.summary.length > 10 ||
    !isBool(value.hasTracks)
  ) {
    return false;
  }
  for (const item of value.summary) {
    if (
      !isObject(item) ||
      !exactKeys(item, ["label", "value"]) ||
      !isString(item.label, 1, 200) ||
      !(isString(item.value) || isNum(item.value))
    ) {
      return false;
    }
  }
  return true;
}

function isRecordData(value: unknown): boolean {
  if (!isObject(value) || !exactKeys(value, ["records"])) return false;
  return isArrayOf(value.records, 3, isRecordFact, 1);
}

function isSlide(
  value: unknown,
  chatKind: ChatKind,
  hideNames: boolean,
): boolean {
  if (
    !isObject(value) ||
    !exactKeys(value, ["id", "kind", "title", "data"], ["subtitle"])
  ) {
    return false;
  }
  if (
    typeof value.id !== "string" ||
    !SLIDE_ID_RE.test(value.id) ||
    !isString(value.title, 1, 500)
  ) {
    return false;
  }
  if (Object.hasOwn(value, "subtitle") && !isString(value.subtitle, 0, 500)) {
    return false;
  }
  switch (value.kind) {
    case "prologue":
      return isPrologueData(value.data);
    case "chapter":
      return isChapterData(value.data);
    case "riddle": {
      if (hideNames || !isRiddleData(value.data)) return false;
      if (chatKind === "dm") {
        const data = value.data as JsonObject;
        return Array.isArray(data.options) && data.options.length === 2;
      }
      return true;
    }
    case "spikeDay":
      return isSpikeDayData(value.data);
    case "words":
      return isWordsData(value.data);
    case "mirror": {
      if (!isMirrorData(value.data)) return false;
      if (!hideNames) return true;
      const data = value.data as JsonObject;
      if (data.selectable !== false) return false;
      if (!Array.isArray(data.cards) || data.cards.length > 1) return false;
      if (!Array.isArray(data.participants)) return false;
      return data.participants.every(
        (participant) => isObject(participant) && participant.name === null,
      );
    }
    case "finale":
      return isFinaleData(value.data);
    case "record":
      return isRecordData(value.data);
    default:
      return false;
  }
}

/** Strict manual validation of a decrypted LinkPayload against the contract. */
export function validateLinkPayload(value: unknown): LinkPayload | null {
  if (
    !isObject(value) ||
    !exactKeys(
      value,
      [
        "version",
        "year",
        "chatKind",
        "chatTitle",
        "period",
        "privacy",
        "participants",
        "slides",
        "tracks",
      ],
      ["musicSeed"],
    )
  ) {
    return null;
  }
  if (
    value.version !== 1 ||
    !isInt(value.year, 2000, 2100) ||
    !isOneOf(value.chatKind, CHAT_KINDS) ||
    !(value.chatTitle === null || isString(value.chatTitle, 0, 256)) ||
    !isPeriod(value.period) ||
    !isPrivacy(value.privacy) ||
    !isArrayOf(value.participants, 50, isParticipant) ||
    !Array.isArray(value.slides) ||
    value.slides.length > 100 ||
    !isArrayOf(value.tracks, 10, isTrack)
  ) {
    return null;
  }
  if (
    Object.hasOwn(value, "musicSeed") &&
    !isInt(value.musicSeed, 0, 4_294_967_295)
  ) {
    return null;
  }
  const privacy = value.privacy as JsonObject;
  if (privacy.hideDates === true) {
    const period = value.period as JsonObject;
    if (
      typeof period.from !== "string" ||
      typeof period.to !== "string" ||
      !MONTH_DATE_RE.test(period.from) ||
      !MONTH_DATE_RE.test(period.to)
    ) {
      return null;
    }
  }
  const hideNames = privacy.hideNames === true;
  if (hideNames) {
    if (value.chatTitle !== null) return null;
    if (!Array.isArray(value.participants)) return null;
    const participants: unknown[] = value.participants;
    if (
      !participants.every(
        (participant) => isObject(participant) && participant.name === null,
      )
    ) {
      return null;
    }
  }
  const chatKind = value.chatKind as ChatKind;
  const slides: unknown[] = value.slides;
  if (!slides.every((slide) => isSlide(slide, chatKind, hideNames))) {
    return null;
  }
  return value as unknown as LinkPayload;
}

/* ---------- HTTP client ---------- */

function isDateTime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    DATE_TIME_RE.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

function parseCreateResponse(value: unknown): {
  id: string;
  deleteToken: string;
  expiresAt: string;
} | null {
  if (
    !isObject(value) ||
    !exactKeys(value, ["id", "deleteToken", "expiresAt"])
  ) {
    return null;
  }
  if (
    typeof value.id !== "string" ||
    !LINK_ID_RE.test(value.id) ||
    typeof value.deleteToken !== "string" ||
    !DELETE_TOKEN_RE.test(value.deleteToken) ||
    !isDateTime(value.expiresAt)
  ) {
    return null;
  }
  return {
    id: value.id,
    deleteToken: value.deleteToken,
    expiresAt: value.expiresAt,
  };
}

function isDeck(source: LinkPayload | Deck): source is Deck {
  return "segments" in source;
}

/**
 * Builds (when given a Deck) or takes a LinkPayload, encrypts it and stores
 * only the raw ciphertext. The key is returned only in the URL fragment.
 */
export async function createLink(
  source: LinkPayload | Deck,
  options: CreateLinkOptions = {},
): Promise<CreatedLink> {
  const payload = isDeck(source)
    ? await buildPayload(
        source,
        options.privacy ?? source.privacy,
        options.build ?? {},
      )
    : source;
  let encrypted: EncryptedLink;
  try {
    encrypted = await encryptLinkPayload(payload);
  } catch (error) {
    throw mapEncryptError(error);
  }
  const origin = resolveOrigin(options.origin);
  const res = await request(
    `${origin}/api/w`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        Accept: "application/json",
      },
      body: new Uint8Array(encrypted.ciphertext),
    },
    options,
  );
  if (!res.ok) {
    const apiError = await readApiError(res);
    throw statusError(res, apiError);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new LinkClientError("invalid_response", { status: res.status });
  }
  const created = parseCreateResponse(data);
  if (created === null) {
    throw new LinkClientError("invalid_response", { status: res.status });
  }
  return {
    id: created.id,
    url: `${origin}/w/${created.id}#${encrypted.key}`,
    deleteToken: created.deleteToken,
    expiresAt: created.expiresAt,
  };
}

export async function fetchLink(
  id: string,
  key: string,
  options: LinkRequestOptions = {},
): Promise<LinkPayload> {
  if (!LINK_ID_RE.test(id)) throw new LinkClientError("invalid_id");
  const origin = resolveOrigin(options.origin);
  const res = await request(
    `${origin}/api/w/${id}`,
    {
      method: "GET",
      headers: { Accept: "application/octet-stream" },
    },
    options,
  );
  if (!res.ok) {
    const apiError = await readApiError(res);
    throw statusError(res, apiError);
  }
  let buffer: ArrayBuffer;
  try {
    buffer = await res.arrayBuffer();
  } catch {
    throw new LinkClientError("network", { status: res.status });
  }
  const ciphertext = new Uint8Array(buffer);
  if (ciphertext.byteLength > MAX_LINK_BYTES) {
    throw new LinkClientError("too_large", { status: res.status });
  }
  let plain: unknown;
  try {
    plain = await decryptLinkPayload(ciphertext, key);
  } catch (error) {
    throw mapCryptoError(error);
  }
  const payload = validateLinkPayload(plain);
  if (payload === null) {
    throw new LinkClientError("invalid_payload", { status: res.status });
  }
  return payload;
}

export async function deleteLink(
  id: string,
  deleteToken: string,
  options: LinkRequestOptions = {},
): Promise<void> {
  if (!LINK_ID_RE.test(id)) throw new LinkClientError("invalid_id");
  if (!DELETE_TOKEN_RE.test(deleteToken)) {
    throw new LinkClientError("invalid_token");
  }
  const origin = resolveOrigin(options.origin);
  const res = await request(
    `${origin}/api/w/${id}`,
    {
      method: "DELETE",
      headers: {
        "X-Delete-Token": deleteToken,
        Accept: "application/json",
      },
    },
    options,
  );
  if (!res.ok) {
    const apiError = await readApiError(res);
    throw statusError(res, apiError);
  }
  if (res.status !== 204) {
    throw new LinkClientError("invalid_response", { status: res.status });
  }
}
