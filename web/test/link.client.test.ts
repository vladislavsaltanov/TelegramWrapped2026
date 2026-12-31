import type { Deck, LinkPayload } from "@tgwrapped/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDemoDeck } from "../src/demo/index.ts";
import { buildLinkPayload, MAX_LINK_BYTES } from "../src/share/buildPayload.ts";
import {
  createLink,
  deleteLink,
  fetchLink,
  LinkClientError,
  validateLinkPayload,
} from "../src/share/linkClient.ts";
import {
  decryptLinkPayload,
  encryptLinkPayload,
} from "../src/share/linkCrypto.ts";

const ID = "0123456789abcdef0123456789abcdef";
const TOKEN = "A".repeat(43);
const ORIGIN = "https://wrapped.test";
const EXPIRES = "2026-12-30T12:00:00Z";

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function samplePayload(): LinkPayload {
  return {
    version: 1,
    year: 2026,
    chatKind: "group",
    chatTitle: "Синтетический чат",
    period: { from: "2026-01-01", to: "2026-12-31" },
    privacy: { hideNames: false, hideQuotes: true, hideDates: false },
    participants: [{ id: "p1", name: "Аня", msgCount: 10 }],
    slides: [
      {
        id: "s01",
        kind: "prologue",
        title: "Пролог",
        data: {
          msgCount: 10,
          activeDays: 5,
          participantCount: 1,
          firstMessage: null,
          balance: null,
        },
      },
    ],
    tracks: [{ id: "1", title: "Трек", artist: "Артист" }],
  };
}

function sampleDeck(): Deck {
  return {
    version: 1,
    mode: "group",
    year: 2026,
    chatTitle: "Синтетический чат",
    period: { from: "2026-01-01", to: "2026-12-31" },
    privacy: { hideNames: false, hideQuotes: true, hideDates: false },
    participants: [{ id: "p1", name: "Аня", msgCount: 10 }],
    chapters: [],
    segments: [
      {
        id: "s01",
        index: 0,
        durationSec: 30,
        slides: [
          {
            id: "s01",
            kind: "prologue",
            title: "Пролог",
            data: {
              msgCount: 10,
              activeDays: 5,
              participantCount: 1,
              firstMessage: null,
              balance: null,
            },
          },
        ],
      },
    ],
    tracks: [{ id: "1", title: "Трек", artist: "Артист" }],
  };
}

function jsonResponse(
  value: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function installFetch(
  handler: (url: string, init: RequestInit | undefined) => Promise<Response>,
) {
  const mock = vi.fn<FetchLike>(async (input, init) =>
    handler(String(input), init),
  );
  vi.stubGlobal("fetch", mock);
  return mock;
}

function firstCall(mock: ReturnType<typeof installFetch>) {
  const call = mock.mock.calls[0];
  if (!call) throw new Error("fetch was not called");
  return { url: String(call[0]), init: call[1] };
}

function bodyBytes(body: RequestInit["body"]): Uint8Array {
  if (body instanceof Uint8Array) return new Uint8Array(body);
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body)) {
    return new Uint8Array(
      new Uint8Array(body.buffer, body.byteOffset, body.byteLength),
    );
  }
  throw new Error("unexpected request body");
}

function headersText(init: RequestInit | undefined): string {
  const headers = new Headers(init?.headers);
  return Array.from(headers.entries()).flat().join(" ");
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function spyConsole() {
  return (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createLink", () => {
  it("posts raw ciphertext and returns a fragment-only key URL", async () => {
    const spies = spyConsole();
    const mock = installFetch(async () =>
      jsonResponse({ id: ID, deleteToken: TOKEN, expiresAt: EXPIRES }),
    );
    const payload = samplePayload();
    const result = await createLink(payload, { origin: `${ORIGIN}/` });

    expect(result.id).toBe(ID);
    expect(result.deleteToken).toBe(TOKEN);
    expect(result.expiresAt).toBe(EXPIRES);
    const parsedUrl = new URL(result.url);
    expect(parsedUrl.origin).toBe(ORIGIN);
    expect(parsedUrl.pathname).toBe(`/w/${ID}`);
    const key = parsedUrl.hash.slice(1);
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const { url, init } = firstCall(mock);
    expect(url).toBe(`${ORIGIN}/api/w`);
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("omit");
    expect(init?.referrerPolicy).toBe("no-referrer");
    expect(init?.cache).toBe("no-store");
    const headers = new Headers(init?.headers);
    expect(headers.get("content-type")).toBe("application/octet-stream");
    expect(headers.get("accept")).toBe("application/json");
    expect(url).not.toContain(key);
    expect(headersText(init)).not.toContain(key);
    expect(init?.body).toBeInstanceOf(Uint8Array);
    const body = bodyBytes(init?.body);
    expect(body[0]).toBe(1);
    await expect(decryptLinkPayload(body, key)).resolves.toEqual(payload);
    expect(spies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });

  it("builds and encrypts a Deck when given one", async () => {
    const mock = installFetch(async () =>
      jsonResponse({ id: ID, deleteToken: TOKEN, expiresAt: EXPIRES }),
    );
    const privacy = { hideNames: true, hideQuotes: true, hideDates: false };
    const result = await createLink(sampleDeck(), {
      origin: ORIGIN,
      privacy,
    });
    const key = new URL(result.url).hash.slice(1);
    const body = bodyBytes(firstCall(mock).init?.body);
    const decrypted = await decryptLinkPayload(body, key);
    expect(validateLinkPayload(decrypted)).not.toBeNull();
    const payload = decrypted as LinkPayload;
    expect(payload.privacy.hideNames).toBe(true);
    expect(payload.chatTitle).toBeNull();
    expect(
      payload.participants.every((participant) => participant.name === null),
    ).toBe(true);
  });

  it("maps HTTP and response errors to typed errors", async () => {
    const limited = installFetch(async () =>
      jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "42" }),
    );
    const rateError = await createLink(samplePayload(), {
      origin: ORIGIN,
    }).catch((error: unknown) => error);
    expect(rateError).toBeInstanceOf(LinkClientError);
    expect(rateError).toMatchObject({
      code: "rate_limited",
      status: 429,
      retryAfter: 42,
      apiError: "rate_limited",
    });
    expect(limited).toHaveBeenCalledTimes(1);

    installFetch(async () => jsonResponse({ error: "links_disabled" }, 503));
    await expect(
      createLink(samplePayload(), { origin: ORIGIN }),
    ).rejects.toMatchObject({
      code: "unavailable",
      status: 503,
      apiError: "links_disabled",
    });

    installFetch(
      async () => new Response("<html>too big</html>", { status: 413 }),
    );
    await expect(
      createLink(samplePayload(), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "too_large", status: 413, apiError: null });

    installFetch(async () => jsonResponse({ error: "boom" }, 500));
    await expect(
      createLink(samplePayload(), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "server_error", status: 500 });

    installFetch(async () => new Response("not json", { status: 200 }));
    await expect(
      createLink(samplePayload(), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "invalid_response" });

    installFetch(async () =>
      jsonResponse({
        id: ID,
        deleteToken: TOKEN,
        expiresAt: EXPIRES,
        extra: 1,
      }),
    );
    await expect(
      createLink(samplePayload(), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "invalid_response" });

    installFetch(async () =>
      jsonResponse({ id: "not-hex", deleteToken: TOKEN, expiresAt: EXPIRES }),
    );
    await expect(
      createLink(samplePayload(), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("maps network failures, timeouts and external aborts", async () => {
    installFetch(async () => {
      throw new TypeError("offline");
    });
    await expect(
      createLink(samplePayload(), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "network" });

    installFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    await expect(
      createLink(samplePayload(), { origin: ORIGIN, timeoutMs: 5 }),
    ).rejects.toMatchObject({ code: "timeout" });

    const mock = installFetch(async () =>
      jsonResponse({ id: ID, deleteToken: TOKEN, expiresAt: EXPIRES }),
    );
    const controller = new AbortController();
    controller.abort();
    await expect(
      createLink(samplePayload(), {
        origin: ORIGIN,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(mock).not.toHaveBeenCalled();
  });
});

describe("fetchLink", () => {
  it("gets ciphertext, decrypts and validates the payload", async () => {
    const spies = spyConsole();
    const payload = samplePayload();
    const encrypted = await encryptLinkPayload(payload);
    const mock = installFetch(
      async () =>
        new Response(new Uint8Array(encrypted.ciphertext), {
          status: 200,
          headers: { "Content-Type": "application/octet-stream" },
        }),
    );
    const result = await fetchLink(ID, encrypted.key, { origin: ORIGIN });
    expect(result).toEqual(payload);
    const { url, init } = firstCall(mock);
    expect(url).toBe(`${ORIGIN}/api/w/${ID}`);
    expect(init?.method).toBe("GET");
    expect(init?.credentials).toBe("omit");
    expect(init?.referrerPolicy).toBe("no-referrer");
    expect(init?.cache).toBe("no-store");
    expect(init?.body).toBeUndefined();
    expect(url).not.toContain(encrypted.key);
    expect(headersText(init)).not.toContain(encrypted.key);
    expect(new Headers(init?.headers).get("accept")).toBe(
      "application/octet-stream",
    );
    expect(spies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });

  it("maps HTTP errors and invalid responses", async () => {
    installFetch(async () => jsonResponse({ error: "not_found" }, 404));
    await expect(
      fetchLink(ID, "a".repeat(43), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "not_found", status: 404 });

    installFetch(async () => jsonResponse({ error: "disabled" }, 503));
    await expect(
      fetchLink(ID, "a".repeat(43), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "unavailable", status: 503 });

    installFetch(async () =>
      jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "7" }),
    );
    await expect(
      fetchLink(ID, "a".repeat(43), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "rate_limited", retryAfter: 7 });

    installFetch(async () => jsonResponse({ error: "forbidden" }, 403));
    await expect(
      fetchLink(ID, "a".repeat(43), { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "forbidden", status: 403 });

    const mock = installFetch(async () => new Response(null, { status: 200 }));
    await expect(fetchLink("bad", "a".repeat(43))).rejects.toMatchObject({
      code: "invalid_id",
    });
    expect(mock).not.toHaveBeenCalled();
  });

  it("rejects tampered ciphertext, wrong key, malformed payload and oversized body", async () => {
    const encrypted = await encryptLinkPayload(samplePayload());
    const tampered = new Uint8Array(encrypted.ciphertext);
    const last = tampered.length - 1;
    tampered[last] = (tampered[last] ?? 0) ^ 0x01;
    installFetch(async () => new Response(tampered, { status: 200 }));
    await expect(
      fetchLink(ID, encrypted.key, { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "decrypt_failed" });

    installFetch(
      async () =>
        new Response(new Uint8Array(encrypted.ciphertext), { status: 200 }),
    );
    await expect(
      fetchLink(ID, (await encryptLinkPayload(samplePayload())).key, {
        origin: ORIGIN,
      }),
    ).rejects.toMatchObject({ code: "decrypt_failed" });

    const malformed = await encryptLinkPayload({ version: 1, slides: [] });
    installFetch(
      async () =>
        new Response(new Uint8Array(malformed.ciphertext), { status: 200 }),
    );
    await expect(
      fetchLink(ID, malformed.key, { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "invalid_payload" });

    installFetch(
      async () =>
        new Response(new Uint8Array(MAX_LINK_BYTES + 1), { status: 200 }),
    );
    await expect(
      fetchLink(ID, encrypted.key, { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "too_large" });

    installFetch(async () => {
      throw new TypeError("offline");
    });
    await expect(
      fetchLink(ID, encrypted.key, { origin: ORIGIN }),
    ).rejects.toMatchObject({ code: "network" });
  });
});

describe("deleteLink", () => {
  it("sends the delete token only in the X-Delete-Token header", async () => {
    const spies = spyConsole();
    const mock = installFetch(async () => new Response(null, { status: 204 }));
    await expect(
      deleteLink(ID, TOKEN, { origin: ORIGIN }),
    ).resolves.toBeUndefined();
    const { url, init } = firstCall(mock);
    expect(url).toBe(`${ORIGIN}/api/w/${ID}`);
    expect(url).not.toContain(TOKEN);
    expect(init?.method).toBe("DELETE");
    expect(init?.credentials).toBe("omit");
    expect(init?.referrerPolicy).toBe("no-referrer");
    expect(init?.cache).toBe("no-store");
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).get("x-delete-token")).toBe(TOKEN);
    expect(spies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });

  it("validates id/token and maps errors", async () => {
    const mock = installFetch(async () => new Response(null, { status: 204 }));
    await expect(deleteLink("bad", TOKEN)).rejects.toMatchObject({
      code: "invalid_id",
    });
    await expect(deleteLink(ID, "short")).rejects.toMatchObject({
      code: "invalid_token",
    });
    expect(mock).not.toHaveBeenCalled();

    installFetch(async () => jsonResponse({ error: "not_found" }, 404));
    await expect(
      deleteLink(ID, TOKEN, { origin: ORIGIN }),
    ).rejects.toMatchObject({
      code: "not_found",
      status: 404,
    });

    installFetch(async () => jsonResponse({ error: "forbidden" }, 403));
    await expect(
      deleteLink(ID, TOKEN, { origin: ORIGIN }),
    ).rejects.toMatchObject({
      code: "forbidden",
    });

    installFetch(async () => jsonResponse({ error: "disabled" }, 503));
    await expect(
      deleteLink(ID, TOKEN, { origin: ORIGIN }),
    ).rejects.toMatchObject({
      code: "unavailable",
    });

    installFetch(async () => new Response(null, { status: 200 }));
    await expect(
      deleteLink(ID, TOKEN, { origin: ORIGIN }),
    ).rejects.toMatchObject({
      code: "invalid_response",
    });
  });
});

describe("validateLinkPayload", () => {
  it("accepts payloads built from the demo deck, including privacy modes", () => {
    const deck = buildDemoDeck();
    const payload = buildLinkPayload(deck);
    expect(validateLinkPayload(payload)).toEqual(payload);
    const hidden = buildLinkPayload(deck, {
      hideNames: true,
      hideQuotes: true,
      hideDates: true,
    });
    expect(validateLinkPayload(hidden)).not.toBeNull();
  });

  it("rejects malformed top-level shapes", () => {
    expect(validateLinkPayload(null)).toBeNull();
    expect(validateLinkPayload([])).toBeNull();
    expect(validateLinkPayload("payload")).toBeNull();

    const mutate = (
      fn: (payload: Record<string, unknown>) => void,
    ): unknown => {
      const payload = clone(samplePayload()) as unknown as Record<
        string,
        unknown
      >;
      fn(payload);
      return payload;
    };

    expect(validateLinkPayload(mutate((p) => (p.version = 2)))).toBeNull();
    expect(validateLinkPayload(mutate((p) => (p.year = 1999)))).toBeNull();
    expect(
      validateLinkPayload(mutate((p) => (p.chatKind = "unknown"))),
    ).toBeNull();
    expect(validateLinkPayload(mutate((p) => (p.chatTitle = 42)))).toBeNull();
    expect(validateLinkPayload(mutate((p) => delete p.period))).toBeNull();
    expect(validateLinkPayload(mutate((p) => (p.extra = true)))).toBeNull();
    expect(
      validateLinkPayload(
        mutate(
          (p) => ((p.period as Record<string, unknown>).from = "2026-13-01"),
        ),
      ),
    ).toBeNull();
    expect(
      validateLinkPayload(
        mutate((p) => {
          (p.privacy as Record<string, unknown>).hideQuotes = "yes";
        }),
      ),
    ).toBeNull();
    expect(
      validateLinkPayload(
        mutate((p) => ((p.participants as unknown[])[0] = { id: "x" })),
      ),
    ).toBeNull();
    expect(
      validateLinkPayload(
        mutate((p) => {
          p.tracks = Array.from({ length: 11 }, (_, index) => ({
            id: String(index + 1),
            title: "Трек",
            artist: "Артист",
          }));
        }),
      ),
    ).toBeNull();
    expect(
      validateLinkPayload(
        mutate((p) => {
          (p.tracks as Array<Record<string, unknown>>)[0] = {
            id: "1",
            title: "Трек",
            artist: "Артист",
            preview: "https://example.invalid/a.mp3",
          };
        }),
      ),
    ).toBeNull();
  });

  it("rejects bad slide shapes and hideNames/hideDates invariants", () => {
    const mutate = (
      fn: (payload: Record<string, unknown>) => void,
    ): unknown => {
      const payload = clone(samplePayload()) as unknown as Record<
        string,
        unknown
      >;
      fn(payload);
      return payload;
    };

    expect(
      validateLinkPayload(
        mutate((p) => {
          const slide = (p.slides as Array<Record<string, unknown>>)[0];
          if (slide) slide.kind = "unknown";
        }),
      ),
    ).toBeNull();

    expect(
      validateLinkPayload(
        mutate((p) => {
          const slide = (p.slides as Array<Record<string, unknown>>)[0];
          if (slide) {
            (slide.data as Record<string, unknown>).msgCount = -1;
          }
        }),
      ),
    ).toBeNull();

    expect(
      validateLinkPayload(
        mutate((p) => {
          const slide = (p.slides as Array<Record<string, unknown>>)[0];
          if (slide) slide.extra = true;
        }),
      ),
    ).toBeNull();

    const riddleSlide = {
      id: "s02",
      kind: "riddle",
      title: "Загадка",
      data: {
        riddle: "crownWord",
        question: "Кто?",
        options: [
          { id: "p1", label: "Аня" },
          { id: "p2", label: "Борис" },
        ],
        correctOptionId: "p1",
        reveal: "Ответ",
        detail: { count: 2 },
        revealAfterSec: 15,
      },
    };
    expect(
      validateLinkPayload(
        mutate((p) => {
          p.slides = [riddleSlide];
        }),
      ),
    ).not.toBeNull();

    expect(
      validateLinkPayload(
        mutate((p) => {
          p.chatKind = "dm";
          p.slides = [
            {
              ...riddleSlide,
              data: {
                ...riddleSlide.data,
                options: [
                  ...riddleSlide.data.options,
                  { id: "p3", label: "Вера" },
                ],
              },
            },
          ];
        }),
      ),
    ).toBeNull();

    expect(
      validateLinkPayload(
        mutate((p) => {
          p.privacy = { hideNames: true, hideQuotes: true, hideDates: false };
        }),
      ),
    ).toBeNull();

    expect(
      validateLinkPayload(
        mutate((p) => {
          p.privacy = { hideNames: true, hideQuotes: true, hideDates: false };
          p.chatTitle = null;
          (p.participants as Array<Record<string, unknown>>)[0] = {
            id: "p1",
            name: null,
            msgCount: 10,
          };
        }),
      ),
    ).not.toBeNull();

    expect(
      validateLinkPayload(
        mutate((p) => {
          p.privacy = { hideNames: true, hideQuotes: true, hideDates: false };
          p.chatTitle = null;
          (p.participants as Array<Record<string, unknown>>)[0] = {
            id: "p1",
            name: "Аня",
            msgCount: 10,
          };
        }),
      ),
    ).toBeNull();

    expect(
      validateLinkPayload(
        mutate((p) => {
          p.privacy = { hideNames: true, hideQuotes: true, hideDates: false };
          p.chatTitle = null;
          (p.participants as Array<Record<string, unknown>>)[0] = {
            id: "p1",
            name: null,
            msgCount: 10,
          };
          p.slides = [riddleSlide];
        }),
      ),
    ).toBeNull();

    expect(
      validateLinkPayload(
        mutate((p) => {
          p.privacy = { hideNames: false, hideQuotes: true, hideDates: true };
        }),
      ),
    ).toBeNull();

    expect(
      validateLinkPayload(
        mutate((p) => {
          p.privacy = { hideNames: false, hideQuotes: true, hideDates: true };
          p.period = { from: "2026-01", to: "2026-12" };
        }),
      ),
    ).not.toBeNull();
  });

  it("normalizes large real-chat born/died lists, long tokens, and float tilt drift in buildLinkPayload", () => {
    const deck = buildDemoDeck();
    const wordsSlide = deck.segments
      .flatMap((s) => s.slides)
      .find((s) => s.kind === "words");
    if (wordsSlide?.kind !== "words") {
      throw new Error("expected words slide");
    }
    wordsSlide.data.born = Array.from({ length: 120 }, (_, i) => ({
      w: `${"слово".repeat(16)}_${i}`,
      c: 200 - i,
    }));
    wordsSlide.data.died = Array.from({ length: 95 }, (_, i) => ({
      w: `старое_${i}`,
      c: 150 - i,
    }));
    wordsSlide.data.tilt = {
      code: "friendly",
      label: "Дружеское",
      share: 1.0000000000000002,
      signs: ["смех"],
      confidenceNote: "примерно, по поведению в чате",
      shares: { friendly: 1.0000000000000002, work: 0 },
    };

    const payload = buildLinkPayload(deck);
    const validated = validateLinkPayload(JSON.parse(JSON.stringify(payload)));
    expect(validated).not.toBeNull();
    const outWords = validated?.slides.find((s) => s.kind === "words");
    expect(outWords?.kind).toBe("words");
    if (outWords?.kind === "words") {
      expect(outWords.data.born).toHaveLength(50);
      expect(outWords.data.died).toHaveLength(50);
      expect(outWords.data.born[0]?.w.length).toBeLessThanOrEqual(64);
      expect(outWords.data.tilt?.share).toBe(1);
    }
  });
});
