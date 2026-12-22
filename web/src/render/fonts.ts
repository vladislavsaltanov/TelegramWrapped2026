export const FONT_FAMILY = "Onest";

const WEIGHTS = [400, 500, 600, 700, 800];
const SAMPLE = "Проверка 2026";

export async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  await Promise.all(
    WEIGHTS.map((weight) =>
      document.fonts.load(`${weight} 32px "${FONT_FAMILY}"`, SAMPLE),
    ),
  );
  await document.fonts.ready;
}
