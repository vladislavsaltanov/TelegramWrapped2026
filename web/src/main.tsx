import type { Deck, DeckSlide } from "@tgwrapped/contracts";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  type BackgroundRenderer,
  deckBackgroundSource,
  deckMusicSeed,
  initBackground,
  prefersReducedMotion,
} from "./background/index.ts";
import { type BuildDeckOptions, buildDeck } from "./deck/buildDeck.ts";
import { buildDemoDeck } from "./demo/index.ts";
import { copyText } from "./demo/phoneHelper.ts";
import { LinkViewer } from "./link/index.ts";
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
import {
  type CreatedLink,
  createLink,
  deleteLink,
  LinkClientError,
} from "./share/linkClient.ts";
import type { DeckAnalysis } from "./shared/analysis.ts";
import {
  createSoundtrackController,
  DEFAULT_MUSIC_SEGMENTS,
  generateSeededDefaultMusicChunkUrl,
  type SelectedTrack,
  type SoundtrackController,
  type SoundtrackSnapshot,
} from "./soundtrack/index.ts";
import {
  type ChatIdentity,
  createRestoreStore,
  type RestoreSession,
  sessionKey,
} from "./state/index.ts";
import {
  scrubStatsCheckpointForHideNames,
  scrubVerifySettingsForHideNames,
} from "./state/scrub.ts";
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
import { NowPlayingChip, TrackPicker } from "./ui/soundtrack/index.ts";
import { texts } from "./ui/texts.ts";
import {
  createVerifyState,
  periodForYear,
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
  chatIndex?: number;
}

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function deckOptionsFromSettings(settings: VerifiedSettings): BuildDeckOptions {
  return {
    chapters: settings.chapters,
    period: settings.period,
    meId: settings.meId,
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

function DeckPlayer({
  deck,
  controller,
  soundtrack,
}: {
  deck: Deck;
  controller: SoundtrackController | null;
  soundtrack: SoundtrackSnapshot;
}) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [createdLink, setCreatedLink] = useState<CreatedLink | null>(null);
  const [shareStatus, setShareStatus] = useState<
    "idle" | "creating" | "created" | "deleting" | "deleted" | "error"
  >("idle");
  const [shareError, setShareError] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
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
      source: deckBackgroundSource(deck),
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
    controller?.setSegment(index);
  }, [controller, index]);

  useEffect(() => {
    if (!controller) return;
    if (nav.frozen) controller.pause();
    else controller.resume();
  }, [controller, nav.frozen]);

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

  async function handleShare() {
    if (shareStatus === "creating" || shareStatus === "deleting") return;
    setShareStatus("creating");
    setShareError(null);
    setLinkCopied(false);
    try {
      const created = await createLink(deck);
      setCreatedLink(created);
      setShareStatus("created");
    } catch (caught) {
      setShareStatus("error");
      setShareError(
        caught instanceof LinkClientError && caught.code === "unavailable"
          ? texts.share.unavailable
          : texts.share.error,
      );
    }
  }

  async function handleCopyLink() {
    if (!createdLink) return;
    setLinkCopied(await copyText(createdLink.url));
  }

  async function handleDeleteLink() {
    if (!createdLink || shareStatus === "deleting") return;
    setShareStatus("deleting");
    setShareError(null);
    try {
      await deleteLink(createdLink.id, createdLink.deleteToken);
      setCreatedLink(null);
      setShareStatus("deleted");
    } catch (caught) {
      if (caught instanceof LinkClientError && caught.code === "not_found") {
        setCreatedLink(null);
        setShareStatus("deleted");
        return;
      }
      setShareStatus("created");
      setShareError(texts.share.error);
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
          onClick={() => {
            const willPause = !nav.frozen;
            nav.togglePause();
            if (!controller) return;
            if (willPause) controller.pause();
            else controller.resume();
          }}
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
      {soundtrack.state !== "idle" && soundtrack.state !== "loading" && (
        <NowPlayingChip
          snapshot={soundtrack}
          onTogglePause={() => {
            if (!controller) return;
            const snapshot = controller.getSnapshot();
            if (snapshot.state === "paused") {
              controller.resume();
              nav.setPaused(false);
            } else {
              controller.pause();
              nav.setPaused(true);
            }
          }}
          onNext={() => {
            controller?.next();
            nav.next();
          }}
          onToggleMute={() => controller?.toggleMute()}
        />
      )}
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
      {soundtrack.configLoaded && soundtrack.config.links && (
        <section class="share-panel" aria-label={texts.share.button}>
          <button
            class="primary"
            type="button"
            onClick={() => {
              void handleShare();
            }}
            disabled={shareStatus === "creating" || shareStatus === "deleting"}
          >
            {shareStatus === "creating"
              ? texts.share.creating
              : texts.share.button}
          </button>
          {shareStatus === "created" && createdLink && (
            <>
              <p class="hint">{texts.share.created}</p>
              <p class="share-url">{createdLink.url}</p>
              <div class="share-actions">
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyLink();
                  }}
                >
                  {linkCopied ? texts.share.copied : texts.share.copy}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleDeleteLink();
                  }}
                >
                  {texts.share.delete}
                </button>
              </div>
            </>
          )}
          {shareStatus === "deleting" && (
            <p class="hint" role="status">
              {texts.share.deleting}
            </p>
          )}
          {shareStatus === "deleted" && (
            <p class="hint" role="status">
              {texts.share.deleted}
            </p>
          )}
          {shareError !== null && (
            <p class="error" role="alert">
              {shareError}
            </p>
          )}
        </section>
      )}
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
  const soundtrackRef = useRef<SoundtrackController | null>(null);
  if (soundtrackRef.current === null) {
    soundtrackRef.current = createSoundtrackController();
  }
  const initialController = soundtrackRef.current;
  const [soundtrack, setSoundtrack] = useState<SoundtrackSnapshot>(() =>
    initialController.getSnapshot(),
  );
  const [selectedTracks, setSelectedTracks] = useState<SelectedTrack[]>([]);
  const seededMusicRef = useRef<{ seed: number; cancelled: boolean } | null>(
    null,
  );
  const generatedUrlsRef = useRef<string[]>([]);

  function stopSeededDefaultMusic() {
    if (seededMusicRef.current) seededMusicRef.current.cancelled = true;
    seededMusicRef.current = null;
    soundtrackRef.current?.clearDefaultMusicUrls();
    for (const url of generatedUrlsRef.current) URL.revokeObjectURL(url);
    generatedUrlsRef.current = [];
  }

  function ensureSeededDefaultMusic(seed: number) {
    if (seededMusicRef.current?.seed === seed) return;
    stopSeededDefaultMusic();
    const job = { seed, cancelled: false };
    seededMusicRef.current = job;
    void (async () => {
      for (let segment = 0; segment < DEFAULT_MUSIC_SEGMENTS; segment += 1) {
        if (job.cancelled || seededMusicRef.current !== job) return;
        let url: string;
        try {
          url = await generateSeededDefaultMusicChunkUrl(seed, segment);
        } catch {
          return;
        }
        if (job.cancelled || seededMusicRef.current !== job) {
          URL.revokeObjectURL(url);
          return;
        }
        generatedUrlsRef.current.push(url);
        soundtrackRef.current?.setDefaultMusicUrlForSegment(segment, url);
      }
    })();
  }

  useEffect(() => {
    if (deck) ensureSeededDefaultMusic(deckMusicSeed(deck));
    else stopSeededDefaultMusic();
  }, [deck]);

  useEffect(() => {
    void ensureFontsLoaded();
    const store = restoreStoreRef.current;
    if (store) {
      void store
        .open()
        .then(() => store.listUnfinished())
        .then((sessions) => {
          setRestoreSessions(sessions);
        })
        .catch(() => {});
    }
    return () => {
      workerRef.current?.terminate();
    };
  }, []);

  useEffect(() => {
    const controller = soundtrackRef.current;
    if (!controller) return;
    const unsubscribe = controller.subscribe((snapshot) => {
      setSoundtrack(snapshot);
      if (!snapshot.soundtrackEnabled) setSelectedTracks([]);
    });
    void controller.refreshConfig();
    return () => {
      unsubscribe();
      controller.dispose();
      if (seededMusicRef.current) seededMusicRef.current.cancelled = true;
      seededMusicRef.current = null;
      for (const url of generatedUrlsRef.current) URL.revokeObjectURL(url);
      generatedUrlsRef.current = [];
    };
  }, []);

  function startSoundtrack(tracks: SelectedTrack[]) {
    const controller = soundtrackRef.current;
    if (!controller) return;
    controller.setTracks(tracks);
    void controller.prepare();
    controller.play();
  }

  function handleTracksChange(next: SelectedTrack[]) {
    setSelectedTracks(next);
    const controller = soundtrackRef.current;
    if (!controller) return;
    controller.setTracks(next);
    void controller.prepare();
  }

  async function finishDeckBuild(
    summary: ParsedChatSummary,
    analysis: DeckAnalysis,
    settings: VerifiedSettings,
    file: File | null,
  ) {
    const store = restoreStoreRef.current;
    if (store) {
      const identity: ChatIdentity = {
        chatId: summary.chat.id,
        fileSize: file?.size ?? 0,
        messageCount: summary.msgCount,
      };
      const hiddenNames = [
        ...summary.participants.map((participant) => participant.name),
        summary.chat.name,
      ];
      const stats = settings.privacy.hideNames
        ? scrubStatsCheckpointForHideNames(
            summary.aggregates,
            analysis,
            hiddenNames,
          )
        : { aggregates: summary.aggregates, analysis };
      const savedSettings = settings.privacy.hideNames
        ? scrubVerifySettingsForHideNames(settings, hiddenNames)
        : settings;
      await store.saveStatsCheckpoint({
        identity,
        aggregates: stats.aggregates,
        analysis: stats.analysis,
      });
      await store.saveVerifyCheckpoint(identity, savedSettings);
    }
    const built = buildDeck(
      summary,
      settings.privacy,
      analysis,
      deckOptionsFromSettings(settings),
    );
    setDeck(built.deck);
    setPending(null);
    setStatus("ready");
  }

  function startParse(
    file: File,
    options: {
      chatIndex?: number;
      tz?: string;
      verified?: VerifiedSettings;
    } = {},
  ) {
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
      worker.terminate();
      workerRef.current = null;
      if (options.verified) {
        const verified = options.verified;
        const period = periodForYear(
          verified.period.year,
          data.summary.lastMessageDay,
        );
        void finishDeckBuild(
          data.summary,
          data.analysis,
          { ...verified, period },
          file,
        );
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
        ...(options.chatIndex === undefined
          ? {}
          : { chatIndex: options.chatIndex }),
      });
      setStatus("verify");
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
      tz: options.tz ?? browserTimeZone(),
      ...(options.chatIndex === undefined
        ? {}
        : { chatIndex: options.chatIndex }),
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
    startSoundtrack(selectedTracks);
    const file = pendingFileRef.current;
    if (file && settings.tz !== pending.summary.tz) {
      startParse(file, {
        tz: settings.tz,
        verified: settings,
        ...(pending.chatIndex === undefined
          ? {}
          : { chatIndex: pending.chatIndex }),
      });
      return;
    }
    void finishDeckBuild(pending.summary, pending.analysis, settings, file);
  }

  function handleRestoreContinue(session: RestoreSession) {
    const stats = session.stats;
    startSoundtrack([]);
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
    if (!stats) return;
    const settings = session.verify;
    const privacy = settings?.privacy ?? {
      hideNames: false,
      hideQuotes: true,
      hideDates: false,
    };
    const built = buildDeck(
      summary,
      privacy,
      stats.analysis,
      settings ? deckOptionsFromSettings(settings) : {},
    );
    setDeck(built.deck);
    setPending(null);
    setRestoreSessions([]);
    setStatus("ready");
  }

  function handleRestoreDelete(session: RestoreSession) {
    void (async () => {
      await restoreStoreRef.current?.deleteSession(session.identity);
      setRestoreSessions((sessions) =>
        sessions.filter(
          (item) => sessionKey(item.identity) !== sessionKey(session.identity),
        ),
      );
    })();
  }

  function handleWatchDemo() {
    startSoundtrack([]);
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
          onWatchDemo={handleWatchDemo}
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
                  startParse(pendingFileRef.current, {
                    chatIndex: selectedChat,
                  });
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
          <TrackPicker
            enabled={soundtrack.soundtrackEnabled}
            selected={selectedTracks}
            onChange={handleTracksChange}
            prefetchStatus={
              soundtrack.state === "loading"
                ? "loading"
                : soundtrack.ready && selectedTracks.length > 0
                  ? "ready"
                  : "idle"
            }
          />
        </section>
      )}

      {status === "ready" && deck !== null && (
        <DeckPlayer
          deck={deck}
          controller={soundtrackRef.current}
          soundtrack={soundtrack}
        />
      )}
    </main>
  );
}

const root = document.getElementById("app");
if (root) {
  const isLinkView =
    typeof window !== "undefined" && window.location.pathname.startsWith("/w/");
  render(isLinkView ? <LinkViewer /> : <App />, root);
}
