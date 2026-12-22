import type { Deck, DeckSlide } from "@tgwrapped/contracts";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { buildDeck } from "./deck/buildDeck.ts";
import type {
  ParsedChatSummary,
  TelegramChatInfo,
} from "./parser/parseTelegram.ts";
import type { ParseResponse } from "./parser/protocol.ts";
import { downloadBlob, slideToPng } from "./render/exportPng.ts";
import { ensureFontsLoaded } from "./render/fonts.ts";
import {
  CANONICAL_HEIGHT,
  CANONICAL_WIDTH,
  renderSlide,
  slideToText,
} from "./render/renderSlide.ts";
import type { DeckAnalysis } from "./shared/analysis.ts";
import { deckViewerTexts } from "./ui/deckViewerTexts.ts";
import { texts } from "./ui/texts.ts";
import {
  createVerifyState,
  type VerifiedSettings,
  type VerifyState,
} from "./ui/verify/logic.ts";
import { VerifyScreen } from "./ui/verify/VerifyScreen.tsx";
import "./styles.css";

interface ProgressState {
  bytesRead: number;
  totalBytes: number;
}

type Status = "idle" | "parsing" | "choosing" | "verify" | "ready" | "error";

interface PendingParse {
  summary: ParsedChatSummary;
  analysis: DeckAnalysis;
  exportMode: "single" | "full";
  initialState: VerifyState;
}

function applyVerifiedSettings(deck: Deck, settings: VerifiedSettings): Deck {
  const names = new Map(
    settings.chapters.map((chapter) => [chapter.index, chapter.name]),
  );
  return {
    ...deck,
    chapters: deck.chapters.map((chapter) => ({
      ...chapter,
      name: names.get(chapter.index) ?? chapter.name,
    })),
    segments: deck.segments.map((segment) => ({
      ...segment,
      slides: segment.slides.map((slide) =>
        slide.kind === "chapter"
          ? {
              ...slide,
              title: names.get(slide.data.chapterIndex) ?? slide.title,
              data: {
                ...slide.data,
                name: names.get(slide.data.chapterIndex) ?? slide.data.name,
              },
            }
          : slide,
      ),
    })),
  };
}

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function App() {
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [chats, setChats] = useState<TelegramChatInfo[] | null>(null);
  const [selectedChat, setSelectedChat] = useState(0);
  const [pending, setPending] = useState<PendingParse | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const pendingFileRef = useRef<File | null>(null);
  const exportModeRef = useRef<"single" | "full">("single");

  useEffect(() => {
    void ensureFontsLoaded();
    return () => {
      workerRef.current?.terminate();
    };
  }, []);

  const slide: DeckSlide | null = deck?.segments[slideIndex]?.slides[0] ?? null;

  useEffect(() => {
    if (!slide) return;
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
        0,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [slide]);

  useEffect(() => {
    if (!deck) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        setSlideIndex((index) => Math.max(0, index - 1));
      } else if (event.key === "ArrowRight") {
        setSlideIndex((index) => Math.min(deck.segments.length - 1, index + 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deck]);

  function startParse(file: File, chatIndex?: number) {
    workerRef.current?.terminate();
    setStatus("parsing");
    setProgress(null);
    setDeck(null);
    setSlideIndex(0);
    setError(null);
    setChats(null);
    setPending(null);
    pendingFileRef.current = file;

    const worker = new Worker(
      new URL("./parser/parseWorker.ts", import.meta.url),
      {
        type: "module",
      },
    );
    workerRef.current = worker;

    worker.onmessage = (message: MessageEvent<ParseResponse>) => {
      const data = message.data;
      if (data.type === "progress") {
        setProgress({ bytesRead: data.bytesRead, totalBytes: data.totalBytes });
        return;
      }
      if (data.type === "chats") {
        exportModeRef.current = "full";
        setChats(data.chats);
        setSelectedChat(data.chats[0]?.index ?? 0);
        setStatus("choosing");
        setProgress(null);
        worker.terminate();
        workerRef.current = null;
        return;
      }
      if (data.type === "error") {
        setStatus("error");
        setError(data.message);
        worker.terminate();
        workerRef.current = null;
        return;
      }
      const exportMode = exportModeRef.current;
      const initialState = createVerifyState(data.summary, {
        exportMode,
        chapters: data.analysis.chapters.chapters.map((chapter) => ({
          name: chapter.name,
        })),
        year: data.analysis.year,
      });
      setPending({
        summary: data.summary,
        analysis: data.analysis,
        exportMode,
        initialState,
      });
      setStatus("verify");
      worker.terminate();
      workerRef.current = null;
    };
    worker.onerror = () => {
      setStatus("error");
      setError("WORKER_ERROR");
      worker.terminate();
      workerRef.current = null;
    };
    worker.postMessage({
      type: "parse",
      file,
      tz: browserTimeZone(),
      ...(chatIndex === undefined ? {} : { chatIndex }),
    });
  }

  function handleFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    exportModeRef.current = "single";
    startParse(file);
  }

  function handleVerifyConfirm(settings: VerifiedSettings) {
    if (!pending) return;
    const built = buildDeck(
      pending.summary,
      settings.privacy,
      pending.analysis,
    );
    setDeck(applyVerifiedSettings(built.deck, settings));
    setSlideIndex(0);
    setPending(null);
    setStatus("ready");
  }

  async function handleExport() {
    if (!slide || exporting) return;
    setExporting(true);
    setError(null);
    try {
      await ensureFontsLoaded();
      const blob = await slideToPng(slide);
      downloadBlob(
        blob,
        `wrapped-${String(slideIndex + 1).padStart(2, "0")}.png`,
      );
    } catch {
      setError(texts.downloadFailed);
    } finally {
      setExporting(false);
    }
  }

  const percent =
    progress === null
      ? 0
      : Math.min(
          100,
          Math.round(
            (progress.bytesRead / Math.max(1, progress.totalBytes)) * 100,
          ),
        );

  return (
    <main class="shell">
      <header class="header">
        <h1>{texts.appTitle}</h1>
      </header>

      <section class="upload">
        <label class="upload-label">
          <span>{texts.uploadLabel}</span>
          <input
            type="file"
            accept=".json,application/json"
            onChange={handleFile}
          />
        </label>
        <p class="hint">{texts.uploadHint}</p>
        {status === "parsing" && (
          <div class="progress-wrap">
            <p>
              {texts.parsing}{" "}
              {progress
                ? `${texts.parsingProgress} ${progress.bytesRead} / ${progress.totalBytes} Б`
                : ""}
            </p>
            <progress
              max={100}
              value={percent}
              aria-label={texts.a11y.progress}
            />
          </div>
        )}
        {status === "choosing" && chats !== null && (
          <div class="chat-chooser">
            <p>{texts.chooseChat}</p>
            <select
              value={selectedChat}
              aria-label={texts.chooseChat}
              onChange={(event) =>
                setSelectedChat(
                  Number((event.currentTarget as HTMLSelectElement).value),
                )
              }
            >
              {chats.map((chat) => (
                <option key={chat.index} value={chat.index}>
                  {chat.name ??
                    chat.id ??
                    `${texts.chatFallback} ${chat.index + 1}`}
                </option>
              ))}
            </select>
            <button
              class="primary"
              type="button"
              onClick={() => {
                if (pendingFileRef.current) {
                  startParse(pendingFileRef.current, selectedChat);
                }
              }}
            >
              {texts.parseSelected}
            </button>
          </div>
        )}
        {status === "error" && (
          <p class="error" role="alert">
            {texts.errorPrefix} {error}
          </p>
        )}
      </section>

      {status === "verify" && pending !== null && (
        <section class="verify-wrap">
          <VerifyScreen
            key={`${pending.summary.chat.id ?? "chat"}-${pending.summary.msgCount}`}
            initialState={pending.initialState}
            onConfirm={handleVerifyConfirm}
          />
        </section>
      )}

      {slide && deck && (
        <section class="stage">
          <div class="deck-nav">
            <button
              type="button"
              aria-label={deckViewerTexts.previous}
              disabled={slideIndex === 0}
              onClick={() => setSlideIndex((index) => Math.max(0, index - 1))}
            >
              ←
            </button>
            <span class="deck-counter">
              {slideIndex + 1} / {deck.segments.length}
            </span>
            <button
              type="button"
              aria-label={deckViewerTexts.next}
              disabled={slideIndex >= deck.segments.length - 1}
              onClick={() =>
                setSlideIndex((index) =>
                  Math.min(deck.segments.length - 1, index + 1),
                )
              }
            >
              →
            </button>
          </div>
          <div class="canvas-frame">
            <canvas
              ref={canvasRef}
              width={CANONICAL_WIDTH}
              height={CANONICAL_HEIGHT}
              aria-label={texts.a11y.slideCanvas}
            />
          </div>
          <p class="sr-only">{slideToText(slide)}</p>
          <button
            class="primary"
            type="button"
            onClick={handleExport}
            disabled={exporting}
          >
            {texts.downloadPng}
          </button>
        </section>
      )}
    </main>
  );
}

const root = document.getElementById("app");
if (root) {
  render(<App />, root);
}
