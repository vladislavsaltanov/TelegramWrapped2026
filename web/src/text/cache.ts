import { normalizeWord } from "./normalize.ts";
import { type StemLanguage, stemWord } from "./stemmer.ts";
import { isNormalizedStopWord } from "./stopwords.ts";
import { tiltTokenBits } from "./tiltKeywords.ts";
import { isNumericToken } from "./tokenize.ts";
import { codePointLength } from "./unicode.ts";

export interface WordInfo {
  raw: string;
  norm: string;
  numeric: boolean;
  length: number;
  stop: boolean;
  tiltBits: number;
  stem?: string;
}

const DEFAULT_MAX_ENTRIES = 200_000;

/** Cache for unique words: normalization and stemming computed once per form. */
export class WordCache {
  private readonly normalized = new Map<string, WordInfo>();
  private readonly stems = new Map<string, string>();
  private readonly maxEntries: number;

  constructor(maxEntries = DEFAULT_MAX_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  get size(): number {
    return this.normalized.size;
  }

  get(raw: string): WordInfo {
    let info = this.normalized.get(raw);
    if (info === undefined) {
      const norm = normalizeWord(raw);
      info = {
        raw,
        norm,
        numeric: isNumericToken(norm),
        length: codePointLength(norm),
        stop: isNormalizedStopWord(norm),
        tiltBits: tiltTokenBits(norm),
      };
      if (this.normalized.size >= this.maxEntries) this.normalized.clear();
      this.normalized.set(raw, info);
    }
    return info;
  }

  stemOf(info: WordInfo): string {
    if (info.stem === undefined) info.stem = this.stem(info.norm);
    return info.stem;
  }

  stem(norm: string, lang?: StemLanguage): string {
    const cacheKey = lang === undefined ? norm : `${lang}:${norm}`;
    let stemmed = this.stems.get(cacheKey);
    if (stemmed === undefined) {
      stemmed = stemWord(norm, lang);
      if (this.stems.size >= this.maxEntries) this.stems.clear();
      this.stems.set(cacheKey, stemmed);
    }
    return stemmed;
  }

  clear(): void {
    this.normalized.clear();
    this.stems.clear();
  }
}
