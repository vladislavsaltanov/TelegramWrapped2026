/** Tracks a word's total count and most frequent surface form. */
export interface WordSurfaceAccumulator {
  count: number;
  surface: string;
  surfaceCount: number;
  others: Map<string, number> | null;
}

export function createWordSurfaceAccumulator(): WordSurfaceAccumulator {
  return { count: 0, surface: "", surfaceCount: 0, others: null };
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Updates count and dominant surface (lexicographically smallest on ties). */
export function addWordSurface(
  acc: WordSurfaceAccumulator,
  surface: string,
): void {
  acc.count += 1;
  if (acc.surface === "") {
    acc.surface = surface;
    acc.surfaceCount = 1;
    return;
  }
  if (acc.others === null) {
    if (surface === acc.surface) {
      acc.surfaceCount += 1;
      return;
    }
    acc.others = new Map([[acc.surface, acc.surfaceCount]]);
  } else if (surface === acc.surface) {
    acc.surfaceCount += 1;
    return;
  }
  const next = (acc.others.get(surface) ?? 0) + 1;
  acc.others.set(surface, next);
  if (
    next > acc.surfaceCount ||
    (next === acc.surfaceCount && compareStrings(surface, acc.surface) < 0)
  ) {
    acc.others.set(acc.surface, acc.surfaceCount);
    acc.others.delete(surface);
    acc.surface = surface;
    acc.surfaceCount = next;
  }
}
