export interface PhoneSharePayload {
  title: string;
  text: string;
  url: string;
}

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

export const PHONE_HELPER_TEXTS = {
  shareTitle: "Telegram Wrapped 2026",
  shareTextPrefix: "Открой Telegram Wrapped 2026 на компьютере",
  savedMessagesHint:
    "result.json можно переслать себе в «Избранное» и загрузить с телефона: откройте сайт в браузере телефона и выберите этот файл.",
} as const;

export function buildPhoneShareText(url: string): string {
  const trimmed = url.trim();
  if (trimmed === "") return PHONE_HELPER_TEXTS.shareTextPrefix;
  return `${PHONE_HELPER_TEXTS.shareTextPrefix}: ${trimmed}`;
}

export function buildPhoneSharePayload(url: string): PhoneSharePayload {
  const trimmed = url.trim();
  return {
    title: PHONE_HELPER_TEXTS.shareTitle,
    text: buildPhoneShareText(trimmed),
    url: trimmed,
  };
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.clipboard?.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to the legacy copy path below.
  }
  if (typeof document === "undefined") return false;
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied =
      typeof document.execCommand === "function" &&
      document.execCommand("copy");
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

export async function shareOrCopy(url: string): Promise<ShareOutcome> {
  const payload = buildPhoneSharePayload(url);
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    try {
      await navigator.share({
        title: payload.title,
        text: payload.text,
        ...(payload.url === "" ? {} : { url: payload.url }),
      });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return "cancelled";
      }
    }
  }
  return (await copyText(payload.url)) ? "copied" : "failed";
}
