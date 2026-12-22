import type { Deck, DeckSlide } from "@tgwrapped/contracts";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  type BackgroundRenderer,
  initBackground,
  prefersReducedMotion,
} from "./background/index.ts";
import { buildDeck } from "./deck/buildDeck.ts";
import { buildDemoDeck } from "./demo/index.ts";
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
import {
  DemoLanding,
  ExportSteps,
  PhoneOpenOnComputer,
} from "./ui/demo/index.ts";
import {
  carouselProps,
  DeckNavigationAnnouncer,
  navigationTexts,
  pauseButtonLabel,
  slideProps,
  useDeckNavigation,
} from "./ui/navigation/index.ts";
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

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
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

function DeckPlayer({ deck }: { deck: Deck }) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const backgroundRef = useRef<HTMLCanvasElement>(null);
  const backgroundRendererRef = useRef<BackgroundRenderer | null>(null);
  const riddleIndices = deck.segments
    .map((segment, index) =>
      segment.slides.some((item) => item.kind === "riddle") ? index : -1,
    )
    .filter((index) => index >= 0);
  const reducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nav = useDeckNavigation({
    count: deck.segments.length,
    riddleIndices,
    segmentDurationMs: 30_000,
    riddleRevealMs: 15_000,
    reducedMotion,
    getSlideTitle: (index) => deck.segments[index]?.slides[0]?.title ?? null,
  });
  const index = nav.state.index;
  const slide: DeckSlide | null = deck.segments[index]?.slides[0] ?? null;
  const riddleRevealed = nav.state.riddlePhase === "revealed";

  useEffect(() => {
    const canvas = backgroundRef.current;
    if (!canvas || typeof window === "undefined") return;
    const renderer = initBackground(canvas, {
      source: {
        chatId: deck.chatTitle,
        year: deck.year,
        period: `${deck.period.from}..${deck.period.to}`,
      },
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio,
      reducedMotion: prefersReducedMotion(),
    });
    backgroundRendererRef.current = renderer;
    canvas.style.background = renderer.getCssGradient();
    const onResize = () => {
      renderer.resize(
        window.innerWidth,
        window.innerHeight,
        window.devicePixelRatio,
      );
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      backgroundRendererRef.current = null;
      renderer.dispose();
    };
  }, [deck]);

  useEffect(() => {
    const renderer = backgroundRendererRef.current;
    if (!renderer) return;
    if (nav.frozen) renderer.pause();
    else renderer.resume();
  }, [nav.frozen]);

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
        slide.kind === "riddle" && !riddleRevealed
          ? 0
          : slide.kind === "riddle"
            ? 1
            : 0,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [slide, riddleRevealed]);

  async function handleExport() {
    if (!slide || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      await ensureFontsLoaded();
      const blob = await slideToPng(slide);
      downloadBlob(blob, `wrapped-${String(index + 1).padStart(2, "0")}.png`);
    } catch {
      setExportError(texts.downloadFailed);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section class="stage" {...carouselProps()}>
      <canvas ref={backgroundRef} class="background-canvas" />
      <div class="deck-nav">
        <button
          type="button"
          aria-label={navigationTexts.previous}
          disabled={!nav.canPrev}
          onClick={nav.prev}
        >
          ←
        </button>
        <span class="deck-counter">
          {index + 1} / {deck.segments.length}
        </span>
        <button
          type="button"
          aria-label={navigationTexts.next}
          disabled={!nav.canNext}
          onClick={nav.next}
        >
          →
        </button>
        <button
          class="deck-pause"
          type="button"
          aria-label={pauseButtonLabel(nav.state)}
          onClick={nav.togglePause}
        >
          {nav.state.paused ? "▶" : "⏸"}
        </button>
      </div>
      <div
        class="deck-surface"
        onPointerDown={nav.handlers.onPointerDown}
        onPointerUp={nav.handlers.onPointerUp}
        onPointerCancel={nav.handlers.onPointerCancel}
        onWheel={nav.handlers.onWheel}
      >
        <div
          class="canvas-frame"
          {...slideProps(index, deck.segments.length, slide?.title ?? null)}
        >
          <canvas
            ref={canvasRef}
            width={CANONICAL_WIDTH}
            height={CANONICAL_HEIGHT}
            aria-label={texts.a11y.slideCanvas}
          />
        </div>
      </div>
      <p class="sr-only">{slide ? slideToText(slide) : ""}</p>
      {exportError !== null && (
        <p class="error" role="alert">
          {exportError}
        </p>
      )}
      <button
        class="primary"
        type="button"
        onClick={handleExport}
        disabled={exporting}
      >
        {texts.downloadPng}
      </button>
      <DeckNavigationAnnouncer text={nav.announcerText} />
    </section>
  );
}

function App() {
  const [status, setStatus] = useState<Status>("idle");
  const [demoScreen, setDemoScreen] = useState<
    "landing" | "instructions" | "phone"
  >(() =>
    typeof window !== "undefined" && window.innerWidth <= 640
      ? "phone"
      : "landing",
  );
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chats, setChats] = useState<TelegramChatInfo[] | null>(null);
  const [selectedChat, setSelectedChat] = useState(0);
  const [pending, setPending] = useState<PendingParse | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const pendingFileRef = useRef<File | null>(null);
  const exportModeRef = useRef<"single" | "full">("single");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void ensureFontsLoaded();
    return () => {
      workerRef.current?.terminate();
    };
  }, []);

  function startParse(file: File, chatIndex?: number) {
    workerRef.current?.terminate();
    setStatus("parsing");
    setProgress(null);
    setDeck(null);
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
    setPending(null);
    setStatus("ready");
  }

  function handleWatchDemo() {
    setDeck(buildDemoDeck());
    setPending(null);
    setStatus("ready");
  }

  function handleMakeOwn() {
    setDemoScreen("landing");
    fileInputRef.current?.focus();
    fileInputRef.current?.scrollIntoView({ block: "center" });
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
      {status !== "idle" && (
        <header class="header">
          <h1>{texts.appTitle}</h1>
        </header>
      )}

      {status === "idle" && demoScreen === "landing" && (
        <DemoLanding
          onWatchDemo={handleWatchDemo}
          onMakeOwn={handleMakeOwn}
          onShowInstructions={() => setDemoScreen("instructions")}
        />
      )}
      {status === "idle" && demoScreen === "instructions" && (
        <ExportSteps
          onBack={() => setDemoScreen("landing")}
          onMakeOwn={handleMakeOwn}
        />
      )}
      {status === "idle" && demoScreen === "phone" && (
        <PhoneOpenOnComputer
          shareUrl={typeof window === "undefined" ? "" : window.location.href}
          onMakeOwn={handleMakeOwn}
          onBack={() => setDemoScreen("landing")}
        />
      )}

      <section class="upload">
        <label class="upload-label">
          <span>{texts.uploadLabel}</span>
          <input
            ref={fileInputRef}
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

      {status === "ready" && deck !== null && <DeckPlayer deck={deck} />}
    </main>
  );
}

const root = document.getElementById("app");
if (root) {
  render(<App />, root);
}
