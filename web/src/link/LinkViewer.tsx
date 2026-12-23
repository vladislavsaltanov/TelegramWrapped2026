import type { DeckSlide, LinkPayload } from "@tgwrapped/contracts";
import { useEffect, useRef, useState } from "preact/hooks";
import { ensureFontsLoaded } from "../render/fonts.ts";
import {
  CANONICAL_HEIGHT,
  CANONICAL_WIDTH,
  renderSlide,
  slideToText,
  T_END,
} from "../render/renderSlide.ts";
import { fetchLink, LinkClientError } from "../share/linkClient.ts";
import { decodeBase64Url, LINK_KEY_BYTES } from "../share/linkCrypto.ts";
import { linkTexts } from "./linkTexts.ts";
import "./link.css";

const LINK_PATH_RE = /^\/w\/([0-9a-f]{32})$/;
const LINK_KEY_RE = /^[A-Za-z0-9_-]{43}$/;

export interface LinkLocation {
  id: string;
  key: string;
}

export type LinkViewerErrorKind = "invalid" | "network";

export type LinkViewerState =
  | { status: "loading" }
  | { status: "error"; kind: LinkViewerErrorKind }
  | { status: "ready"; payload: LinkPayload };

export function parseLinkLocation(
  pathname: string,
  hash: string,
): LinkLocation | null {
  const match = LINK_PATH_RE.exec(pathname);
  if (!match) return null;
  const id = match[1];
  if (id === undefined) return null;
  if (!hash.startsWith("#")) return null;
  const key = hash.slice(1);
  if (!LINK_KEY_RE.test(key)) return null;
  const bytes = decodeBase64Url(key);
  if (bytes === null || bytes.byteLength !== LINK_KEY_BYTES) return null;
  return { id, key };
}

export function linkViewerErrorKind(error: unknown): LinkViewerErrorKind {
  if (!(error instanceof LinkClientError)) return "network";
  switch (error.code) {
    case "not_found":
    case "invalid_payload":
    case "decrypt_failed":
    case "too_large":
    case "invalid_response":
    case "invalid_id":
    case "invalid_token":
    case "invalid_request":
    case "forbidden":
      return "invalid";
    default:
      return "network";
  }
}

export function linkChatTitle(payload: LinkPayload): string | null {
  return payload.chatTitle !== null && payload.chatTitle.trim() !== ""
    ? payload.chatTitle
    : null;
}

export function stepLinkSlide(
  index: number,
  delta: number,
  count: number,
): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, index + delta));
}

export function LinkViewer() {
  const [state, setState] = useState<LinkViewerState>({ status: "loading" });

  useEffect(() => {
    if (typeof window === "undefined") {
      setState({ status: "error", kind: "invalid" });
      return;
    }
    const location = parseLinkLocation(
      window.location.pathname,
      window.location.hash,
    );
    if (location === null) {
      setState({ status: "error", kind: "invalid" });
      return;
    }
    const controller = new AbortController();
    let active = true;
    fetchLink(location.id, location.key, { signal: controller.signal })
      .then((payload) => {
        if (active) setState({ status: "ready", payload });
      })
      .catch((error: unknown) => {
        if (active) {
          setState({ status: "error", kind: linkViewerErrorKind(error) });
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  return <LinkViewerScreen state={state} />;
}

export function LinkViewerScreen({ state }: { state: LinkViewerState }) {
  if (state.status === "loading") {
    return (
      <main class="link-viewer" aria-busy="true">
        <p class="link-status" role="status">
          {linkTexts.loading}
        </p>
      </main>
    );
  }
  if (state.status === "error") {
    return (
      <main class="link-viewer">
        <p class="link-status link-error" role="alert">
          {state.kind === "invalid" ? linkTexts.invalid : linkTexts.network}
        </p>
      </main>
    );
  }
  return <LinkDeck payload={state.payload} />;
}

function LinkDeck({ payload }: { payload: LinkPayload }) {
  const [index, setIndex] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const slides = payload.slides;
  const count = slides.length;
  const safeIndex = count === 0 ? 0 : Math.min(index, count - 1);
  const slide: DeckSlide | null = slides[safeIndex] ?? null;
  const title = linkChatTitle(payload);

  useEffect(() => {
    if (count <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }
      let next: number | null = null;
      if (event.key === "ArrowLeft") {
        next = stepLinkSlide(safeIndex, -1, count);
      } else if (event.key === "ArrowRight") {
        next = stepLinkSlide(safeIndex, 1, count);
      } else if (event.key === "Home") {
        next = 0;
      } else if (event.key === "End") {
        next = count - 1;
      }
      if (next === null) return;
      event.preventDefault();
      setIndex(next);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [count, safeIndex]);

  useEffect(() => {
    if (slide === null) return;
    let cancelled = false;
    void ensureFontsLoaded().then(() => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      renderSlide(
        ctx,
        slide,
        { width: CANONICAL_WIDTH, height: CANONICAL_HEIGHT },
        T_END,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [slide]);

  if (slide === null) {
    return (
      <main class="link-viewer">
        <p class="link-status link-error" role="alert">
          {linkTexts.empty}
        </p>
      </main>
    );
  }

  return (
    <main class="link-viewer">
      <header class="link-header">
        <p class="link-brand">{linkTexts.brand}</p>
        {title !== null && <h1 class="link-title">{title}</h1>}
      </header>
      <div class="link-canvas-frame">
        <canvas
          ref={canvasRef}
          width={CANONICAL_WIDTH}
          height={CANONICAL_HEIGHT}
          aria-label={linkTexts.canvasLabel}
        />
      </div>
      <p class="sr-only">{slideToText(slide)}</p>
      <nav class="link-nav" aria-label={linkTexts.navLabel}>
        <button
          type="button"
          aria-label={linkTexts.previous}
          disabled={safeIndex <= 0}
          onClick={() => setIndex(stepLinkSlide(safeIndex, -1, count))}
        >
          ←
        </button>
        <span class="link-counter" aria-live="polite">
          {linkTexts.counter(safeIndex + 1, count)}
        </span>
        <button
          type="button"
          aria-label={linkTexts.next}
          disabled={safeIndex >= count - 1}
          onClick={() => setIndex(stepLinkSlide(safeIndex, 1, count))}
        >
          →
        </button>
      </nav>
    </main>
  );
}
