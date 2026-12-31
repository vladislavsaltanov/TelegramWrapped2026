import type { ComponentChildren, VNode } from "preact";
import { describe, expect, it, vi } from "vitest";
import {
  buildSegmentQueue,
  limitSearchQuery,
  type QueueEntry,
  type SelectedTrack,
  type SoundtrackSnapshot,
  sanitizeSelectedTracks,
  toggleSelectedTrack,
  toSelectedTrack,
} from "../src/soundtrack/index.ts";
import {
  NowPlayingChip,
  soundtrackTexts,
  TrackPicker,
  TrackPickerView,
  type TrackPickerViewProps,
  trackVersionLabel,
} from "../src/ui/soundtrack/index.ts";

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

const track = (index: number): SelectedTrack => ({
  id: String(index),
  title: `Track ${index}`,
  artist: `Artist ${index}`,
});

function viewProps(
  overrides: Partial<TrackPickerViewProps> = {},
): TrackPickerViewProps {
  return {
    query: "",
    results: [],
    selected: [],
    searching: false,
    searchDone: false,
    error: null,
    prefetchStatus: "idle",
    maxSelected: 10,
    onQueryChange: () => {},
    onToggle: () => {},
    onRemove: () => {},
    ...overrides,
  };
}

function snapshot(
  overrides: Partial<SoundtrackSnapshot> = {},
): SoundtrackSnapshot {
  const first = track(1);
  const queue: QueueEntry[] = buildSegmentQueue([first], {
    segmentCount: 10,
    soundtrackEnabled: true,
  });
  return {
    state: "playing",
    config: { soundtrack: true, serverNlp: false, links: false },
    configLoaded: true,
    soundtrackEnabled: true,
    mode: "user",
    queue,
    selected: [first],
    segmentIndex: 0,
    segmentCount: 10,
    segmentDurationMs: 30_000,
    current: { kind: "track", track: first },
    currentTrack: first,
    progress: 0.42,
    muted: false,
    volume: 0.8,
    paused: false,
    ready: true,
    error: null,
    ...overrides,
  };
}

describe("selection helpers", () => {
  it("keeps only id, title and artist", () => {
    const selected = toSelectedTrack({
      id: "7",
      title: "Song",
      artist: "Band",
    });
    expect(selected).toEqual({ id: "7", title: "Song", artist: "Band" });
    expect("preview" in selected).toBe(false);
  });

  it("toggles tracks, strips extra fields and enforces the limit", () => {
    const withPreview = {
      id: "1",
      title: "One",
      artist: "A",
      preview: "https://cdn.example/1.mp3",
    };
    const added = toggleSelectedTrack([], withPreview);
    expect(added).toEqual([{ id: "1", title: "One", artist: "A" }]);
    expect("preview" in (added[0] ?? {})).toBe(false);
    expect(toggleSelectedTrack(added, withPreview)).toEqual([]);

    const ten = Array.from({ length: 10 }, (_, index) => track(index + 1));
    const full = toggleSelectedTrack(ten, track(11));
    expect(full).toHaveLength(10);
    expect(full.some((item) => item.id === "11")).toBe(false);

    const invalid = toggleSelectedTrack(added, {
      id: "abc",
      title: "Bad",
      artist: "Bad",
    });
    expect(invalid).toEqual(added);
  });

  it("sanitizes untrusted selections and limits query length", () => {
    const raw = [
      { id: "1", title: "One", artist: "A", preview: "x", extra: true },
      { id: "1", title: "Dup", artist: "B" },
      { id: "bad", title: "Bad", artist: "C" },
      null,
      { id: "2", title: 42, artist: "D" },
      { id: "3", title: "Three", artist: "E" },
    ];
    expect(sanitizeSelectedTracks(raw)).toEqual([
      { id: "1", title: "One", artist: "A" },
      { id: "3", title: "Three", artist: "E" },
    ]);
    expect(sanitizeSelectedTracks("nope")).toEqual([]);
    expect(limitSearchQuery("x".repeat(150))).toHaveLength(100);
  });
});

describe("TrackPickerView", () => {
  it("renders search, results, selection and ready status with Russian labels", () => {
    const onToggle = vi.fn();
    const onRemove = vi.fn();
    const onQueryChange = vi.fn();
    const tree = TrackPickerView(
      viewProps({
        query: "song",
        results: [track(1), track(2)],
        selected: [track(1)],
        prefetchStatus: "ready",
        onToggle,
        onRemove,
        onQueryChange,
      }),
    );
    const text = textOf(tree);
    expect(text).toContain("Любимые треки");
    expect(text).toContain("Выбрано 1 из 10");
    expect(text).toContain("Готово");
    expect(text).toContain("Треки повторятся в случайном порядке");
    expect(text).toContain("Выберите минимум 5 треков (сейчас 1)");

    const inputs = collect(tree, "input");
    expect(inputs).toHaveLength(1);
    const inputProps = propsOf<{
      maxLength: number;
      type: string;
      value: string;
      onInput: (event: Event) => void;
    }>(inputs[0] as VNode);
    expect(inputProps.type).toBe("search");
    expect(inputProps.maxLength).toBe(100);
    expect(inputProps.value).toBe("song");
    inputProps.onInput({
      currentTarget: { value: "new query" },
    } as unknown as Event);
    expect(onQueryChange).toHaveBeenCalledWith("new query");

    const buttons = collect(tree, "button");
    expect(buttons).toHaveLength(3);
    const first = propsOf<{
      "aria-pressed": boolean;
      "aria-label": string;
      disabled: boolean;
      onClick: () => void;
    }>(buttons[0] as VNode);
    expect(first["aria-pressed"]).toBe(true);
    expect(first["aria-label"]).toBe("Выбран: Artist 1 — Track 1");
    expect(first.disabled).toBe(false);
    first.onClick();
    expect(onToggle).toHaveBeenCalledWith(track(1));

    const second = propsOf<{
      "aria-pressed": boolean;
      "aria-label": string;
      disabled: boolean;
    }>(buttons[1] as VNode);
    expect(second["aria-pressed"]).toBe(false);
    expect(second["aria-label"]).toBe("Выбрать: Artist 2 — Track 2");

    const remove = propsOf<{
      "aria-label": string;
      onClick: () => void;
    }>(buttons[2] as VNode);
    expect(remove["aria-label"]).toBe("Убрать трек: Artist 1 — Track 1");
    remove.onClick();
    expect(onRemove).toHaveBeenCalledWith("1");
  });

  it("shows track subtype badges and highlights already selected tracks", () => {
    const tree = TrackPickerView(
      viewProps({
        query: "live",
        results: [
          { ...track(1), version: "Live" },
          { ...track(2), version: "Instrumental" },
        ],
        selected: [track(1)],
        versions: { "1": "Live" },
      }),
    );
    const text = textOf(tree);
    expect(text).toContain("лайв");
    expect(text).toContain("инструментал");
    const buttons = collect(tree, "button")
      .slice(0, 2)
      .map((button) =>
        propsOf<{ "aria-pressed": boolean; class: string }>(button),
      );
    expect(buttons[0]?.["aria-pressed"]).toBe(true);
    expect(buttons[0]?.class).toBe("soundtrack-result");
    expect(buttons[1]?.["aria-pressed"]).toBe(false);
    expect(trackVersionLabel("Live")).toBe("лайв");
    expect(trackVersionLabel("Instrumental")).toBe("инструментал");
    expect(trackVersionLabel("Remix")).toBe("ремикс");
    expect(trackVersionLabel("Acoustic")).toBe("акустика");
    expect(trackVersionLabel("")).toBe("");
    expect(trackVersionLabel("Special Edition")).toBe("Special Edition");
  });

  it("shows the limit message and disables unavailable results at ten tracks", () => {
    const selected = Array.from({ length: 10 }, (_, index) => track(index + 1));
    const tree = TrackPickerView(
      viewProps({
        selected,
        results: [track(11), track(1)],
        prefetchStatus: "loading",
      }),
    );
    const text = textOf(tree);
    expect(text).toContain("Выбрано 10 из 10");
    expect(text).toContain("Можно выбрать не больше 10 треков.");
    expect(text).toContain("Готовим треки…");
    expect(text).not.toContain("Готово");
    const resultButtons = collect(tree, "button").slice(0, 2);
    expect(
      propsOf<{ disabled: boolean }>(resultButtons[0] as VNode).disabled,
    ).toBe(true);
    expect(
      propsOf<{ disabled: boolean }>(resultButtons[1] as VNode).disabled,
    ).toBe(false);
  });

  it("renders empty, error and default-only states", () => {
    const empty = textOf(
      TrackPickerView(
        viewProps({ query: "zzz", results: [], searchDone: true }),
      ),
    );
    expect(empty).toContain("Ничего не нашлось.");
    expect(empty).toContain("Треки не выбраны — играет фоновая музыка.");

    const limited = textOf(
      TrackPickerView(viewProps({ error: "rate_limited" })),
    );
    expect(limited).toContain("Слишком много запросов");
    const failed = textOf(TrackPickerView(viewProps({ error: "failed" })));
    expect(failed).toContain("Не удалось загрузить треки");

    const searching = textOf(
      TrackPickerView(viewProps({ query: "a", searching: true })),
    );
    expect(searching).toContain("Ищем…");
    expect(searching).not.toContain("Ничего не нашлось.");

    const notReadyEmpty = textOf(
      TrackPickerView(viewProps({ prefetchStatus: "ready", selected: [] })),
    );
    expect(notReadyEmpty).not.toContain("Готово");
  });

  it("is hidden when soundtrack is disabled", () => {
    expect(
      TrackPicker({
        enabled: false,
        selected: [],
        onChange: () => {},
      }),
    ).toBeNull();
    expect(typeof TrackPicker).toBe("function");
  });
});

describe("NowPlayingChip", () => {
  it("shows artist, title, progress and controls in user mode", () => {
    const onTogglePause = vi.fn();
    const onNext = vi.fn();
    const onToggleMute = vi.fn();
    const tree = NowPlayingChip({
      snapshot: snapshot(),
      onTogglePause,
      onNext,
      onToggleMute,
    });
    const text = textOf(tree);
    expect(text).toContain("Artist 1 — Track 1");
    const group = propsOf<{
      "aria-label": string;
      "data-nav-ignore": string;
    }>(tree as VNode);
    expect((tree as VNode).type).toBe("section");
    expect(group["aria-label"]).toBe("Сейчас играет");
    expect(group["data-nav-ignore"]).toBe("true");

    const progress = propsOf<{
      role: string;
      "aria-label": string;
      "aria-valuemin": number;
      "aria-valuemax": number;
      "aria-valuenow": number;
    }>(
      collect(tree, "div").find((node) => {
        return propsOf<{ role?: string }>(node).role === "progressbar";
      }) as VNode,
    );
    expect(progress.role).toBe("progressbar");
    expect(progress["aria-label"]).toBe("Прогресс трека");
    expect(progress["aria-valuemin"]).toBe(0);
    expect(progress["aria-valuemax"]).toBe(100);
    expect(progress["aria-valuenow"]).toBe(42);

    const buttons = collect(tree, "button");
    expect(buttons).toHaveLength(3);
    const [pause, next, mute] = buttons.map((button) =>
      propsOf<{
        "aria-label": string;
        "aria-pressed"?: boolean;
        disabled: boolean;
        onClick: () => void;
      }>(button),
    );
    expect(pause?.["aria-label"]).toBe("Пауза");
    expect(pause?.disabled).toBe(false);
    pause?.onClick();
    expect(onTogglePause).toHaveBeenCalledTimes(1);
    expect(next?.["aria-label"]).toBe("Следующий трек");
    next?.onClick();
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(mute?.["aria-label"]).toBe("Выключить звук");
    expect(mute?.["aria-pressed"]).toBe(false);
    mute?.onClick();
    expect(onToggleMute).toHaveBeenCalledTimes(1);
  });

  it("switches labels for paused and muted states and disables controls in ready", () => {
    const pausedTree = NowPlayingChip({
      snapshot: snapshot({ state: "paused", paused: true, muted: true }),
      onTogglePause: () => {},
      onNext: () => {},
      onToggleMute: () => {},
    });
    const pausedButtons = collect(pausedTree, "button").map((button) =>
      propsOf<{ "aria-label": string; "aria-pressed"?: boolean }>(button),
    );
    expect(pausedButtons[0]?.["aria-label"]).toBe("Продолжить");
    expect(pausedButtons[1]?.["aria-label"]).toBe("Следующий трек");
    expect(pausedButtons[2]?.["aria-label"]).toBe("Включить звук");
    expect(pausedButtons[2]?.["aria-pressed"]).toBe(true);

    const readyTree = NowPlayingChip({
      snapshot: snapshot({ state: "ready", ready: true }),
      onTogglePause: () => {},
      onToggleMute: () => {},
    });
    expect(
      propsOf<{ disabled: boolean }>(collect(readyTree, "button")[0] as VNode)
        .disabled,
    ).toBe(true);

    const lastTree = NowPlayingChip({
      snapshot: snapshot({ segmentIndex: 9 }),
      onTogglePause: () => {},
      onNext: () => {},
      onToggleMute: () => {},
    });
    expect(
      propsOf<{ disabled: boolean }>(collect(lastTree, "button")[1] as VNode)
        .disabled,
    ).toBe(true);
  });

  it("simplifies the chip to pause and mute in default mode", () => {
    const tree = NowPlayingChip({
      snapshot: snapshot({
        mode: "default",
        selected: [],
        queue: buildSegmentQueue([], { segmentCount: 10 }),
        current: { kind: "default" },
        currentTrack: null,
        state: "default",
      }),
      onTogglePause: () => {},
      onNext: () => {},
      onToggleMute: () => {},
    });
    expect(textOf(tree)).toContain("Фоновая музыка");
    const labels = collect(tree, "button").map(
      (button) => propsOf<{ "aria-label": string }>(button)["aria-label"],
    );
    expect(labels).toEqual(["Пауза", "Выключить звук"]);
  });

  it("shows unavailable error state and clamps progress", () => {
    const tree = NowPlayingChip({
      snapshot: snapshot({
        state: "error",
        error: "default_music",
        progress: 1.8,
        current: { kind: "default" },
        currentTrack: null,
        mode: "default",
      }),
      onTogglePause: () => {},
      onToggleMute: () => {},
    });
    expect(textOf(tree)).toContain("Музыка недоступна");
    const progress = collect(tree, "div").find(
      (node) => propsOf<{ role?: string }>(node).role === "progressbar",
    ) as VNode;
    expect(
      propsOf<{ "aria-valuenow": number }>(progress)["aria-valuenow"],
    ).toBe(100);
  });

  it("exports non-empty Russian text", () => {
    expect(soundtrackTexts.chip.region.length).toBeGreaterThan(0);
    expect(soundtrackTexts.picker.ready).toBe("Готово");
    expect(soundtrackTexts.picker.title.length).toBeGreaterThan(0);
  });
});
