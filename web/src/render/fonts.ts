export const FONT_FAMILY = "Onest";
export const DISPLAY_FONT_FAMILY = "Unbounded";
export const PRESSURE_FONT_FAMILY = "Roboto Flex";

const WEIGHTS = [400, 500, 600, 700, 800];
const SAMPLE = "Проверка 2026";

export async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  await Promise.all([
    ...WEIGHTS.map((weight) =>
      document.fonts.load(`${weight} 32px "${FONT_FAMILY}"`, SAMPLE),
    ),
    ...[400, 600, 700, 800].map((weight) =>
      document.fonts.load(`${weight} 32px "${DISPLAY_FONT_FAMILY}"`, SAMPLE),
    ),
    document.fonts.load(`600 32px "${PRESSURE_FONT_FAMILY}"`, SAMPLE),
  ]);
  await document.fonts.ready;
}
