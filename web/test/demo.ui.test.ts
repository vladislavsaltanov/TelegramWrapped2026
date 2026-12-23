import type { ComponentChildren, VNode } from "preact";
import { describe, expect, it, vi } from "vitest";
import { EXPORT_STEPS, SAVED_MESSAGES_HINT } from "../src/demo/index.ts";
import {
  DemoLanding,
  demoTexts,
  ExportSteps,
  PhoneOpenOnComputer,
  PhoneOpenOnComputerView,
} from "../src/ui/demo/index.ts";

function walk(node: ComponentChildren, visit: (vnode: VNode) => void): void {
  if (node === null || node === undefined || typeof node === "boolean") return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (typeof node !== "object") return;
  const vnode = node as VNode;
  visit(vnode);
  const props = vnode.props as { children?: ComponentChildren };
  walk(props.children, visit);
}

function textOf(node: ComponentChildren): string {
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }
  if (
    typeof node === "string" ||
    typeof node === "number" ||
    typeof node === "bigint"
  ) {
    return String(node);
  }
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object" && "props" in node) {
    const props = (node as VNode).props as { children?: ComponentChildren };
    return textOf(props.children);
  }
  return "";
}

function collect(tree: ComponentChildren, type: string): VNode[] {
  const found: VNode[] = [];
  walk(tree, (vnode) => {
    if (vnode.type === type) found.push(vnode);
  });
  return found;
}

function propsOf<T>(vnode: VNode): T {
  return vnode.props as T;
}

describe("demo landing component", () => {
  it("renders demo, make-own and optional instructions buttons", () => {
    const onWatchDemo = vi.fn();
    const onMakeOwn = vi.fn();
    const onShowInstructions = vi.fn();

    const bare = DemoLanding({ onWatchDemo, onMakeOwn });
    const bareText = textOf(bare);
    expect(bareText).toContain(demoTexts.landing.watchDemo);
    expect(bareText).toContain(demoTexts.landing.makeOwn);
    expect(bareText).toContain(demoTexts.landing.syntheticNote);
    const bareButtons = collect(bare, "button");
    expect(bareButtons).toHaveLength(2);
    expect(textOf(bareButtons[0] as VNode)).toBe("Смотреть демо");
    expect(textOf(bareButtons[1] as VNode)).toBe("Сделать свой");
    expect(
      propsOf<{ onClick: () => void }>(bareButtons[0] as VNode).onClick,
    ).toBe(onWatchDemo);
    expect(
      propsOf<{ onClick: () => void }>(bareButtons[1] as VNode).onClick,
    ).toBe(onMakeOwn);

    const full = DemoLanding({
      onWatchDemo,
      onMakeOwn,
      onShowInstructions,
    });
    const fullButtons = collect(full, "button");
    expect(fullButtons).toHaveLength(3);
    expect(textOf(fullButtons[2] as VNode)).toBe("Как экспортировать чат");
    propsOf<{ onClick: () => void }>(fullButtons[2] as VNode).onClick();
    expect(onShowInstructions).toHaveBeenCalledTimes(1);
  });
});

describe("export steps component", () => {
  it("renders 3 steps with the Saved Messages hint", () => {
    const onMakeOwn = vi.fn();
    const onBack = vi.fn();
    const tree = ExportSteps({ onMakeOwn, onBack });
    const items = collect(tree, "li");
    expect(items).toHaveLength(3);
    expect(EXPORT_STEPS).toHaveLength(3);
    const fullText = textOf(tree);
    for (const step of EXPORT_STEPS) {
      expect(fullText).toContain(step.title);
      expect(fullText).toContain(step.body);
    }
    expect(fullText).toContain("1");
    expect(fullText).toContain("2");
    expect(fullText).toContain("3");
    expect(fullText).toContain(SAVED_MESSAGES_HINT);
    expect(fullText).toContain("Избранное");

    const buttons = collect(tree, "button");
    expect(buttons).toHaveLength(2);
    expect(textOf(buttons[0] as VNode)).toBe("Сделать свой");
    expect(textOf(buttons[1] as VNode)).toBe("Назад");
    propsOf<{ onClick: () => void }>(buttons[0] as VNode).onClick();
    propsOf<{ onClick: () => void }>(buttons[1] as VNode).onClick();
    expect(onMakeOwn).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("renders without buttons when no callbacks are passed and accepts custom steps", () => {
    const plain = ExportSteps({});
    expect(collect(plain, "button")).toHaveLength(0);
    expect(collect(plain, "li")).toHaveLength(3);

    const custom = ExportSteps({
      steps: [{ id: "one", title: "Шаг", body: "Тело" }],
      hint: "Свой совет",
    });
    expect(collect(custom, "li")).toHaveLength(1);
    expect(textOf(custom)).toContain("Свой совет");
    expect(textOf(custom)).not.toContain(SAVED_MESSAGES_HINT);
  });
});

describe("phone open-on-computer component", () => {
  it("renders title, share button, copy button and Saved Messages hint", () => {
    const onShareClick = vi.fn();
    const onCopyClick = vi.fn();
    const onWatchDemo = vi.fn();
    const onMakeOwn = vi.fn();
    const onBack = vi.fn();
    const url = "https://wrapped.example/w/abc#key";

    const tree = PhoneOpenOnComputerView({
      shareUrl: url,
      feedback: "idle",
      onShareClick,
      onCopyClick,
      onWatchDemo,
      onMakeOwn,
      onBack,
    });
    const fullText = textOf(tree);
    expect(fullText).toContain("Открой на компьютере");
    expect(fullText).toContain(url);
    expect(fullText).toContain("Избранное");
    expect(fullText).toContain("result.json");
    expect(fullText).toContain("Сделать свой");

    const buttons = collect(tree, "button");
    expect(buttons).toHaveLength(5);
    expect(textOf(buttons[0] as VNode)).toBe("Отправить ссылку");
    expect(textOf(buttons[1] as VNode)).toBe("Скопировать ссылку");
    expect(textOf(buttons[2] as VNode)).toBe("Смотреть демо");
    expect(textOf(buttons[3] as VNode)).toBe("Сделать свой");
    expect(textOf(buttons[4] as VNode)).toBe("Назад");
    propsOf<{ onClick: () => void }>(buttons[0] as VNode).onClick();
    propsOf<{ onClick: () => void }>(buttons[1] as VNode).onClick();
    propsOf<{ onClick: () => void }>(buttons[2] as VNode).onClick();
    propsOf<{ onClick: () => void }>(buttons[3] as VNode).onClick();
    propsOf<{ onClick: () => void }>(buttons[4] as VNode).onClick();
    expect(onShareClick).toHaveBeenCalledTimes(1);
    expect(onCopyClick).toHaveBeenCalledTimes(1);
    expect(onWatchDemo).toHaveBeenCalledTimes(1);
    expect(onMakeOwn).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("shows copy feedback, hides empty url and omits optional buttons", () => {
    const noop = () => {};
    const copied = PhoneOpenOnComputerView({
      shareUrl: "  ",
      feedback: "copied",
      onShareClick: noop,
      onCopyClick: noop,
    });
    expect(textOf(copied)).toContain("Ссылка скопирована");
    expect(collect(copied, "button")).toHaveLength(2);
    expect(textOf(copied)).not.toContain("https://");

    const failed = PhoneOpenOnComputerView({
      shareUrl: "https://wrapped.example/w/abc",
      feedback: "failed",
      onShareClick: noop,
      onCopyClick: noop,
    });
    expect(textOf(failed)).toContain("Не удалось скопировать");
    expect(collect(failed, "button")).toHaveLength(2);
  });

  it("exports the stateful component and required texts", () => {
    expect(typeof PhoneOpenOnComputer).toBe("function");
    expect(demoTexts.phone.title).toBe("Открой на компьютере");
    expect(demoTexts.phone.share).toBe("Отправить ссылку");
    expect(demoTexts.phone.copy).toBe("Скопировать ссылку");
    expect(demoTexts.landing.watchDemo).toBe("Смотреть демо");
    expect(demoTexts.landing.makeOwn).toBe("Сделать свой");
  });
});
