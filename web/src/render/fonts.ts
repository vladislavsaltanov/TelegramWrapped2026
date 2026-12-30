export const FONT_FAMILY = "Onest";
export const FONT_DISPLAY = "Unbounded";
export const FONT_CONDENSED = "Sofia Sans Extra Condensed";

const BODY_WEIGHTS = [400, 500, 600, 700, 800];
const DISPLAY_WEIGHTS = [400, 600, 700, 800, 900];
const CONDENSED_WEIGHTS = [600, 700, 800, 900];
const SAMPLE = "Проверка Wrapped 2026";

export async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  const loads = [
    ...BODY_WEIGHTS.map((weight) =>
      document.fonts.load(`${weight} 32px "${FONT_FAMILY}"`, SAMPLE),
    ),
    ...DISPLAY_WEIGHTS.map((weight) =>
      document.fonts.load(`${weight} 48px "${FONT_DISPLAY}"`, SAMPLE),
    ),
    ...CONDENSED_WEIGHTS.map((weight) =>
      document.fonts.load(`${weight} 48px "${FONT_CONDENSED}"`, SAMPLE),
    ),
  ];
  await Promise.allSettled(loads);
  await document.fonts.ready;
}
