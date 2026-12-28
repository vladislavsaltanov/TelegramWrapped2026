import { describe, expect, it } from "vitest";
import {
  activeGlSlotCount,
  MAX_LIVE_GL_CONTEXTS,
  releaseGlSlot,
  tryAcquireGlSlot,
} from "../src/ui/effects/glBudget.ts";
import {
  computeLoopPhase,
  hexToRgbNormalized,
  normalizeAngle,
  resolveGrainPalette,
} from "../src/ui/effects/knowns/grainGradientUtils.ts";
import { RB_EFFECT_LOADERS } from "../src/ui/effects/loaders.ts";
import { NeonSign } from "../src/ui/effects/NeonSign.tsx";
import { RbMount } from "../src/ui/effects/RbMount.tsx";
import { cubicBezier } from "../src/ui/effects/rb/motionShim.ts";

function collectNodes(
  node: unknown,
  out: { type?: unknown; props?: Record<string, unknown> }[] = [],
) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, out);
    return out;
  }
  const vnode = node as { type?: unknown; props?: Record<string, unknown> };
  out.push(vnode);
  if (vnode.props && "children" in vnode.props)
    collectNodes(vnode.props.children, out);
  return out;
}

describe("glBudget — WebGL context budget", () => {
  it("caps concurrent WebGL slots and releases them cleanly", () => {
    const tokens = Array.from({ length: MAX_LIVE_GL_CONTEXTS + 3 }, () =>
      Symbol("test"),
    );
    for (const t of tokens) releaseGlSlot(t);
    expect(activeGlSlotCount()).toBe(0);

    const granted: symbol[] = [];
    for (const t of tokens) {
      if (tryAcquireGlSlot(t)) granted.push(t);
    }
    expect(granted.length).toBe(MAX_LIVE_GL_CONTEXTS);
    expect(activeGlSlotCount()).toBe(MAX_LIVE_GL_CONTEXTS);

    // Re-acquiring with an already held token is idempotent (no double count).
    const first = granted[0];
    expect(first).toBeDefined();
    if (first) {
      expect(tryAcquireGlSlot(first)).toBe(true);
      expect(activeGlSlotCount()).toBe(MAX_LIVE_GL_CONTEXTS);
      releaseGlSlot(first);
      releaseGlSlot(first);
      expect(activeGlSlotCount()).toBe(MAX_LIVE_GL_CONTEXTS - 1);
    }

    for (const t of tokens) releaseGlSlot(t);
    expect(activeGlSlotCount()).toBe(0);
  });
});

describe("Knowns grainGradientUtils — palette & loop math", () => {
  it("parses 3-digit and 6-digit hex colors and handles invalid input safely", () => {
    const [r3, g3, b3] = hexToRgbNormalized("#F4B");
    expect(r3).toBeCloseTo(1, 5);
    expect(g3).toBeCloseTo(0x44 / 255, 5);
    expect(b3).toBeCloseTo(0xbb / 255, 5);

    const [r6, g6, b6] = hexToRgbNormalized("f4b860");
    expect(r6).toBeCloseTo(0xf4 / 255, 5);
    expect(g6).toBeCloseTo(0xb8 / 255, 5);
    expect(b6).toBeCloseTo(0x60 / 255, 5);

    expect(hexToRgbNormalized("not-a-color", [0.1, 0.2, 0.3])).toEqual([
      0.1, 0.2, 0.3,
    ]);
    expect(hexToRgbNormalized("")).toEqual([0, 0, 0]);
  });

  it("resolves custom 4-color palette overrides with finite RGB tuples", () => {
    const pal = resolveGrainPalette("velvet", [
      "#141210",
      "#26211C",
      "#E8765B",
      "#F4B860",
    ]);
    expect(pal.hex).toEqual(["#141210", "#26211C", "#E8765B", "#F4B860"]);
    for (const rgb of pal.rgb) {
      expect(rgb).toHaveLength(3);
      for (const channel of rgb) {
        expect(Number.isFinite(channel)).toBe(true);
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(1);
      }
    }
  });

  it("wraps loop phase seamlessly and normalizes angles", () => {
    const a = computeLoopPhase(0, 12);
    const b = computeLoopPhase(12, 12);
    expect(a.phase).toBeCloseTo(0, 6);
    expect(b.phase).toBeCloseTo(0, 6);
    const mid = computeLoopPhase(6, 12);
    expect(mid.progress).toBeCloseTo(0.5, 6);
    expect(normalizeAngle(-90).degrees).toBe(270);
    expect(normalizeAngle(720).degrees).toBe(0);
  });
});

describe("motionShim & effect registries", () => {
  it("cubicBezier endpoints and monotonicity", () => {
    const ease = cubicBezier(0.16, 1, 0.3, 1);
    expect(ease(0)).toBeCloseTo(0, 5);
    expect(ease(1)).toBeCloseTo(1, 5);
    expect(ease(0.3)).toBeGreaterThan(0.5);
  });

  it("every RB_EFFECT_LOADERS entry is a dynamic loader function", () => {
    expect(Object.keys(RB_EFFECT_LOADERS).sort()).toEqual(
      [
        "countUp",
        "curvedLoop",
        "gradientAscii",
        "grainGradient",
        "heatwave",
        "holoCard",
        "lightTunnel",
        "lineSpiral",
      ].sort(),
    );
    for (const load of Object.values(RB_EFFECT_LOADERS)) {
      expect(typeof load).toBe("function");
    }
  });
});

describe("Hook-free VNode contracts for SlideDom", () => {
  it("RbMount can be called synchronously without hooks and emits JSON config", () => {
    const vnode = RbMount({
      effect: "grainGradient",
      props: {
        preset: "dusk",
        colors: ["#141210", "#26211C", "#E8765B", "#F4B860"],
        paused: false,
      },
      decorative: true,
    });
    expect(vnode.type).toBe("div");
    expect(vnode.props["data-rb-effect"]).toBe("grainGradient");
    expect(vnode.props["aria-hidden"]).toBe(true);
    const cfg = JSON.parse(String(vnode.props["data-rb-config"])) as {
      props: { preset: string };
      needsGlSlot: boolean;
    };
    expect(cfg.props.preset).toBe("dusk");
    expect(cfg.needsGlSlot).toBe(true);
    expect(typeof vnode.props.ref).toBe("function");
  });

  it("NeonSign is hook-free, contains text tubes and no runtime <style> tags", () => {
    const vnode = NeonSign({ id: "s03:clock", text: "03:00" });
    const all = collectNodes(vnode);
    expect(all.some((n) => n.type === "style")).toBe(false);
    expect(
      all.some((n) => n.type === "text" && n.props?.children === "03:00"),
    ).toBe(true);
    const svg = all.find((n) => n.type === "svg");
    expect(svg?.props?.["aria-label"]).toBe("03:00");
  });
});
