// @ts-expect-error web tsconfig intentionally has no Node types
import { readFileSync, statSync } from "node:fs";
// @ts-expect-error web tsconfig intentionally has no Node types
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { accentsForSlide } from "../src/ui/deck/SlideDom.tsx";
import { transitionForSlide } from "../src/ui/theme.ts";

function readText(relative: string): string {
  return readFileSync(
    fileURLToPath(new URL(relative, import.meta.url)),
    "utf8",
  );
}

describe("design system tokens and assets", () => {
  it("keeps at most two accents per slide and differentiates neighbours", () => {
    let previous = "";
    for (let index = 0; index < 20; index += 1) {
      const [a, b] = accentsForSlide(index);
      expect(a).toMatch(/^#[0-9A-F]{6}$/i);
      expect(b).toMatch(/^#[0-9A-F]{6}$/i);
      const key = `${a}|${b}`;
      expect(key).not.toBe(previous);
      previous = key;
    }
  });

  it("self-hosts Cyrillic fonts with licenses and declares all three families", () => {
    const css = readText("../public/fonts/fonts.css");
    expect(css).toContain('font-family: "Unbounded"');
    expect(css).toContain('font-family: "Roboto Flex"');
    expect(css).toContain('font-family: "Onest"');
    expect(css).toContain("unbounded-cyrillic.woff2");
    expect(css).toContain("roboto-flex-cyrillic.woff2");
    expect(css).not.toContain("fonts.googleapis.com");
    for (const file of [
      "../public/fonts/unbounded-cyrillic.woff2",
      "../public/fonts/roboto-flex-cyrillic.woff2",
      "../public/fonts/OFL-Unbounded.txt",
      "../public/fonts/OFL-RobotoFlex.txt",
    ]) {
      expect(
        statSync(fileURLToPath(new URL(file, import.meta.url))).size,
      ).toBeGreaterThan(1000);
    }
  });

  it("cycles four slide transitions so neighbours differ", () => {
    const transitions = ["wipe", "rise", "zoom", "circle"] as const;
    for (let index = 0; index < 20; index += 1) {
      expect(transitionForSlide(index)).toBe(transitions[index % 4]);
      expect(transitionForSlide(index)).not.toBe(transitionForSlide(index + 1));
    }
    expect(transitionForSlide(0)).toBe(transitionForSlide(-4));
  });

  it("records the adapted React Bits license in NOTICE.md", () => {
    const notice = readText("../../NOTICE.md");
    expect(notice).toContain("React Bits");
    expect(notice).toContain("MIT + Commons Clause License Condition v1.0");
    expect(notice).toContain("David Haz");
    expect(notice.toLowerCase()).toContain("commons clause restriction");
    expect(notice.toLowerCase()).toContain("you do not sell, sublicense");
  });
});
