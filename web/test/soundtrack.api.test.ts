import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CONFIG_FLAGS,
  type FetchLike,
  fetchConfig,
  fetchTrack,
  isPlayablePreviewUrl,
  isTrackId,
  MAX_SEARCH_ITEMS,
  MAX_SEARCH_QUERY_LENGTH,
  normalizeSearchQuery,
  parseConfigFlags,
  parseSearchItem,
  parseSearchResponse,
  parseTrackResponse,
  SoundtrackApiError,
  searchTracks,
} from "../src/soundtrack/index.ts";

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

const validConfig = { soundtrack: true, serverNlp: false, links: true };
const validItem = {
  id: "123",
  title: "Track",
  artist: "Artist",
  preview: "https://cdn.example/123.mp3",
};

describe("manual JSON validators", () => {
  it("accepts valid config, search and track payloads", () => {
    expect(parseConfigFlags(validConfig)).toEqual(validConfig);
    expect(parseSearchResponse({ items: [validItem] })).toEqual({
      items: [validItem],
    });
    expect(
      parseSearchResponse({ items: [{ ...validItem, version: "Live" }] }),
    ).toEqual({ items: [{ ...validItem, version: "Live" }] });
    expect(
      parseSearchResponse({ items: [{ ...validItem, version: "" }] }),
    ).toEqual({ items: [validItem] });
    expect(
      parseTrackResponse({
        ...validItem,
        preview: null,
        version: "Instrumental",
      }),
    ).toEqual({ ...validItem, preview: null, version: "Instrumental" });
    expect(parseTrackResponse({ ...validItem, version: null })).toEqual(
      validItem,
    );
    expect(parseTrackResponse({ ...validItem, preview: null })).toEqual({
      ...validItem,
      preview: null,
    });
    expect(parseSearchResponse({ items: [] })).toEqual({ items: [] });
  });

  it("rejects malformed config flags", () => {
    expect(parseConfigFlags(null)).toBeNull();
    expect(parseConfigFlags([])).toBeNull();
    expect(parseConfigFlags({ soundtrack: true })).toBeNull();
    expect(parseConfigFlags({ ...validConfig, extra: true })).toBeNull();
    expect(parseConfigFlags({ ...validConfig, soundtrack: "true" })).toBeNull();
    expect(DEFAULT_CONFIG_FLAGS.soundtrack).toBe(false);
  });

  it("rejects malformed search responses", () => {
    expect(parseSearchItem({ ...validItem, id: "abc" })).toBeNull();
    expect(parseSearchItem({ ...validItem, id: "" })).toBeNull();
    expect(parseSearchItem({ ...validItem, title: 42 })).toBeNull();
    expect(
      parseSearchItem({ ...validItem, title: "x".repeat(257) }),
    ).toBeNull();
    expect(parseSearchItem({ ...validItem, preview: null })).toBeNull();
    expect(parseSearchItem({ ...validItem, extra: 1 })).toBeNull();
    expect(parseSearchItem({ ...validItem, version: 7 })).toBeNull();
    expect(
      parseSearchItem({ ...validItem, version: "x".repeat(129) }),
    ).toBeNull();
    expect(parseTrackResponse({ ...validItem, version: 7 })).toBeNull();
    expect(parseSearchResponse({ items: "nope" })).toBeNull();
    expect(parseSearchResponse({ items: [validItem], extra: true })).toBeNull();
    expect(
      parseSearchResponse({
        items: Array.from({ length: MAX_SEARCH_ITEMS + 1 }, () => validItem),
      }),
    ).toBeNull();
    expect(
      parseSearchResponse({ items: [validItem, { ...validItem, id: "x" }] }),
    ).toBeNull();
  });

  it("rejects malformed track responses", () => {
    expect(
      parseTrackResponse({ ...validItem, preview: "x".repeat(2049) }),
    ).toBeNull();
    expect(parseTrackResponse({ ...validItem, preview: 7 })).toBeNull();
    expect(parseTrackResponse({ ...validItem, extra: false })).toBeNull();
    expect(parseTrackResponse({ ...validItem, id: "-1" })).toBeNull();
  });

  it("validates ids and playable preview URLs", () => {
    expect(isTrackId("12345")).toBe(true);
    expect(isTrackId("")).toBe(false);
    expect(isTrackId("12a")).toBe(false);
    expect(isTrackId(12)).toBe(false);
    expect(isPlayablePreviewUrl("https://cdn.example/a.mp3")).toBe(true);
    expect(isPlayablePreviewUrl("http://cdn.example/a.mp3")).toBe(false);
    expect(isPlayablePreviewUrl("javascript:alert(1)")).toBe(false);
    expect(isPlayablePreviewUrl("")).toBe(false);
    expect(isPlayablePreviewUrl(null)).toBe(false);
  });

  it("normalizes search queries", () => {
    expect(normalizeSearchQuery("  lo fi  ")).toBe("lo fi");
    expect(normalizeSearchQuery("   ")).toBeNull();
    expect(
      normalizeSearchQuery("x".repeat(MAX_SEARCH_QUERY_LENGTH + 1)),
    ).toBeNull();
  });
});

describe("API client", () => {
  it("fetches config with cache disabled", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchMock: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return jsonResponse(validConfig);
    };
    const flags = await fetchConfig({ fetch: fetchMock });
    expect(flags).toEqual(validConfig);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("/api/config");
    expect(calls[0]?.init?.cache).toBe("no-store");
  });

  it("searches with an encoded trimmed query", async () => {
    const urls: string[] = [];
    const fetchMock: FetchLike = async (url) => {
      urls.push(url);
      return jsonResponse({ items: [validItem] });
    };
    const result = await searchTracks("  lo fi  ", { fetch: fetchMock });
    expect(result.items).toEqual([validItem]);
    expect(urls).toEqual(["/api/search?q=lo%20fi"]);
  });

  it("fetches a fresh track and rejects mismatched ids", async () => {
    const urls: string[] = [];
    const fetchMock: FetchLike = async (url) => {
      urls.push(url);
      return jsonResponse({ ...validItem, preview: null });
    };
    const track = await fetchTrack("123", { fetch: fetchMock });
    expect(track.preview).toBeNull();
    expect(urls).toEqual(["/api/track/123"]);

    const mismatch: FetchLike = async () =>
      jsonResponse({ ...validItem, id: "999" });
    await expect(fetchTrack("123", { fetch: mismatch })).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("does not call fetch for invalid query or id", async () => {
    const fetchMock = vi.fn<FetchLike>();
    await expect(
      searchTracks("   ", { fetch: fetchMock }),
    ).rejects.toMatchObject({ code: "invalid_query" });
    await expect(
      searchTracks("x".repeat(101), { fetch: fetchMock }),
    ).rejects.toMatchObject({ code: "invalid_query" });
    await expect(fetchTrack("abc", { fetch: fetchMock })).rejects.toMatchObject(
      { code: "invalid_track" },
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps HTTP errors and invalid JSON to typed errors", async () => {
    const disabled: FetchLike = async () =>
      jsonResponse({ error: "soundtrack_disabled" }, 503);
    await expect(fetchConfig({ fetch: disabled })).rejects.toMatchObject({
      code: "disabled",
      status: 503,
    });

    const limited: FetchLike = async () =>
      jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "7" });
    const limitedError = await searchTracks("a", { fetch: limited }).catch(
      (error: unknown) => error,
    );
    expect(limitedError).toBeInstanceOf(SoundtrackApiError);
    expect(limitedError).toMatchObject({
      code: "rate_limited",
      status: 429,
      retryAfterSeconds: 7,
    });

    const missing: FetchLike = async () =>
      jsonResponse({ error: "not_found" }, 404);
    await expect(fetchTrack("1", { fetch: missing })).rejects.toMatchObject({
      code: "not_found",
    });

    const serverError: FetchLike = async () =>
      jsonResponse({ error: "boom" }, 500);
    await expect(fetchConfig({ fetch: serverError })).rejects.toMatchObject({
      code: "http",
      status: 500,
    });

    const badJson: FetchLike = async () =>
      new Response("not json", { status: 200 });
    await expect(fetchConfig({ fetch: badJson })).rejects.toMatchObject({
      code: "invalid_response",
    });

    const badShape: FetchLike = async () =>
      jsonResponse({ ...validConfig, links: "yes" });
    await expect(fetchConfig({ fetch: badShape })).rejects.toMatchObject({
      code: "invalid_response",
    });

    const network: FetchLike = async () => {
      throw new TypeError("offline");
    };
    await expect(fetchConfig({ fetch: network })).rejects.toMatchObject({
      code: "network",
    });
  });
});
