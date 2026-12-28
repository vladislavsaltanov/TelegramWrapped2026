/**
 * Trigram-Jaccard smart merge in the style of ChatMap (`smart-merge.ts`).
 * Words of length >= 6 are greedily merged into more frequent canonical roots
 * when trigram Jaccard >= 0.5, with production guards for large exports:
 * - posting-list cap (a trigram seen in > postingCap roots is not used as an index key),
 * - minimum shared trigrams (`minSharedTrigrams`, default 2),
 * - wall-clock time budget (`timeLimitMs`, best effort).
 */

export interface SmartMergeOptions {
  minLength?: number;
  jaccard?: number;
  minSharedTrigrams?: number;
  postingCap?: number;
  timeLimitMs?: number;
  now?: () => number;
}

export interface SmartMergeResult {
  /** canonical word -> canonical root it merged into (or itself). */
  rootByWord: Map<string, string>;
  mergedCount: number;
  skippedForTime: boolean;
}

function trigramsOf(word: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i <= word.length - 3; i += 1) {
    out.add(word.slice(i, i + 3));
  }
  return out;
}

export function smartMergeCanons(
  freq: ReadonlyMap<string, number>,
  options: SmartMergeOptions = {},
): SmartMergeResult {
  const minLength = options.minLength ?? 6;
  const threshold = options.jaccard ?? 0.5;
  const minShared = Math.max(1, options.minSharedTrigrams ?? 2);
  const postingCap = Math.max(1, options.postingCap ?? 300);
  const timeLimitMs = options.timeLimitMs ?? 1200;
  const now = options.now ?? Date.now;

  const rootByWord = new Map<string, string>();
  const sorted = [...freq.keys()].sort((a, b) => {
    const fa = freq.get(a) ?? 0;
    const fb = freq.get(b) ?? 0;
    return fb - fa || (a < b ? -1 : a > b ? 1 : 0);
  });

  const trigramToRoots = new Map<string, string[]>();
  const rootTrigrams = new Map<string, Set<string>>();
  const startedAt = now();
  let checked = 0;
  let skippedForTime = false;
  let mergedCount = 0;

  for (const word of sorted) {
    rootByWord.set(word, word);
    if (word.length < minLength) continue;
    // Check budget periodically to avoid calling Date.now on every short word.
    if (
      (checked & 63) === 0 &&
      timeLimitMs >= 0 &&
      now() - startedAt > timeLimitMs
    ) {
      skippedForTime = true;
      break;
    }
    checked += 1;

    const trigrams = trigramsOf(word);
    if (trigrams.size === 0) continue;

    const candidateCounts = new Map<string, number>();
    for (const tri of trigrams) {
      const roots = trigramToRoots.get(tri);
      if (!roots || roots.length > postingCap) continue;
      for (const root of roots) {
        candidateCounts.set(root, (candidateCounts.get(root) ?? 0) + 1);
      }
    }

    let bestRoot: string | null = null;
    let maxJaccard = 0;
    for (const [root, shared] of candidateCounts) {
      if (shared < minShared) continue;
      const rootTri = rootTrigrams.get(root);
      if (!rootTri) continue;
      const union = trigrams.size + rootTri.size - shared;
      const jaccard = union > 0 ? shared / union : 0;
      if (jaccard >= threshold && jaccard > maxJaccard) {
        maxJaccard = jaccard;
        bestRoot = root;
      }
    }

    if (bestRoot !== null) {
      rootByWord.set(word, bestRoot);
      mergedCount += 1;
      continue;
    }

    rootTrigrams.set(word, trigrams);
    for (const tri of trigrams) {
      let list = trigramToRoots.get(tri);
      if (!list) {
        list = [];
        trigramToRoots.set(tri, list);
      }
      // Do not grow lists past cap+1 (cap+1 marks "over cap, skip" for future lookups).
      if (list.length <= postingCap) list.push(word);
    }
  }

  return { rootByWord, mergedCount, skippedForTime };
}
