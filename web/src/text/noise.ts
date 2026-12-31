/**
 * Noise filtering for word statistics: links, domains, e-mail addresses and
 * @mentions must never reach "words of the year", and laughter bursts
 * ("ахахаха", "хахахах", "лол") are not meaningful top words either.
 */

const TLDS = new Set([
  "com",
  "ru",
  "org",
  "net",
  "io",
  "me",
  "tv",
  "co",
  "info",
  "biz",
  "app",
  "dev",
  "site",
  "online",
  "store",
  "shop",
  "pro",
  "club",
  "xyz",
  "ai",
  "gg",
  "su",
  "link",
  "click",
  "live",
  "media",
  "news",
  "space",
  "tech",
  "cloud",
  "digital",
  "world",
  "today",
  "life",
  "top",
  "vip",
  "fun",
  "art",
  "blog",
  "page",
  "chat",
  "social",
  "network",
  "group",
  "team",
  "work",
  "studio",
  "design",
  "games",
  "video",
  "music",
  "photo",
  "pics",
  "pub",
  "bar",
  "cafe",
  "рф",
  "рус",
  "укр",
  "by",
  "kz",
  "ua",
  "de",
  "fr",
  "uk",
  "us",
  "ca",
  "it",
  "es",
  "pl",
  "tr",
  "in",
  "cn",
  "jp",
  "br",
  "nl",
  "eu",
  "be",
  "to",
  "cc",
  "ws",
  "gl",
  "ly",
]);

// Fast pre-check: most messages contain no links/mentions at all.
const NOISE_HINT_RE =
  /(?:https?:\/\/|www\.|@[a-z0-9_а-яё]|[a-z0-9а-яё-]+\.(?:com|ru|org|net|io|me|tv|co|info|biz|app|dev|site|online|store|shop|pro|club|xyz|ai|gg|su|link|click|live|media|news|space|tech|cloud|digital|world|today|life|top|vip|fun|art|blog|page|chat|social|network|group|team|work|studio|design|games|video|music|photo|pics|pub|bar|cafe|рф|рус|укр|by|kz|ua|de|fr|uk|us|ca|it|es|pl|tr|in|cn|jp|br|nl|eu|be|to|cc|ws|gl|ly)(?:[/:?#\s.,!?;:)"'»]|$))/iu;

const URL_CHUNK_RE = /^(?:https?:\/\/|www\.)\S+$/iu;
const EMAIL_CHUNK_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u;
const DOMAIN_CHUNK_RE =
  /^(?:[a-z0-9а-яё-]+\.)+([a-zа-яё]{2,})(?:[/:?#]\S*)?$/iu;
const MENTION_CHUNK_RE = /^@[a-z0-9_а-яё]{2,}$/iu;

function isNoiseChunk(chunk: string): boolean {
  const core = chunk
    .replace(/^[("'«»[\]{}<>]+/u, "")
    .replace(/[)"'»\],.!?;:]+$/u, "");
  if (core === "") return false;
  if (
    URL_CHUNK_RE.test(core) ||
    EMAIL_CHUNK_RE.test(core) ||
    MENTION_CHUNK_RE.test(core)
  ) {
    return true;
  }
  const match = DOMAIN_CHUNK_RE.exec(core);
  if (match) {
    const tld = (match[1] ?? "").toLowerCase();
    if (TLDS.has(tld)) return true;
  }
  return false;
}

/**
 * Removes link/domain/e-mail/@mention chunks from text before tokenization.
 * Returns the original string untouched when nothing looks like noise.
 */
export function stripWordNoise(text: string): string {
  if (!NOISE_HINT_RE.test(text)) return text;
  let changed = false;
  const cleaned = text.replace(/\S+/gu, (chunk) => {
    if (isNoiseChunk(chunk)) {
      changed = true;
      return " ";
    }
    return chunk;
  });
  return changed ? cleaned : text;
}

const LAUGHTER_WORDS = new Set([
  "лол",
  "лолл",
  "лолл",
  "кек",
  "кекв",
  "рофл",
  "ржу",
  "ржунимагу",
  "ахаха",
  "ахахах",
  "хаха",
  "хахаха",
  "хех",
  "хых",
  "пхах",
  "пхаха",
  "ыыы",
  "ыыыы",
  "ааа",
  "аааа",
  "ооо",
  "ммм",
  "эмм",
  "эээ",
]);

const LAUGHTER_X_RE = /^[пк]?[аеиоуы]*х(?:[аеиоуы]*х)+[аеиоуы]*$/u;
const LAUGHTER_GA_RE = /^бу?гага(?:га)*$/u;
const SINGLE_REPEAT_RE = /^(.)\1{2,}$/u;

/** True for laughter bursts like "ахахаха", "хахахах", "лол", "ыыы". */
export function isLaughterWord(normalized: string): boolean {
  const word = normalized.toLowerCase().replace(/ё/g, "е");
  if (word.length < 3) return false;
  if (LAUGHTER_WORDS.has(word)) return true;
  if (LAUGHTER_X_RE.test(word)) return true;
  if (LAUGHTER_GA_RE.test(word)) return true;
  if (SINGLE_REPEAT_RE.test(word)) return true;
  return false;
}
