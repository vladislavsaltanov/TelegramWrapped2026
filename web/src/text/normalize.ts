/** Collapse runs of 3+ identical characters to two ("аааа" -> "аа"). */
export function collapseStretched(text: string): string {
  let hasRun = false;
  for (let index = 2; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (
      code === text.charCodeAt(index - 1) &&
      code === text.charCodeAt(index - 2)
    ) {
      hasRun = true;
      break;
    }
  }
  if (!hasRun) return text;
  let result = "";
  let index = 0;
  while (index < text.length) {
    const ch = text[index] ?? "";
    let run = 1;
    while (index + run < text.length && text[index + run] === ch) run += 1;
    result += run >= 3 ? ch + ch : text.slice(index, index + run);
    index += run;
  }
  return result;
}

/** Lowercase, ё -> е, collapse stretched letters. */
export function normalizeWord(raw: string): string {
  const lower = raw.toLowerCase();
  let hasYo = false;
  for (let index = 0; index < lower.length; index += 1) {
    if (lower.charCodeAt(index) === 0x451) {
      hasYo = true;
      break;
    }
  }
  const withE = hasYo ? lower.replace(/ё/g, "е") : lower;
  return collapseStretched(withE);
}
