import type { Deck, DeckParticipant } from "@tgwrapped/contracts";
import { texts } from "../texts.ts";

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  try {
    return new Intl.NumberFormat("ru-RU").format(Math.round(value));
  } catch {
    return String(Math.round(value));
  }
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const abs = Math.abs(value);
  if (abs >= 1_000_000)
    return `${(value / 1_000_000).toFixed(1).replace(".0", "")} млн`;
  if (abs >= 10_000) return `${Math.round(value / 1000)} тыс.`;
  return formatNumber(value);
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "0%";
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

export function formatScalar(value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return texts.slides.emptyValue;
  }
  if (typeof value === "boolean")
    return value ? texts.slides.yes : texts.slides.no;
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? Number.isInteger(value)
        ? formatNumber(value)
        : value.toFixed(2)
      : texts.slides.emptyValue;
  }
  return String(value);
}

export function participantLabel(
  deck: Pick<Deck, "participants">,
  id: string | null | undefined,
  fallbackIndex?: number,
): string {
  if (id === null || id === undefined) {
    const index = fallbackIndex ?? 0;
    return `${texts.slides.person} ${index + 1}`;
  }
  const index = deck.participants.findIndex((p) => p.id === id);
  const participant = index >= 0 ? deck.participants[index] : undefined;
  const name = participant?.name;
  if (typeof name === "string" && name.trim() !== "") return name;
  if (index >= 0) return `${texts.slides.person} ${index + 1}`;
  const match = /^p(\d+)$/.exec(id);
  if (match) return `${texts.slides.person} ${Number(match[1])}`;
  return texts.slides.unknownPerson;
}

export function initialsFor(
  label: string | null | undefined,
  fallback: string,
): string {
  if (typeof label !== "string") return fallback;
  const clean = label.trim();
  if (clean === "") return fallback;
  const words = clean
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(
      (word) => word !== "" && word.toLowerCase() !== "и" && word !== "&",
    );
  if (words.length >= 2) {
    const first = Array.from(words[0] ?? "")[0] ?? "";
    const second = Array.from(words[1] ?? "")[0] ?? "";
    return `${first}${second}`.toUpperCase();
  }
  const single = Array.from(words[0] ?? "");
  return single.length > 0
    ? `${single[0] ?? ""}${single[1] ?? ""}`.toUpperCase()
    : fallback;
}

export function participantInitials(
  participant: Pick<DeckParticipant, "id" | "name"> | undefined,
  index: number,
): string {
  if (
    participant &&
    typeof participant.name === "string" &&
    participant.name.trim() !== ""
  ) {
    return initialsFor(
      participant.name,
      String.fromCharCode(65 + (index % 26)),
    );
  }
  return String(index + 1);
}

export function axisNote(code: string): string {
  const notes: Readonly<Record<string, string>> = texts.axisNotes;
  return notes[code] ?? "";
}

export function axisLabel(code: string): string {
  const labels: Readonly<Record<string, string>> = texts.slides.axisLabels;
  if (labels[code] !== undefined) return labels[code] ?? code;
  if (code === "replySpeed") return labels.speed ?? code;
  return code;
}

export function humanDay(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function humanMonthDay(monthDay: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthDay);
  if (!match) return monthDay;
  return `${match[2]}.${match[1]}`;
}

export function splitTopWords(deck: Pick<Deck, "mode">): string[] {
  return deck.mode === "dm"
    ? ["только ваше", "слово за слово", "ваш личный год"]
    : ["ваша беседа", "общие шутки", "ваш год"];
}
