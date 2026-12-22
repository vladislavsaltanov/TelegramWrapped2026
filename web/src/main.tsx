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
  type ChatIdentity,
  createRestoreStore,
  type RestoreSession,
  sessionKey,
} from "./state/index.ts";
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
import { RestorePrompt } from "./ui/restore/index.ts";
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

function summaryFromRestore(session: RestoreSession): ParsedChatSummary | null {
  const stats = session.stats;
  if (!stats) return null;
  const { aggregates, analysis } = stats;
  const yearAgg =
    aggregates.years[String(analysis.year)] ??
    Object.values(aggregates.years)[0];
  if (!yearAgg) return null;
  const names = analysis.mirror.participants;
  const participants = Object.entries(yearAgg.participants)
    .sort(
      ([aId, a], [bId, b]) =>
        b.msgCount - a.msgCount || (aId < bId ? -1 : aId > bId ? 1 : 0),
    )
    .slice(0, 50)
    .map(([id, info], index) => ({
      id,
      name: names[index]?.name ?? null,
      msgCount: info.msgCount,
    }));
  return {
    chat: {
      id: session.identity.chatId,
      name: null,
      type: null,
      kind: aggregates.meta.chatKind,
    },
    tz: aggregates.meta.tz,
    msgCount: yearAgg.msgCount,
    activeDays: yearAgg.activeDays,
    participantCount: participants.length,
    firstMessage:
      aggregates.meta.firstMessageDay.length > 0
        ? { day: aggregates.meta.firstMessageDay, authorId: null }
        : null,
    firstMessageDay:
      aggregates.meta.firstMessageDay.length > 0
        ? aggregates.meta.firstMessageDay
        : null,
    lastMessageDay:
      aggregates.meta.lastMessageDay.length > 0
        ? aggregates.meta.lastMessageDay
        : null,
    participants,
    meId: null,
    aggregates,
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
  const [restoreSessions, setRestoreSessions] = useState<RestoreSession[]>([]);
  const restoreStoreRef = useRef<ReturnType<typeof createRestoreStore> | null>(
    null,
  );
  if (restoreStoreRef.current === null) {
    restoreStoreRef.current = createRestoreStore();
  }
  const workerRef = useRef<Worker | null>(null);
  const pendingFileRef = useRef<File | null>(null);
  const exportModeRef = useRef<"single" | "full">("single");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void ensureFontsLoaded();
    const store = restoreStoreRef.current;
    if (store) {
      void store
        .open()
        .then(() => store.listUnfinished())
        .then((sessions) => setRestoreSessions(sessions))
        .catch(() => {});
    }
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

  async function handleVerifyConfirm(settings: VerifiedSettings) {
    if (!pending) return;
    const built = buildDeck(
      pending.summary,
      settings.privacy,
      pending.analysis,
    );
    const identity: ChatIdentity = {
      chatId: pending.summary.chat.id,
      fileSize: pendingFileRef.current?.size ?? 0,
      messageCount: pending.summary.msgCount,
    };
    const store = restoreStoreRef.current;
    if (store) {
      await store.saveStatsCheckpoint({
        identity,
        aggregates: pending.summary.aggregates,
        analysis: pending.analysis,
      });
      await store.saveVerifyCheckpoint(identity, settings);
    }
    setDeck(applyVerifiedSettings(built.deck, settings));
    setPending(null);
    setStatus("ready");
  }

  function handleRestoreContinue(session: RestoreSession) {
    const summary = summaryFromRestore(session);
    if (!summary) {
      void restoreStoreRef.current?.deleteSession(session.identity);
      setRestoreSessions((sessions) =>
        sessions.filter(
          (item) => sessionKey(item.identity) !== sessionKey(session.identity),
        ),
      );
      return;
    }
    const stats = session.stats;
    if (!stats) return;
    const privacy = session.verify?.privacy ?? {
      hideNames: false,
      hideQuotes: true,
      hideDates: false,
    };
    const built = buildDeck(summary, privacy, stats.analysis);
    setDeck(
      session.verify
        ? applyVerifiedSettings(built.deck, session.verify)
        : built.deck,
    );
    setPending(null);
    setRestoreSessions([]);
    setStatus("ready");
  }

  function handleRestoreDelete(session: RestoreSession) {
    void restoreStoreRef.current?.deleteSession(session.identity);
    setRestoreSessions((sessions) =>
      sessions.filter(
        (item) => sessionKey(item.identity) !== sessionKey(session.identity),
      ),
    );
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

      {status === "idle" && restoreSessions.length > 0 && (
        <RestorePrompt
          sessions={restoreSessions}
          onContinue={handleRestoreContinue}
          onDelete={handleRestoreDelete}
        />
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
