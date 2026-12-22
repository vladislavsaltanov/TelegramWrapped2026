import { describe, expect, it } from "vitest";
import {
  type CreateVerifyOptions,
  chapterLabel,
  chatKindLabel,
  chatTypeLabel,
  confirmVerifyState,
  createVerifyState,
  defaultHiddenFindings,
  defaultPrivacy,
  FALLBACK_TIME_ZONES,
  formatDayMonth,
  getVerifyPeriod,
  isValidTimeZone,
  listTimeZones,
  periodForYear,
  renameChapter,
  requiresMeSelection,
  setFindingHidden,
  setMe,
  setPrivacy,
  setTimezone,
  toggleFinding,
  togglePrivacy,
  type VerifyChatSource,
  VerifyScreen,
  type VerifyState,
  validateVerifyState,
  verifyTexts,
} from "../src/ui/verify/index.ts";

const chapters = [{ name: "Зима" }, { name: "Весна" }, { name: "Лето" }];

function makeSource(
  overrides: Partial<VerifyChatSource> = {},
): VerifyChatSource {
  return {
    chat: {
      id: "1",
      name: "Синтетика",
      type: "private_supergroup",
      kind: "group",
    },
    tz: "UTC",
    meId: null,
    participants: [
      { id: "user1", name: "Аня", msgCount: 120 },
      { id: "user2", name: "Борис", msgCount: 90 },
      { id: "user3", name: "Вера", msgCount: 60 },
    ],
    firstMessageDay: "2026-01-01",
    lastMessageDay: "2026-12-21",
    ...overrides,
  };
}

function makeState(
  overrides: Partial<VerifyChatSource> = {},
  options: Partial<CreateVerifyOptions> = {},
): VerifyState {
  const opts: CreateVerifyOptions = {
    exportMode: "full",
    chapters,
    ...options,
  };
  return createVerifyState(makeSource(overrides), opts);
}

describe("createVerifyState", () => {
  it("copies chat, participants and indexed chapters with default toggles", () => {
    const source = makeSource();
    const state = createVerifyState(source, {
      exportMode: "full",
      chapters,
      year: 2026,
    });
    expect(state.chat).toEqual(source.chat);
    expect(state.chat).not.toBe(source.chat);
    expect(state.exportMode).toBe("full");
    expect(state.year).toBe(2026);
    expect(state.tz).toBe("UTC");
    expect(state.participants).toEqual(source.participants);
    expect(state.chapters).toEqual([
      { index: 0, name: "Зима" },
      { index: 1, name: "Весна" },
      { index: 2, name: "Лето" },
    ]);
    expect(state.hiddenFindings).toEqual({
      typoOfYear: false,
      fingerprint: false,
    });
    expect(state.privacy).toEqual({
      hideNames: false,
      hideQuotes: true,
      hideDates: false,
    });
    expect(state.meId).toBeNull();
  });

  it("preselects a known meId and ignores an unknown one", () => {
    expect(makeState({ meId: "user2" }).meId).toBe("user2");
    expect(makeState({ meId: "ghost" }).meId).toBeNull();
  });

  it("preselects the only participant of a solo chat", () => {
    const state = makeState(
      {
        chat: {
          id: "1",
          name: "Избранное",
          type: "saved_messages",
          kind: "solo",
        },
        participants: [{ id: "user1", name: "Аня", msgCount: 10 }],
        lastMessageDay: "2026-06-01",
      },
      { exportMode: "single" },
    );
    expect(state.meId).toBe("user1");
    expect(validateVerifyState(state).ok).toBe(true);
  });

  it("falls back from invalid tz and canonicalizes valid tz", () => {
    const state = makeState({ tz: "europe/moscow" });
    expect(state.tz).toBe("Europe/Moscow");
    const fallback = makeState({ tz: "Mars/Olympus" });
    expect(isValidTimeZone(fallback.tz)).toBe(true);
  });

  it("resolves year from option, lastMessageDay, or default 2026", () => {
    expect(makeState({ lastMessageDay: "2025-11-03" }).year).toBe(2025);
    expect(
      makeState({ lastMessageDay: "2025-11-03" }, { year: 2024 }).year,
    ).toBe(2024);
    expect(makeState({ lastMessageDay: null }).year).toBe(2026);
  });
});

describe("period label", () => {
  it("labels a full calendar year without 'по состоянию на'", () => {
    const period = periodForYear(2026, "2026-12-31");
    expect(period).toEqual({
      year: 2026,
      from: "2026-01-01",
      to: "2026-12-31",
      complete: true,
      label: "2026 год",
    });
    expect(period.label).not.toContain("по состоянию на");
  });

  it("labels an incomplete year with the last message date", () => {
    const period = periodForYear(2026, "2026-12-21");
    expect(period.complete).toBe(false);
    expect(period.from).toBe("2026-01-01");
    expect(period.to).toBe("2026-12-21");
    expect(period.label).toContain("по состоянию на 21 декабря");
    expect(period.label).toContain("2026 год");
  });

  it("formats day and genitive month", () => {
    expect(formatDayMonth("2026-12-21")).toBe("21 декабря");
    expect(formatDayMonth("2026-03-01")).toBe("1 марта");
    expect(formatDayMonth("2026-05-05")).toBe("5 мая");
    expect(formatDayMonth("not-a-date")).toBe("not-a-date");
  });

  it("treats a year covered into the next year as complete", () => {
    const period = periodForYear(2025, "2026-04-10");
    expect(period.complete).toBe(true);
    expect(period.to).toBe("2025-12-31");
  });

  it("treats a missing last day as complete without an as-of label", () => {
    const period = periodForYear(2026, null);
    expect(period.complete).toBe(true);
    expect(period.label).toBe("2026 год");
  });

  it("derives the period from state", () => {
    const state = makeState({ lastMessageDay: "2026-12-21" });
    expect(getVerifyPeriod(state)).toEqual(periodForYear(2026, "2026-12-21"));
  });
});

describe("timezone", () => {
  it("accepts IANA zones and rejects invalid ones", () => {
    expect(isValidTimeZone("Europe/Moscow")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
    expect(isValidTimeZone(" America/New_York ")).toBe(true);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone("   ")).toBe(false);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("+03:00")).toBe(false);
    expect(isValidTimeZone("-05:00")).toBe(false);
    expect(isValidTimeZone("UTC+3")).toBe(false);
    expect(isValidTimeZone("Europe//Moscow")).toBe(false);
  });

  it("lists sorted unique IANA zones including the current one", () => {
    const zones = listTimeZones("Europe/Moscow");
    expect(zones).toContain("Europe/Moscow");
    expect(zones).toContain("UTC");
    expect(new Set(zones).size).toBe(zones.length);
    const sorted = [...zones].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(zones).toEqual(sorted);
    for (const zone of zones) expect(isValidTimeZone(zone)).toBe(true);
  });

  it("keeps every fallback zone valid", () => {
    expect(FALLBACK_TIME_ZONES.length).toBeGreaterThan(10);
    for (const zone of FALLBACK_TIME_ZONES) {
      expect(isValidTimeZone(zone)).toBe(true);
    }
  });

  it("setTimezone updates state and validation rejects a bad zone", () => {
    const state = makeState();
    const next = setTimezone(state, "  Europe/Moscow  ");
    expect(next.tz).toBe("Europe/Moscow");
    expect(next).not.toBe(state);
    expect(state.tz).toBe("UTC");
    expect(setTimezone(next, "Europe/Moscow")).toBe(next);

    const invalid = setTimezone(state, "Mars/Olympus");
    expect(invalid.tz).toBe("Mars/Olympus");
    const validation = validateVerifyState(invalid);
    expect(validation.ok).toBe(false);
    expect(validation.timezone).toBe(verifyTexts.validation.timezone);
    expect(confirmVerifyState(invalid).ok).toBe(false);
  });
});

describe("me selection", () => {
  it("requires me for single-chat exports only", () => {
    expect(requiresMeSelection("single")).toBe(true);
    expect(requiresMeSelection("full")).toBe(false);

    const single = makeState({}, { exportMode: "single" });
    const validation = validateVerifyState(single);
    expect(validation.ok).toBe(false);
    expect(validation.me).toBe(verifyTexts.validation.meRequired);
    const confirmed = confirmVerifyState(single);
    expect(confirmed.ok).toBe(false);
    if (!confirmed.ok) {
      expect(confirmed.validation.me).toBe(verifyTexts.validation.meRequired);
    }

    const withMe = setMe(single, "user1");
    expect(validateVerifyState(withMe).ok).toBe(true);
    expect(withMe).not.toBe(single);

    const full = makeState({}, { exportMode: "full" });
    expect(validateVerifyState(full).ok).toBe(true);
  });

  it("rejects a meId that is not in the participant list", () => {
    const state = setMe(makeState(), "ghost");
    const validation = validateVerifyState(state);
    expect(validation.ok).toBe(false);
    expect(validation.me).toBe(verifyTexts.validation.meUnknown);
  });

  it("setMe clears back to null", () => {
    const state = setMe(makeState(), "user2");
    expect(setMe(state, null).meId).toBeNull();
  });
});

describe("chapters", () => {
  it("renames one chapter without touching the original state", () => {
    const state = makeState();
    const renamed = renameChapter(state, 1, "Новая глава");
    expect(renamed.chapters).toEqual([
      { index: 0, name: "Зима" },
      { index: 1, name: "Новая глава" },
      { index: 2, name: "Лето" },
    ]);
    expect(state.chapters[1]?.name).toBe("Весна");
    expect(renameChapter(state, 99, "x")).toBe(state);
    expect(renameChapter(state, 1, "Весна")).toBe(state);
  });

  it("rejects empty chapter names", () => {
    const state = renameChapter(makeState(), 0, "   ");
    const validation = validateVerifyState(state);
    expect(validation.ok).toBe(false);
    expect(validation.chapters[0]).toBe(verifyTexts.validation.chapterEmpty);
    expect(validation.chapters[1]).toBeUndefined();
    expect(confirmVerifyState(state).ok).toBe(false);
  });

  it("rejects duplicate chapter names ignoring case and spaces", () => {
    let state = renameChapter(makeState(), 1, "  зима  ");
    state = renameChapter(state, 2, "Лето");
    const validation = validateVerifyState(state);
    expect(validation.ok).toBe(false);
    expect(validation.chapters[0]).toBe(
      verifyTexts.validation.chapterDuplicate,
    );
    expect(validation.chapters[1]).toBe(
      verifyTexts.validation.chapterDuplicate,
    );
    expect(validation.chapters[2]).toBeUndefined();

    const fixed = renameChapter(state, 1, "Весна");
    expect(validateVerifyState(fixed).ok).toBe(true);
  });

  it("normalizes whitespace in confirmed chapter names", () => {
    const state = renameChapter(makeState(), 0, "  Тихая   зима  ");
    const confirmed = confirmVerifyState(state);
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) {
      expect(confirmed.settings.chapters[0]).toEqual({
        index: 0,
        name: "Тихая зима",
      });
    }
  });

  it("allows an empty chapter list", () => {
    const state = makeState({}, { chapters: [] });
    expect(validateVerifyState(state).ok).toBe(true);
  });
});

describe("noisy findings and privacy toggles", () => {
  it("toggles hidden findings independently", () => {
    const state = makeState();
    const hiddenTypo = setFindingHidden(state, "typoOfYear", true);
    expect(hiddenTypo.hiddenFindings).toEqual({
      typoOfYear: true,
      fingerprint: false,
    });
    expect(state.hiddenFindings).toEqual(defaultHiddenFindings);
    expect(setFindingHidden(hiddenTypo, "typoOfYear", true)).toBe(hiddenTypo);

    const both = toggleFinding(hiddenTypo, "fingerprint");
    expect(both.hiddenFindings).toEqual({
      typoOfYear: true,
      fingerprint: true,
    });
    expect(toggleFinding(both, "typoOfYear").hiddenFindings.typoOfYear).toBe(
      false,
    );

    const confirmed = confirmVerifyState(both);
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) {
      expect(confirmed.settings.hiddenFindings).toEqual({
        typoOfYear: true,
        fingerprint: true,
      });
    }
  });

  it("toggles privacy flags with safe defaults", () => {
    const state = makeState();
    expect(state.privacy).toEqual(defaultPrivacy);
    expect(state.privacy.hideQuotes).toBe(true);

    const hiddenNames = togglePrivacy(state, "hideNames");
    expect(hiddenNames.privacy).toEqual({
      hideNames: true,
      hideQuotes: true,
      hideDates: false,
    });
    expect(state.privacy.hideNames).toBe(false);

    const hiddenDates = setPrivacy(hiddenNames, "hideDates", true);
    expect(hiddenDates.privacy.hideDates).toBe(true);
    expect(setPrivacy(hiddenDates, "hideDates", true)).toBe(hiddenDates);
    expect(togglePrivacy(hiddenDates, "hideQuotes").privacy.hideQuotes).toBe(
      false,
    );

    const confirmed = confirmVerifyState(hiddenDates);
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) {
      expect(confirmed.settings.privacy).toEqual({
        hideNames: true,
        hideQuotes: true,
        hideDates: true,
      });
    }
  });
});

describe("confirmVerifyState", () => {
  it("returns normalized settings with period and chat info", () => {
    const state = setTimezone(
      setMe(makeState({ meId: "user2" }), "user2"),
      "utc",
    );
    const confirmed = confirmVerifyState(state);
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.settings.chat).toEqual(state.chat);
    expect(confirmed.settings.exportMode).toBe("full");
    expect(confirmed.settings.period).toEqual({
      year: 2026,
      from: "2026-01-01",
      to: "2026-12-21",
      complete: false,
      label: "2026 год · по состоянию на 21 декабря",
    });
    expect(confirmed.settings.tz).toBe("UTC");
    expect(confirmed.settings.meId).toBe("user2");
    expect(confirmed.settings.participants).toEqual(state.participants);
    expect(confirmed.settings.chapters.map((chapter) => chapter.name)).toEqual([
      "Зима",
      "Весна",
      "Лето",
    ]);
    expect(confirmed.settings.privacy).toEqual(state.privacy);
    expect(confirmed.settings.hiddenFindings).toEqual(state.hiddenFindings);
  });

  it("passes for a fully valid single-chat state", () => {
    const state = setMe(makeState({}, { exportMode: "single" }), "user1");
    const validation = validateVerifyState(state);
    expect(validation).toEqual({
      ok: true,
      timezone: null,
      me: null,
      chapters: {},
    });
    expect(confirmVerifyState(state).ok).toBe(true);
  });
});

describe("component and texts", () => {
  it("exports the VerifyScreen component", () => {
    expect(typeof VerifyScreen).toBe("function");
  });

  it("keeps Russian labels for chat meta and chapters", () => {
    expect(chatKindLabel("group")).toBe("Группа");
    expect(chatKindLabel("dm")).toBe("Переписка вдвоём");
    expect(chatKindLabel("solo")).toBe("Заметки себе");
    expect(chatKindLabel("channel")).toBe("Канал");
    expect(chatTypeLabel("saved_messages")).toBe("избранное");
    expect(chatTypeLabel("unknown_type")).toBe("unknown_type");
    expect(chatTypeLabel(null)).toBe("");
    expect(chapterLabel(0)).toBe("Глава I");
    expect(chapterLabel(2)).toBe("Глава III");
    expect(chapterLabel(5)).toBe("Глава 6");
    expect(verifyTexts.confirm.length).toBeGreaterThan(0);
  });
});
