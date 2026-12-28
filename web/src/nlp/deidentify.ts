import { createNameScrubber, type NameScrubber } from "../share/scrub.ts";

const EMAIL_RE = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+\.[\p{L}]{2,}/giu;
const URL_RE =
  /https?:\/\/\S+|www\.[^\s]+|\b[a-z0-9-]+\.(?:com|ru|net|org|me|io|xyz|online)\/\S*/giu;
const PHONE_RE = /\+?\d[\d\s().-]{7,}\d/g;
const GEO_RE = /-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}/g;
const MENTION_RE = /@[\p{L}\p{N}_]{2,64}/gu;
const TOKEN_RE = /[\p{L}\p{N}]+/gu;

/**
 * Deterministic local de-identification before any text leaves the device:
 * participant names & declensions -> [участник], @mentions -> [участник],
 * emails -> [почта], links -> [ссылка], phones -> [номер], geo -> [координаты].
 * Emoji and emotional/context words are preserved so NLP remains meaningful.
 */
export function scrubTextForNlp(text: string, scrubber: NameScrubber): string {
  if (text.trim() === "") return "";
  let out = text.replace(EMAIL_RE, " [почта] ");
  out = out.replace(URL_RE, " [ссылка] ");
  out = out.replace(MENTION_RE, " [участник] ");
  out = out.replace(GEO_RE, " [координаты] ");
  out = out.replace(PHONE_RE, " [номер] ");
  out = out.replace(TOKEN_RE, (token) =>
    scrubber.matches(token) ? " [участник] " : token,
  );
  return out.replace(/\s+/g, " ").trim().slice(0, 900);
}

export function makeNlpNameScrubber(
  names: readonly (string | null | undefined)[],
): NameScrubber {
  return createNameScrubber(names);
}
