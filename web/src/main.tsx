import type { Deck } from "@tgwrapped/contracts";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { type BuildDeckOptions, buildDeck } from "./deck/buildDeck.ts";
import { buildDemoDeck, buildDemoDmDeck } from "./demo/index.ts";
import { LinkViewer } from "./link/index.ts";
import { getDefaultNlpStore } from "./nlp/nlpStore.ts";
import type { NlpSampleItem } from "./nlp/sampler.ts";
import type {
  ParsedChatSummary,
  TelegramChatInfo,
} from "./parser/parseTelegram.ts";
import type { ParseResponse } from "./parser/protocol.ts";
import { ensureFontsLoaded } from "./render/fonts.ts";
import type { DeckAnalysis } from "./shared/analysis.ts";
import { deckMusicSeed } from "./shared/seed.ts";
import {
  createSoundtrackController,
  DEFAULT_MUSIC_SEGMENTS,
  generateSeededDefaultMusicChunkUrl,
  isValidTrackSelection,
  MIN_SELECTED_TRACKS,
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
import { DeckPlayer } from "./ui/deck/DeckPlayer.tsx";
import { ExportSteps, PhoneOpenOnComputer } from "./ui/demo/index.ts";
import { NlpAnalysisScreen } from "./ui/nlp/NlpAnalysisScreen.tsx";
import { RestorePrompt } from "./ui/restore/index.ts";
import { TrackPicker } from "./ui/soundtrack/index.ts";
import { soundtrackTexts } from "./ui/soundtrack/soundtrackTexts.ts";
import {
  FlowShell,
  ProcessingScreen,
  StartScreen,
} from "./ui/start/StartScreen.tsx";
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

type Status =
  "idle" | "parsing" | "choosing" | "verify" | "analysis" | "ready" | "error";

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

function deckOptionsFromSettings(
  settings: VerifiedSettings,
  tracks: readonly SelectedTrack[] = [],
): BuildDeckOptions {
  return {
    chapters: settings.chapters,
    period: settings.period,
    meId: settings.meId,
    ...(settings.hideTypoOfYear !== undefined
      ? { hideTypoOfYear: settings.hideTypoOfYear }
      : {}),
    tracks: tracks.map((track) => ({
      id: track.id,
      title: track.title,
      artist: track.artist,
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

function App() {
  const [status, setStatus] = useState<Status>("idle");
  const [demoScreen, setDemoScreen] = useState<
    "landing" | "instructions" | "phone"
  >("landing");
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [nlpSample, setNlpSample] = useState<NlpSampleItem[] | null>(null);
  const [nlpChatKey, setNlpChatKey] = useState<string | null>(null);
  // Mirrors of the two above so the async deck build can decide whether the
  // analysis step applies without waiting for a re-render.
  const nlpSampleRef = useRef<NlpSampleItem[] | null>(null);
  const nlpChatKeyRef = useRef<string | null>(null);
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

  // Preloads and arms the soundtrack without starting playback: music must
  // only begin once the slide show itself is on screen (not during the AI
  // analysis step). A custom soundtrack needs at least 5 tracks; an incomplete
  // selection falls back to the generated score.
  function prepareSoundtrack(tracks: SelectedTrack[]) {
    const controller = soundtrackRef.current;
    if (!controller) return;
    controller.setTracks(isValidTrackSelection(tracks.length) ? tracks : []);
    void controller.prepare();
  }

  function handleTracksChange(next: SelectedTrack[]) {
    setSelectedTracks(next);
    const controller = soundtrackRef.current;
    if (!controller) return;
    controller.setTracks(isValidTrackSelection(next.length) ? next : []);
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
      deckOptionsFromSettings(settings, selectedTracks),
    );
    setDeck(built.deck);
    setPending(null);
    // The tone analysis runs before the show, so its findings are already in
    // the deck by the time the first slide appears.
    const snapshot = soundtrackRef.current?.getSnapshot();
    const analysisStep =
      snapshot?.configLoaded === true &&
      snapshot.config.serverNlp &&
      nlpChatKeyRef.current !== null &&
      (nlpSampleRef.current?.length ?? 0) > 0;
    setStatus(analysisStep ? "analysis" : "ready");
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
    nlpSampleRef.current = null;
    nlpChatKeyRef.current = null;
    setNlpSample(null);
    setNlpChatKey(null);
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
      const nextSample = data.nlpSample ?? null;
      const nextKey = `${data.summary.chat.id ?? "chat"}|${data.analysis.year}`;
      nlpSampleRef.current = nextSample;
      nlpChatKeyRef.current = nextKey;
      setNlpSample(nextSample);
      setNlpChatKey(nextKey);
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

  function handleFileObject(file: File) {
    exportModeRef.current = "single";
    startParse(file);
  }

  function handleVerifyConfirm(settings: VerifiedSettings) {
    if (!pending) return;
    if (!isValidTrackSelection(selectedTracks.length)) return;
    prepareSoundtrack(selectedTracks);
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
    nlpSampleRef.current = null;
    nlpChatKeyRef.current = null;
    setNlpSample(null);
    setNlpChatKey(null);
    const stats = session.stats;
    prepareSoundtrack([]);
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
      settings
        ? deckOptionsFromSettings(settings, selectedTracks)
        : {
            tracks: selectedTracks.map((t) => ({
              id: t.id,
              title: t.title,
              artist: t.artist,
            })),
          },
    );
    setDeck(built.deck);
    setPending(null);
    setRestoreSessions([]);
    // A restored session can still carry an unfinished (or finished) tone
    // analysis in IndexedDB. Route through the pre-deck step so it can be
    // resumed or applied instead of silently dropping the checkpoint.
    const snapshot = soundtrackRef.current?.getSnapshot();
    const nlpEnabled =
      snapshot?.configLoaded === true && snapshot.config.serverNlp;
    const chatKey = `${summary.chat.id ?? "chat"}|${stats.analysis.year}`;
    if (!nlpEnabled) {
      setStatus("ready");
      return;
    }
    void (async () => {
      const record = await getDefaultNlpStore()
        .get(chatKey)
        .catch(() => null);
      if (record === null) {
        setStatus("ready");
        return;
      }
      nlpChatKeyRef.current = chatKey;
      nlpSampleRef.current = [];
      setNlpChatKey(chatKey);
      setNlpSample([]);
      setStatus("analysis");
    })();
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

  function handleWatchDemo(mode: "group" | "dm" = "group") {
    nlpSampleRef.current = null;
    nlpChatKeyRef.current = null;
    setNlpSample(null);
    setNlpChatKey(null);
    prepareSoundtrack([]);
    setDeck(mode === "dm" ? buildDemoDmDeck() : buildDemoDeck());
    setPending(null);
    setStatus("ready");
  }

  function handleMakeOwn() {
    setDemoScreen("landing");
    fileInputRef.current?.focus();
    fileInputRef.current?.scrollIntoView({ block: "center" });
  }

  function handleShowPhone() {
    setDemoScreen("phone");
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

  const errorText = error === null ? null : `${texts.errorPrefix} ${error}`;
  const restoreNode =
    restoreSessions.length > 0 ? (
      <RestorePrompt
        sessions={restoreSessions}
        onContinue={handleRestoreContinue}
        onDelete={handleRestoreDelete}
      />
    ) : null;
  const startScreen = (
    <StartScreen
      onWatchDemo={handleWatchDemo}
      onShowInstructions={() => setDemoScreen("instructions")}
      onShowPhone={handleShowPhone}
      onFile={handleFileObject}
      inputRef={fileInputRef}
      error={status === "error" ? errorText : null}
      restore={status === "idle" ? restoreNode : null}
    />
  );

  return (
    <>
      {status === "idle" && demoScreen === "landing" && startScreen}
      {status === "error" && startScreen}
      {status === "idle" && demoScreen === "instructions" && (
        <FlowShell>
          <ExportSteps
            onBack={() => setDemoScreen("landing")}
            onMakeOwn={handleMakeOwn}
          />
        </FlowShell>
      )}
      {status === "idle" && demoScreen === "phone" && (
        <FlowShell>
          <PhoneOpenOnComputer
            shareUrl={typeof window === "undefined" ? "" : window.location.href}
            onWatchDemo={handleWatchDemo}
            onMakeOwn={handleMakeOwn}
            onBack={() => setDemoScreen("landing")}
          />
        </FlowShell>
      )}
      {status === "parsing" && (
        <ProcessingScreen
          percent={percent}
          bytesRead={progress?.bytesRead ?? null}
          totalBytes={progress?.totalBytes ?? null}
        />
      )}
      {status === "choosing" && chats !== null && (
        <ProcessingScreen
          percent={100}
          choosing={{
            chats,
            selected: selectedChat,
            onSelect: setSelectedChat,
            onConfirm: () => {
              if (pendingFileRef.current) {
                startParse(pendingFileRef.current, {
                  chatIndex: selectedChat,
                });
              }
            },
            chooseText: texts.chooseChat,
            parseText: texts.parseSelected,
            fallback: texts.chatFallback,
          }}
        />
      )}
      {status === "verify" && pending !== null && (
        <FlowShell>
          <section class="verify-wrap">
            <VerifyScreen
              key={`${pending.summary.chat.id ?? "chat"}-${pending.summary.msgCount}`}
              initialState={pending.initialState}
              onConfirm={handleVerifyConfirm}
              confirmDisabled={
                soundtrack.soundtrackEnabled &&
                !isValidTrackSelection(selectedTracks.length)
              }
              confirmHint={
                soundtrack.soundtrackEnabled &&
                !isValidTrackSelection(selectedTracks.length)
                  ? soundtrackTexts.picker.minNotReached(
                      MIN_SELECTED_TRACKS,
                      selectedTracks.length,
                    )
                  : null
              }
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
        </FlowShell>
      )}
      {status === "analysis" && deck !== null && nlpChatKey !== null && (
        <NlpAnalysisScreen
          deck={deck}
          sample={nlpSample ?? []}
          sessionKey={nlpChatKey}
          onApplyDeck={setDeck}
          onContinue={() => setStatus("ready")}
        />
      )}
      {status === "ready" && deck !== null && (
        <main class="shell shell--deck">
          <DeckPlayer
            deck={deck}
            controller={soundtrackRef.current}
            soundtrack={soundtrack}
          />
        </main>
      )}
    </>
  );
}

const root = document.getElementById("app");
if (root) {
  const isLinkView =
    typeof window !== "undefined" && window.location.pathname.startsWith("/w/");
  render(isLinkView ? <LinkViewer /> : <App />, root);
}
