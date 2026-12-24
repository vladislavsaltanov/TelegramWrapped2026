import type { Deck, DeckSlide, LinkPayload } from "@tgwrapped/contracts";
import { useEffect, useMemo, useState } from "preact/hooks";
import { deckMusicSeed } from "../background/deckSource.ts";
import { fetchLink, LinkClientError } from "../share/linkClient.ts";
import { decodeBase64Url, LINK_KEY_BYTES } from "../share/linkCrypto.ts";
import {
  createSoundtrackController,
  generateSeededDefaultMusicChunkUrl,
} from "../soundtrack/index.ts";
import { DeckPlayer } from "../ui/deck/DeckPlayer.tsx";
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

function deckFromPayload(payload: LinkPayload): Deck {
  return {
    version: 1,
    mode: payload.chatKind,
    year: payload.year,
    chatTitle: payload.chatTitle,
    period: payload.period,
    privacy: payload.privacy,
    participants: payload.participants,
    chapters: [],
    segments: payload.slides.map((slide, index) => ({
      id: slide.id || `s${String(index + 1).padStart(2, "0")}`,
      index,
      durationSec: 30,
      slides: [slide],
    })),
    tracks: payload.tracks,
  };
}

function LinkDeck({ payload }: { payload: LinkPayload }) {
  const deck = useMemo(() => deckFromPayload(payload), [payload]);
  const [controller] = useState(() =>
    createSoundtrackController({
      segmentCount: Math.max(1, payload.slides.length),
    }),
  );
  const [soundtrack, setSoundtrack] = useState(() => controller.getSnapshot());

  useEffect(() => {
    const unsubscribe = controller.subscribe((snapshot) => {
      setSoundtrack(snapshot);
    });
    controller.setTracks(
      payload.tracks.map((track) => ({
        id: track.id,
        title: track.title,
        artist: track.artist,
      })),
    );
    void controller.prepare();
    let cancelled = false;
    const urls: string[] = [];
    const seed = payload.musicSeed ?? deckMusicSeed(deck);
    const segmentCount = Math.max(1, deck.segments.length);
    void (async () => {
      for (let segment = 0; segment < segmentCount; segment += 1) {
        if (cancelled) return;
        let url: string;
        try {
          url = await generateSeededDefaultMusicChunkUrl(seed, segment);
        } catch {
          return;
        }
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        urls.push(url);
        controller.setDefaultMusicUrlForSegment(segment, url);
      }
    })();
    return () => {
      cancelled = true;
      unsubscribe();
      for (const url of urls) URL.revokeObjectURL(url);
      controller.dispose();
    };
  }, [controller, deck, payload.musicSeed, payload.tracks]);

  if (deck.segments.length === 0) {
    return (
      <main class="link-viewer">
        <p class="link-status link-error" role="alert">
          {linkTexts.empty}
        </p>
      </main>
    );
  }

  return (
    <main class="link-viewer link-viewer--deck">
      <DeckPlayer
        deck={deck}
        controller={controller}
        soundtrack={soundtrack}
        variant="shared"
      />
    </main>
  );
}

export type { DeckSlide };
