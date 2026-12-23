import type { LinkPayload } from "@tgwrapped/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gzipPayload } from "../src/share/buildPayload.ts";
import {
  decodeBase64Url,
  decryptLinkPayload,
  encodeBase64Url,
  encryptLinkPayload,
  LINK_CRYPTO_ERROR_CODES,
  LINK_KEY_BYTES,
  LINK_MIN_BYTES,
  LINK_VERSION,
  LinkCryptoError,
} from "../src/share/linkCrypto.ts";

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

async function gzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes);
  const stream = new Blob([copy.buffer])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function encryptRaw(
  compressed: Uint8Array,
): Promise<{ ciphertext: Uint8Array; key: string }> {
  const keyBytes = crypto.getRandomValues(new Uint8Array(LINK_KEY_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      cryptoKey,
      new Uint8Array(compressed),
    ),
  );
  const ciphertext = new Uint8Array(1 + 12 + encrypted.byteLength);
  ciphertext[0] = LINK_VERSION;
  ciphertext.set(iv, 1);
  ciphertext.set(encrypted, 13);
  return { ciphertext, key: encodeBase64Url(keyBytes) };
}

async function expectCryptoError(
  promise: Promise<unknown>,
  code: string,
): Promise<LinkCryptoError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(LinkCryptoError);
  const cryptoError = caught as LinkCryptoError;
  expect(cryptoError.code).toBe(code);
  expect(cryptoError.message).toBe(code);
  return cryptoError;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("base64url helpers", () => {
  it("round-trips arbitrary bytes without padding or unsafe characters", () => {
    const bytes = new Uint8Array(256);
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = index;
    }
    const encoded = encodeBase64Url(bytes);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(encoded).not.toContain("=");
    expect(decodeBase64Url(encoded)).toEqual(bytes);
  });

  it("rejects invalid base64url input", () => {
    expect(decodeBase64Url("a+b")).toBeNull();
    expect(decodeBase64Url("a/b")).toBeNull();
    expect(decodeBase64Url("a=")).toBeNull();
    expect(decodeBase64Url("A")).toBeNull();
    expect(decodeBase64Url("!!!!")).toBeNull();
  });
});

describe("link crypto", () => {
  it("round-trips a LinkPayload with the version|iv|ciphertext wire format", async () => {
    const payload = samplePayload();
    const { ciphertext, key } = await encryptLinkPayload(payload);
    expect(LINK_MIN_BYTES).toBe(29);
    expect(ciphertext).toBeInstanceOf(Uint8Array);
    expect(ciphertext[0]).toBe(LINK_VERSION);
    expect(ciphertext.byteLength).toBeGreaterThanOrEqual(LINK_MIN_BYTES);
    const keyBytes = decodeBase64Url(key);
    expect(keyBytes?.byteLength).toBe(32);
    const gzipped = await gzipPayload(payload);
    expect(ciphertext.byteLength).toBe(gzipped.byteLength + 29);
    await expect(decryptLinkPayload(ciphertext, key)).resolves.toEqual(payload);
  });

  it("uses a fresh random key and IV for every encryption", async () => {
    const payload = samplePayload();
    const first = await encryptLinkPayload(payload);
    const second = await encryptLinkPayload(payload);
    expect(first.key).not.toBe(second.key);
    expect(Array.from(first.ciphertext)).not.toEqual(
      Array.from(second.ciphertext),
    );
  });

  it("rejects tampered ciphertext, tampered IV and wrong key", async () => {
    const { ciphertext, key } = await encryptLinkPayload(samplePayload());
    const tamperedBody = new Uint8Array(ciphertext);
    const last = tamperedBody.length - 1;
    tamperedBody[last] = (tamperedBody[last] ?? 0) ^ 0x01;
    await expectCryptoError(
      decryptLinkPayload(tamperedBody, key),
      "decrypt_failed",
    );

    const tamperedIv = new Uint8Array(ciphertext);
    tamperedIv[1] = (tamperedIv[1] ?? 0) ^ 0x01;
    await expectCryptoError(
      decryptLinkPayload(tamperedIv, key),
      "decrypt_failed",
    );

    const other = await encryptLinkPayload(samplePayload());
    const error = await expectCryptoError(
      decryptLinkPayload(ciphertext, other.key),
      "decrypt_failed",
    );
    expect(error.message).not.toContain(key);
    expect(error.message).not.toContain(other.key);
  });

  it("rejects unsupported version and truncated ciphertext", async () => {
    const { ciphertext, key } = await encryptLinkPayload(samplePayload());
    const wrongVersion = new Uint8Array(ciphertext);
    wrongVersion[0] = 2;
    await expectCryptoError(
      decryptLinkPayload(wrongVersion, key),
      "unsupported_version",
    );
    await expectCryptoError(
      decryptLinkPayload(ciphertext.slice(0, LINK_MIN_BYTES - 1), key),
      "invalid_ciphertext",
    );
    await expectCryptoError(
      decryptLinkPayload(new Uint8Array(0), key),
      "invalid_ciphertext",
    );
  });

  it("rejects malformed keys", async () => {
    const { ciphertext } = await encryptLinkPayload(samplePayload());
    await expectCryptoError(
      decryptLinkPayload(ciphertext, encodeBase64Url(new Uint8Array(31))),
      "invalid_key",
    );
    await expectCryptoError(
      decryptLinkPayload(ciphertext, "not base64url!"),
      "invalid_key",
    );
  });

  it("rejects invalid gzip, invalid JSON and a gzip bomb", async () => {
    const notGzip = await encryptRaw(
      new TextEncoder().encode("definitely not gzip"),
    );
    await expectCryptoError(
      decryptLinkPayload(notGzip.ciphertext, notGzip.key),
      "decompress_failed",
    );

    const badJson = await encryptRaw(
      await gzipBytes(new TextEncoder().encode("{not json")),
    );
    await expectCryptoError(
      decryptLinkPayload(badJson.ciphertext, badJson.key),
      "invalid_json",
    );

    const bombBytes = new Uint8Array(8 * 1024 * 1024);
    const bombGzip = await gzipBytes(bombBytes);
    expect(bombGzip.byteLength).toBeLessThan(64 * 1024);
    const bomb = await encryptRaw(bombGzip);
    await expectCryptoError(
      decryptLinkPayload(bomb.ciphertext, bomb.key),
      "decompressed_too_large",
    );
  });

  it("returns a typed error when Web Crypto is unavailable", async () => {
    vi.stubGlobal("crypto", {});
    await expectCryptoError(
      encryptLinkPayload(samplePayload()),
      "crypto_unavailable",
    );
    await expectCryptoError(
      decryptLinkPayload(new Uint8Array(LINK_MIN_BYTES), "a".repeat(43)),
      "crypto_unavailable",
    );
  });

  it("exports the typed error code list", () => {
    expect(LINK_CRYPTO_ERROR_CODES).toContain("crypto_unavailable");
    expect(LINK_CRYPTO_ERROR_CODES).toContain("decompressed_too_large");
  });
});
