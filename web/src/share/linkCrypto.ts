import { gzipPayload } from "./buildPayload.ts";
import { DecompressedTooLargeError, gunzipBounded } from "./gunzip.ts";

/** Wire format: version(1) | iv(12) | AES-256-GCM(gzip(JSON)) with a 16-byte tag. */
export const LINK_VERSION = 1;
export const LINK_KEY_BYTES = 32;
export const LINK_IV_BYTES = 12;
export const LINK_GCM_TAG_BYTES = 16;
export const LINK_HEADER_BYTES = 1 + LINK_IV_BYTES;
export const LINK_MIN_BYTES = LINK_HEADER_BYTES + LINK_GCM_TAG_BYTES;

export type LinkCryptoErrorCode =
  | "crypto_unavailable"
  | "invalid_key"
  | "invalid_ciphertext"
  | "unsupported_version"
  | "decrypt_failed"
  | "decompress_failed"
  | "decompressed_too_large"
  | "invalid_json"
  | "encrypt_failed"
  | "serialize_failed";

export const LINK_CRYPTO_ERROR_CODES: readonly LinkCryptoErrorCode[] = [
  "crypto_unavailable",
  "invalid_key",
  "invalid_ciphertext",
  "unsupported_version",
  "decrypt_failed",
  "decompress_failed",
  "decompressed_too_large",
  "invalid_json",
  "encrypt_failed",
  "serialize_failed",
];

export class LinkCryptoError extends Error {
  readonly code: LinkCryptoErrorCode;

  constructor(code: LinkCryptoErrorCode) {
    super(code);
    this.name = "LinkCryptoError";
    this.code = code;
  }
}

export interface EncryptedLink {
  ciphertext: Uint8Array;
  /** Base64url-encoded 256-bit key; only ever placed in the URL fragment. */
  key: string;
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function decodeBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
  if (value.length % 4 === 1) return null;
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (value.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function requireSubtle(): SubtleCrypto {
  const cryptoApi = globalThis.crypto;
  if (
    !cryptoApi ||
    typeof cryptoApi.getRandomValues !== "function" ||
    !cryptoApi.subtle
  ) {
    throw new LinkCryptoError("crypto_unavailable");
  }
  return cryptoApi.subtle;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export async function encryptLinkPayload(
  payload: unknown,
): Promise<EncryptedLink> {
  const subtle = requireSubtle();
  let gzipped: Uint8Array;
  try {
    gzipped = await gzipPayload(payload);
  } catch {
    throw new LinkCryptoError("serialize_failed");
  }
  const keyBytes = randomBytes(LINK_KEY_BYTES);
  const iv = randomBytes(LINK_IV_BYTES);
  const gzipCopy = new Uint8Array(gzipped);
  let cipher: ArrayBuffer;
  try {
    const cryptoKey = await subtle.importKey(
      "raw",
      keyBytes,
      { name: "AES-GCM" },
      false,
      ["encrypt"],
    );
    cipher = await subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, gzipCopy);
  } catch {
    throw new LinkCryptoError("encrypt_failed");
  }
  const body = new Uint8Array(cipher);
  const ciphertext = new Uint8Array(LINK_HEADER_BYTES + body.byteLength);
  ciphertext[0] = LINK_VERSION;
  ciphertext.set(iv, 1);
  ciphertext.set(body, LINK_HEADER_BYTES);
  return { ciphertext, key: encodeBase64Url(keyBytes) };
}

export async function decryptLinkPayload(
  ciphertext: Uint8Array,
  key: string,
): Promise<unknown> {
  const subtle = requireSubtle();
  if (!(ciphertext instanceof Uint8Array)) {
    throw new LinkCryptoError("invalid_ciphertext");
  }
  if (ciphertext.byteLength < LINK_MIN_BYTES) {
    throw new LinkCryptoError("invalid_ciphertext");
  }
  if (ciphertext[0] !== LINK_VERSION) {
    throw new LinkCryptoError("unsupported_version");
  }
  const keyBytes = typeof key === "string" ? decodeBase64Url(key) : null;
  if (keyBytes === null || keyBytes.byteLength !== LINK_KEY_BYTES) {
    throw new LinkCryptoError("invalid_key");
  }
  const iv = new Uint8Array(ciphertext.slice(1, LINK_HEADER_BYTES));
  const body = new Uint8Array(ciphertext.slice(LINK_HEADER_BYTES));
  let plain: ArrayBuffer;
  try {
    const cryptoKey = await subtle.importKey(
      "raw",
      new Uint8Array(keyBytes),
      { name: "AES-GCM" },
      false,
      ["decrypt"],
    );
    plain = await subtle.decrypt({ name: "AES-GCM", iv }, cryptoKey, body);
  } catch {
    throw new LinkCryptoError("decrypt_failed");
  }
  let decompressed: Uint8Array;
  try {
    decompressed = await gunzipBounded(new Uint8Array(plain));
  } catch (error) {
    if (error instanceof DecompressedTooLargeError) {
      throw new LinkCryptoError("decompressed_too_large");
    }
    throw new LinkCryptoError("decompress_failed");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(decompressed);
  } catch {
    throw new LinkCryptoError("invalid_json");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new LinkCryptoError("invalid_json");
  }
}

export const encrypt = encryptLinkPayload;
export const decrypt = decryptLinkPayload;
