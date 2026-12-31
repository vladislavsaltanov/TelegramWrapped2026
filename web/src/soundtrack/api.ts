import type {
  ConfigFlags,
  SearchItem,
  SearchResponse,
  TrackResponse,
} from "@tgwrapped/contracts";

export const MAX_SEARCH_QUERY_LENGTH = 100;
export const MAX_SEARCH_ITEMS = 25;
export const MAX_TEXT_LENGTH = 256;
export const MAX_VERSION_LENGTH = 128;
export const MAX_PREVIEW_URL_LENGTH = 2048;
export const MAX_TRACK_ID_LENGTH = 64;

export const DEFAULT_CONFIG_FLAGS: ConfigFlags = {
  soundtrack: false,
  serverNlp: false,
  links: false,
};

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface SoundtrackApiOptions {
  fetch?: FetchLike | undefined;
  signal?: AbortSignal | undefined;
}

export type SoundtrackApiErrorCode =
  | "aborted"
  | "disabled"
  | "http"
  | "invalid_query"
  | "invalid_response"
  | "invalid_track"
  | "network"
  | "not_found"
  | "rate_limited";

export class SoundtrackApiError extends Error {
  readonly code: SoundtrackApiErrorCode;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(
    code: SoundtrackApiErrorCode,
    status: number | null = null,
    retryAfterSeconds: number | null = null,
  ) {
    super(code);
    this.name = "SoundtrackApiError";
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof SoundtrackApiError) return error.code === "aborted";
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  record: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  const present = Object.keys(record);
  return (
    present.length === keys.length &&
    keys.every((key) => Object.hasOwn(record, key))
  );
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

export function isTrackId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_TRACK_ID_LENGTH &&
    /^[0-9]+$/.test(value)
  );
}

export function isPlayablePreviewUrl(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_PREVIEW_URL_LENGTH
  ) {
    return false;
  }
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export function parseConfigFlags(value: unknown): ConfigFlags | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["soundtrack", "serverNlp", "links"])
  ) {
    return null;
  }
  const { soundtrack, serverNlp, links } = value;
  if (
    typeof soundtrack !== "boolean" ||
    typeof serverNlp !== "boolean" ||
    typeof links !== "boolean"
  ) {
    return null;
  }
  return { soundtrack, serverNlp, links };
}

function isVersionField(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_VERSION_LENGTH;
}

export function parseSearchItem(value: unknown): SearchItem | null {
  if (
    !isRecord(value) ||
    !Object.keys(value).every(
      (key) =>
        key === "id" ||
        key === "title" ||
        key === "artist" ||
        key === "preview" ||
        key === "version",
    )
  ) {
    return null;
  }
  const { id, title, artist, preview, version } = value;
  if (
    !isTrackId(id) ||
    !isBoundedString(title, MAX_TEXT_LENGTH) ||
    !isBoundedString(artist, MAX_TEXT_LENGTH) ||
    !isBoundedString(preview, MAX_PREVIEW_URL_LENGTH)
  ) {
    return null;
  }
  if (version !== undefined && !isVersionField(version)) return null;
  return {
    id,
    title,
    artist,
    preview,
    ...(version !== undefined && version !== "" ? { version } : {}),
  };
}

export function parseSearchResponse(value: unknown): SearchResponse | null {
  if (!isRecord(value) || !hasOnlyKeys(value, ["items"])) return null;
  const { items } = value;
  if (!Array.isArray(items) || items.length > MAX_SEARCH_ITEMS) return null;
  const parsed: SearchItem[] = [];
  for (const raw of items) {
    const item = parseSearchItem(raw);
    if (item === null) return null;
    parsed.push(item);
  }
  return { items: parsed };
}

export function parseTrackResponse(value: unknown): TrackResponse | null {
  if (
    !isRecord(value) ||
    !Object.keys(value).every(
      (key) =>
        key === "id" ||
        key === "title" ||
        key === "artist" ||
        key === "preview" ||
        key === "version",
    )
  ) {
    return null;
  }
  const { id, title, artist, preview, version } = value;
  if (
    !isTrackId(id) ||
    !isBoundedString(title, MAX_TEXT_LENGTH) ||
    !isBoundedString(artist, MAX_TEXT_LENGTH)
  ) {
    return null;
  }
  if (preview !== null && !isBoundedString(preview, MAX_PREVIEW_URL_LENGTH)) {
    return null;
  }
  if (version !== undefined && version !== null && !isVersionField(version)) {
    return null;
  }
  return {
    id,
    title,
    artist,
    preview,
    ...(typeof version === "string" && version !== "" ? { version } : {}),
  };
}

export function normalizeSearchQuery(query: string): string | null {
  if (typeof query !== "string") return null;
  const trimmed = query.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SEARCH_QUERY_LENGTH) {
    return null;
  }
  return trimmed;
}

function parseRetryAfter(header: string | null): number | null {
  if (header === null) return null;
  const trimmed = header.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const seconds = Number(trimmed);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

const defaultFetch: FetchLike = (input, init) => fetch(input, init);

async function requestJson<T>(
  path: string,
  options: SoundtrackApiOptions | undefined,
  validate: (value: unknown) => T | null,
): Promise<T> {
  const fetchImpl = options?.fetch ?? defaultFetch;
  const init: RequestInit = {
    method: "GET",
    cache: "no-store",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  };
  if (options?.signal) init.signal = options.signal;

  let response: Response;
  try {
    response = await fetchImpl(path, init);
  } catch (error) {
    if (isAbortError(error)) throw new SoundtrackApiError("aborted");
    throw new SoundtrackApiError("network");
  }

  if (!response.ok) {
    if (response.status === 503) {
      throw new SoundtrackApiError("disabled", 503);
    }
    if (response.status === 429) {
      throw new SoundtrackApiError(
        "rate_limited",
        429,
        parseRetryAfter(response.headers?.get("Retry-After") ?? null),
      );
    }
    if (response.status === 404) {
      throw new SoundtrackApiError("not_found", 404);
    }
    throw new SoundtrackApiError("http", response.status);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new SoundtrackApiError("invalid_response", response.status);
  }
  const parsed = validate(body);
  if (parsed === null) {
    throw new SoundtrackApiError("invalid_response", response.status);
  }
  return parsed;
}

export function fetchConfig(
  options?: SoundtrackApiOptions,
): Promise<ConfigFlags> {
  return requestJson("/api/config", options, parseConfigFlags);
}

export function searchTracks(
  query: string,
  options?: SoundtrackApiOptions,
): Promise<SearchResponse> {
  const normalized = normalizeSearchQuery(query);
  if (normalized === null) {
    return Promise.reject(new SoundtrackApiError("invalid_query"));
  }
  return requestJson(
    `/api/search?q=${encodeURIComponent(normalized)}`,
    options,
    parseSearchResponse,
  );
}

export async function fetchTrack(
  id: string,
  options?: SoundtrackApiOptions,
): Promise<TrackResponse> {
  if (!isTrackId(id)) throw new SoundtrackApiError("invalid_track");
  const track = await requestJson(
    `/api/track/${encodeURIComponent(id)}`,
    options,
    parseTrackResponse,
  );
  if (track.id !== id) throw new SoundtrackApiError("invalid_response");
  return track;
}
