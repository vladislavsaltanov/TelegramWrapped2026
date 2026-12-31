import type { ComponentChildren, VNode } from "preact";
import { describe, expect, it, vi } from "vitest";
import type { RestoreSession } from "../src/state/types.ts";
import {
  formatRestoreDate,
  RestorePrompt,
  restoreStageLabel,
  restoreStageReturnHint,
  restoreStyles,
  restoreTexts,
} from "../src/ui/restore/index.ts";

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

function makeSession(overrides: Partial<RestoreSession> = {}): RestoreSession {
  return {
    version: 1,
    identity: { chatId: "123456", fileSize: 4096, messageCount: 120 },
    stage: "stats",
    createdAt: 1000,
    updatedAt: 1000,
    expiresAt: 1000 + 7 * 24 * 60 * 60 * 1000,
    ...overrides,
  };
}

describe("restore texts and labels", () => {
  it("uses the spec prompt and Russian stage labels", () => {
    expect(restoreTexts.title).toBe(
      "Есть незаконченный обзор: продолжить или удалить",
    );
    expect(restoreTexts.continueLabel).toBe("Продолжить");
    expect(restoreTexts.deleteLabel).toBe("Удалить");
    expect(restoreStageLabel("parse")).toBe("Разбор файла");
    expect(restoreStageLabel("stats")).toBe("Статистика готова");
    expect(restoreStageLabel("verify")).toBe("Проверка и треки");
    expect(restoreStageLabel("tone")).toBe("Эмоции на сервере");
    expect(restoreStageLabel("prefetch")).toBe("Префетч");
    for (const stage of [
      "parse",
      "stats",
      "verify",
      "tone",
      "prefetch",
    ] as const) {
      expect(restoreStageReturnHint(stage).length).toBeGreaterThan(0);
    }
  });

  it("formats the saved date label in Russian", () => {
    const timestamp = new Date(2026, 11, 22, 14, 5).getTime();
    expect(formatRestoreDate(timestamp)).toBe("22 декабря 2026, 14:05");
    expect(formatRestoreDate(Number.NaN)).toBe("");
  });
});

describe("restore prompt component", () => {
  it("renders nothing when there are no unfinished sessions", () => {
    const tree = RestorePrompt({
      sessions: [],
      onContinue: vi.fn(),
      onDelete: vi.fn(),
    });
    expect(tree).toBeNull();
  });

  it("shows stage, date, retention note and continue/delete callbacks", () => {
    const onContinue = vi.fn();
    const onDelete = vi.fn();
    const session = makeSession({
      updatedAt: new Date(2026, 11, 22, 14, 5).getTime(),
    });

    const tree = RestorePrompt({
      sessions: [session],
      onContinue,
      onDelete,
    });
    const text = textOf(tree);
    expect(text).toContain("Есть незаконченный обзор: продолжить или удалить");
    expect(text).toContain("Статистика готова");
    expect(text).toContain("22 декабря 2026, 14:05");
    expect(text).toContain("7 дней");
    expect(collect(tree, "li")).toHaveLength(1);

    const buttons = collect(tree, "button");
    expect(buttons).toHaveLength(2);
    expect(textOf(buttons[0] as VNode)).toBe("Продолжить");
    expect(textOf(buttons[1] as VNode)).toBe("Удалить");

    propsOf<{ onClick: () => void }>(buttons[0] as VNode).onClick();
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onContinue).toHaveBeenCalledWith(session);
    expect(onDelete).not.toHaveBeenCalled();

    propsOf<{ onClick: () => void }>(buttons[1] as VNode).onClick();
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith(session);
  });

  it("keeps a visible gap between continue and delete buttons", () => {
    const session = makeSession();
    const tree = RestorePrompt({
      sessions: [session],
      onContinue: vi.fn(),
      onDelete: vi.fn(),
    });
    const actions = collect(tree, "div").find(
      (node) => propsOf<{ class?: string }>(node).class === "restore-actions",
    );
    expect(actions).toBeDefined();
    const style = propsOf<{ style?: Record<string, unknown> }>(
      actions as VNode,
    ).style;
    expect(style?.display).toBe("flex");
    expect(style?.gap).toBe("10px");
    expect(restoreStyles.primary?.background).toBe("var(--accent-lime)");
  });

  it("renders every unfinished session with its own actions", () => {
    const onContinue = vi.fn();
    const onDelete = vi.fn();
    const statsSession = makeSession();
    const toneSession = makeSession({
      identity: { chatId: "999", fileSize: 10, messageCount: 5 },
      stage: "tone",
      updatedAt: new Date(2026, 11, 20, 9, 30).getTime(),
    });

    const tree = RestorePrompt({
      sessions: [statsSession, toneSession],
      onContinue,
      onDelete,
    });
    const text = textOf(tree);
    expect(text).toContain("Статистика готова");
    expect(text).toContain("Эмоции на сервере");
    expect(text).toContain("20 декабря 2026, 09:30");
    expect(collect(tree, "li")).toHaveLength(2);

    const buttons = collect(tree, "button");
    expect(buttons).toHaveLength(4);
    propsOf<{ onClick: () => void }>(buttons[2] as VNode).onClick();
    expect(onContinue).toHaveBeenCalledWith(toneSession);
    propsOf<{ onClick: () => void }>(buttons[1] as VNode).onClick();
    expect(onDelete).toHaveBeenCalledWith(statsSession);
  });
});
