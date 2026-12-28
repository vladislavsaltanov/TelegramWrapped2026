import { createNameScrubber, type NameScrubber } from "../share/scrub.ts";

const EMAIL_RE =
  /[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})*\.[\p{L}]{2,63}/giu;
const URL_SCHEME_RE = /https?:\/\/\S+|www\.[^\s]+/giu;
const BARE_DOMAIN_SPLIT_RE = /([\s,;!"'()[\]{}«»—–]+)/u;
const DOMAIN_TAIL_START_RE = /[:/?#]/u;
const DOMAIN_TLDS = new Set([
  "com",
  "ru",
  "net",
  "org",
  "me",
  "io",
  "xyz",
  "online",
  "app",
  "dev",
  "tv",
  "gg",
  "ai",
  "co",
  "by",
  "kz",
  "su",
  "info",
  "biz",
  "pro",
  "club",
  "site",
  "link",
  "live",
  "store",
  "shop",
  "blog",
  "cloud",
  "cc",
  "uk",
  "de",
  "fr",
  "it",
  "es",
  "pl",
  "nl",
  "be",
  "ch",
  "at",
  "se",
  "no",
  "fi",
  "dk",
  "cz",
  "ua",
  "am",
  "ge",
  "kg",
  "uz",
  "tj",
  "li",
  "re",
  "one",
  "plus",
  "media",
  "agency",
  "design",
  "gift",
  "gifts",
  "ovh",
  "post",
  "run",
  "рф",
]);
const PHONE_RE = /\+?\d[\d\s().-]{7,}\d/g;
const GEO_RE = /-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}/g;
const MENTION_RE = /@[\p{L}\p{N}_]{2,64}/gu;
const TOKEN_RE = /[\p{L}\p{N}]+/gu;

function isAlnumCode(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 1040 && code <= 1103)
  );
}

function isLabelCharCode(code: number): boolean {
  return code === 45 || isAlnumCode(code);
}

function isValidHostLabel(label: string): boolean {
  const len = label.length;
  if (len < 1 || len > 63) return false;
  if (!isAlnumCode(label.charCodeAt(0))) return false;
  if (!isAlnumCode(label.charCodeAt(len - 1))) return false;
  for (let i = 1; i < len - 1; i += 1) {
    if (!isLabelCharCode(label.charCodeAt(i))) return false;
  }
  return true;
}

/**
 * Validates a bare-domain token (domain + optional port/path/query) in plain code
 * with exact TLD set lookup. Linear-time only: no nested regex quantifiers, so
 * untrusted chat text cannot trigger catastrophic regex backtracking.
 */
function redactBareDomainToken(token: string): string {
  if (token.startsWith("@")) return token;
  const firstDot = token.indexOf(".");
  if (firstDot <= 0) return token;

  const tailStart = token.search(DOMAIN_TAIL_START_RE);
  const hostRaw = tailStart === -1 ? token : token.slice(0, tailStart);
  const tail = tailStart === -1 ? "" : token.slice(tailStart);

  let hostEnd = hostRaw.length;
  while (hostEnd > 0 && hostRaw.charCodeAt(hostEnd - 1) === 46) hostEnd -= 1;
  const host = hostRaw.slice(0, hostEnd);
  const trailingDots = hostRaw.slice(hostEnd);
  if (host.length < 3 || host.length > 253) return token;

  const labels = host.split(".");
  if (labels.length < 2 || labels.length > 32) return token;
  for (const label of labels) {
    if (!isValidHostLabel(label)) return token;
  }
  const tld = (labels[labels.length - 1] ?? "").toLowerCase();
  const tldOk =
    DOMAIN_TLDS.has(tld) ||
    (tld.startsWith("xn--") && tld.length >= 5 && tld.length <= 63);
  if (!tldOk) return token;

  if (tail.length > 0) {
    const c0 = tail.charCodeAt(0);
    const startsPathOrQuery = c0 === 47 || c0 === 63 || c0 === 35; // '/', '?', '#'
    if (!startsPathOrQuery) {
      if (c0 !== 58) return token; // ':'
      let pos = 1;
      while (
        pos < tail.length &&
        tail.charCodeAt(pos) >= 48 &&
        tail.charCodeAt(pos) <= 57
      ) {
        pos += 1;
      }
      if (pos === 1) return token;
      if (pos < tail.length) {
        const restCode = tail.charCodeAt(pos);
        if (restCode !== 47 && restCode !== 63 && restCode !== 35) {
          return token;
        }
      }
    }
  }

  return ` [ссылка] ${trailingDots}`;
}

function redactBareDomainTokens(text: string): string {
  const parts = text.split(BARE_DOMAIN_SPLIT_RE);
  for (let i = 0; i < parts.length; i += 2) {
    const token = parts[i];
    if (token !== undefined) parts[i] = redactBareDomainToken(token);
  }
  return parts.join("");
}

/**
 * Deterministic local de-identification before any text leaves the device:
 * participant names & declensions -> [участник], @mentions -> [участник],
 * emails -> [почта], links -> [ссылка], phones -> [номер], geo -> [координаты].
 * Emoji and emotional/context words are preserved so NLP remains meaningful.
 */
export function scrubTextForNlp(text: string, scrubber: NameScrubber): string {
  if (text.trim() === "") return "";
  let out = text.replace(EMAIL_RE, " [почта] ");
  out = out.replace(URL_SCHEME_RE, " [ссылка] ");
  out = redactBareDomainTokens(out);
  out = out.replace(MENTION_RE, " [участник] ");
  out = out.replace(GEO_RE, " [координаты] ");
  out = out.replace(PHONE_RE, " [номер] ");
  out = out.replace(TOKEN_RE, (token) =>
    scrubber.matches(token) ? " [участник] " : token,
  );
  return out
    .replace(/\s+([,.!?;:])/gu, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);
}

export function makeNlpNameScrubber(
  names: readonly (string | null | undefined)[],
): NameScrubber {
  return createNameScrubber(names);
}
