import { decodeBase64Url, encodeBase64Url } from "../share/linkCrypto.ts";

const AES_BITS = 256;
const IV_BYTES = 12;
const GCM_TAG_BITS = 128;
const TOKEN_RE = /^[A-Za-z0-9_-]{1,256}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Generates a non-extractable AES-256-GCM session key held only in tab memory.
 * Never written to IndexedDB, localStorage, URLs, headers, or network.
 */
export async function generateSessionAuthorKey(): Promise<CryptoKey> {
  return globalThis.crypto.subtle.generateKey(
    { name: "AES-GCM", length: AES_BITS },
    false,
    ["encrypt", "decrypt"],
  );
}

function aadBytes(aad: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(encoder.encode(aad));
}

/**
 * Encrypts local participant id into opaque `author` token.
 * AAD binds ciphertext to `${batchId}:${i}` so reordering or swapping results
 * between items/batches fails authentication on the sender's side.
 */
export async function encryptAuthorToken(
  key: CryptoKey,
  participantId: string,
  aad: string,
): Promise<string> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = new Uint8Array(encoder.encode(participantId));
  const cipher = await globalThis.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: aadBytes(aad),
      tagLength: GCM_TAG_BITS,
    },
    key,
    plain,
  );
  const combined = new Uint8Array(IV_BYTES + cipher.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipher), IV_BYTES);
  return encodeBase64Url(combined);
}

/** Decrypts `author` token; returns null on any auth/format failure (never throws). */
export async function decryptAuthorToken(
  key: CryptoKey,
  token: string | undefined,
  aad: string,
): Promise<string | null> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return null;
  const raw = decodeBase64Url(token);
  if (raw === null || raw.byteLength < IV_BYTES + 16) return null;
  const bytes = new Uint8Array(raw);
  const iv = bytes.slice(0, IV_BYTES);
  const data = bytes.slice(IV_BYTES);
  try {
    const plain = await globalThis.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: aadBytes(aad),
        tagLength: GCM_TAG_BITS,
      },
      key,
      data,
    );
    const text = decoder.decode(plain);
    return text.length > 0 && text.length <= 64 ? text : null;
  } catch {
    return null;
  }
}
