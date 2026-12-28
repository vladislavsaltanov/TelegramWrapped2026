export const FONT_FAMILY = "Onest";
export const DISPLAY_FONT_FAMILY = "Rubik";

const ONEST_WEIGHTS = [400, 500, 600, 700, 800];
const SAMPLE = "Проверка 2026 ЖдБЩЮ";

export async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  await Promise.all([
    ...ONEST_WEIGHTS.map((weight) =>
      document.fonts.load(`${weight} 32px "Onest"`, SAMPLE),
    ),
    document.fonts.load('800 64px "Rubik"', SAMPLE),
    document.fonts.load('italic 800 64px "Rubik"', SAMPLE),
    document.fonts.load('600 48px "Oswald"', SAMPLE),
    document.fonts.load('700 48px "Oswald"', SAMPLE),
  ]);
  await document.fonts.ready;
}
