import type { RestoreStage } from "../../state/types.ts";
import { restoreTexts } from "./restoreTexts.ts";

const MONTHS_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

export function restoreStageLabel(stage: RestoreStage): string {
  return restoreTexts.stageLabels[stage];
}

export function restoreStageReturnHint(stage: RestoreStage): string {
  return restoreTexts.stageReturnHints[stage];
}

/** "22 декабря 2026, 14:05" in local time; "" for an invalid timestamp. */
export function formatRestoreDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  const day = date.getDate();
  const month = MONTHS_GENITIVE[date.getMonth()] ?? "";
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${day} ${month} ${year}, ${hours}:${minutes}`;
}
