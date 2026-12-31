import type { Deck, DeckSlide } from "@tgwrapped/contracts";
import { useEffect, useRef, useState } from "preact/hooks";
import { copyText } from "../../demo/phoneHelper.ts";
import { downloadBlob, slideToPng } from "../../render/exportPng.ts";
import { ensureFontsLoaded } from "../../render/fonts.ts";
import { slideToText } from "../../render/renderSlide.ts";
import {
  type CreatedLink,
  createLink,
  deleteLink,
  LinkClientError,
} from "../../share/linkClient.ts";
import { deckMusicSeed } from "../../shared/seed.ts";
import {
  CROSSFADE_MS,
  type SoundtrackController,
  type SoundtrackSnapshot,
} from "../../soundtrack/controller.ts";
import {
  ClickSparkLayer,
  GrainGradient,
  IconClose,
  IconDownload,
  IconPause,
  IconPlay,
  IconVolume,
  IconVolumeMute,
  SpecularButton,
  type ThermalLayout,
  type ThermalPaletteName,
  WakeSlider,
} from "../fx/index.ts";
import {
  carouselProps,
  DeckNavigationAnnouncer,
  pauseButtonLabel,
  slideProps,
  useDeckNavigation,
} from "../navigation/index.ts";
import { soundtrackTexts } from "../soundtrack/soundtrackTexts.ts";
import { texts } from "../texts.ts";
import { ReceiptsTables, RecordsLibraryPanel } from "./RecordsLibraryPanel.tsx";
import { SlideDom, slideActCount, slideBeatDurationsMs } from "./SlideDom.tsx";

export interface DeckPlayerProps {
  deck: Deck;
  controller: SoundtrackController | null;
  soundtrack: SoundtrackSnapshot;
  variant?: "owner" | "shared";
}

function slideTheme(slide: DeckSlide | null): {
  palette: ThermalPaletteName;
  layout: ThermalLayout;
} {
  if (!slide) return { palette: "pine-champagne", layout: "top-bottom" };
  switch (slide.kind) {
    case "prologue":
      return { palette: "pine-champagne", layout: "top-bottom" };
    case "chapter":
      return { palette: "winter-twilight", layout: "diagonal" };
    case "riddle":
      return { palette: "winter-twilight", layout: "halo" };
    case "spikeDay":
      return { palette: "hearth-coral", layout: "diagonal" };
    case "words":
      return { palette: "hearth-coral", layout: "edges" };
    case "mirror":
      return { palette: "winter-twilight", layout: "top-bottom" };
    case "record":
      return { palette: "holo-foil", layout: "edges" };
    case "finale":
      return { palette: "pine-champagne", layout: "top-bottom" };
    default:
      return { palette: "pine-champagne", layout: "edges" };
  }
}

export function DeckPlayer({
  deck,
  controller,
  soundtrack,
  variant = "owner",
}: DeckPlayerProps) {
  const shared = variant === "shared";
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportDone, setExportDone] = useState(false);
  const [createdLink, setCreatedLink] = useState<CreatedLink | null>(null);
  const [shareStatus, setShareStatus] = useState<
    "idle" | "creating" | "created" | "deleting" | "deleted" | "error"
  >("idle");
  const [shareError, setShareError] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [shareToastOpen, setShareToastOpen] = useState(false);

  const [revealedScratches, setRevealedScratches] = useState<
    ReadonlySet<string>
  >(() => new Set<string>());
  const [riddleChoices, setRiddleChoices] = useState<Record<string, string>>(
    {},
  );
  const [selectedMirrorId, setSelectedMirrorId] = useState<string | null>(null);

  // Flat story: every act of every slide becomes its own sub-slide, so one
  // press of → always means "the next idea" (owner rule: Spotify-style, one
  // idea per screen, no hidden beats inside a slide).
  const flatBySegment = deck.segments.map((segment) => {
    const entries: Array<{
      slide: DeckSlide;
      actIndex: number;
      durationMs: number;
    }> = [];
    for (const item of segment.slides) {
      const count = slideActCount(item, deck.mode);
      const durations = slideBeatDurationsMs(item, deck.mode);
      for (let act = 0; act < count; act += 1) {
        entries.push({
          slide: item,
          actIndex: act,
          durationMs: durations[act] ?? 10_000,
        });
      }
    }
    return entries;
  });
  const segmentSlideCounts = flatBySegment.map((entries) =>
    Math.max(1, entries.length),
  );
  const subSlideDurationsMs = flatBySegment.map((entries) =>
    entries.map((entry) => entry.durationMs),
  );
  const riddleSubIndices = flatBySegment.map((entries) =>
    entries
      .map((entry, subIndex) => (entry.slide.kind === "riddle" ? subIndex : -1))
      .filter((subIndex) => subIndex >= 0),
  );
  const riddleIndices = deck.segments
    .map((_segment, index) =>
      (riddleSubIndices[index]?.length ?? 0) > 0 ? index : -1,
    )
    .filter((index) => index >= 0);

  const nav = useDeckNavigation({
    count: deck.segments.length,
    segmentSlideCounts,
    subSlideDurationsMs,
    riddleIndices,
    riddleSubIndices,
    segmentDurationMs: 30_000,
    riddleRevealMs: 15_000,
    getSlideTitle: (segmentIndex, subIndex = 0) =>
      flatBySegment[segmentIndex]?.[subIndex]?.slide.title ??
      deck.segments[segmentIndex]?.slides[0]?.title ??
      null,
  });

  const [recordsPanelMode, setRecordsPanelMode] = useState<
    "showcase" | "other" | null
  >(null);
  const pausedBeforeRecordsRef = useRef<boolean | null>(null);

  const openRecordsPanel = (mode: "showcase" | "other") => {
    if (recordsPanelMode === null) {
      pausedBeforeRecordsRef.current = nav.state.paused;
    }
    if (!nav.state.paused) nav.setPaused(true);
    setRecordsPanelMode(mode);
  };

  const closeRecordsPanel = () => {
    setRecordsPanelMode(null);
    const prev = pausedBeforeRecordsRef.current;
    pausedBeforeRecordsRef.current = null;
    if (prev !== null && nav.state.paused !== prev) {
      nav.setPaused(prev);
    }
  };

  useEffect(() => {
    if (recordsPanelMode === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      const prev = pausedBeforeRecordsRef.current;
      pausedBeforeRecordsRef.current = null;
      setRecordsPanelMode(null);
      if (prev !== null) nav.setPaused(prev);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recordsPanelMode, nav]);

  const index = nav.state.index;
  const subIndex = nav.state.subIndex;
  const flatEntries = flatBySegment[index] ?? [];
  const currentEntry =
    flatEntries[Math.min(Math.max(0, subIndex), flatEntries.length - 1)] ??
    null;
  const slide: DeckSlide | null =
    currentEntry?.slide ?? deck.segments[index]?.slides[0] ?? null;
  const actIndex = currentEntry?.actIndex ?? 0;
  const slideKey = `${slide?.id ?? "none"}:${actIndex}`;
  const totalSegments = deck.segments.length;
  const volumePercent = Math.round(soundtrack.volume * 100);
  const theme = slideTheme(slide);
  const deckSeed = deckMusicSeed(deck);
  const isPlayingAudio =
    soundtrack.state === "playing" || soundtrack.state === "default";
  const isMuted = soundtrack.muted || volumePercent === 0;

  // Show Dynamic Island track pill ONLY when a custom (non-default) track is
  // active. It appears immediately whenever the track changes, stays 7 s and
  // hides itself; a track that simply continues across slides does not re-show.
  const customTrack =
    soundtrack.mode !== "default" && soundtrack.currentTrack !== null
      ? soundtrack.currentTrack
      : null;
  const islandTrackKey = customTrack ? customTrack.id : null;
  const [islandVisible, setIslandVisible] = useState(false);
  const lastIslandTrackRef = useRef<string | null>(null);
  useEffect(() => {
    if (islandTrackKey === null) {
      lastIslandTrackRef.current = null;
      setIslandVisible(false);
      return;
    }
    if (islandTrackKey === lastIslandTrackRef.current) return;
    lastIslandTrackRef.current = islandTrackKey;
    setIslandVisible(true);
    const timer = window.setTimeout(() => setIslandVisible(false), 7_000);
    return () => window.clearTimeout(timer);
  }, [islandTrackKey]);

  // The export circle appears earlier now (1.5 s into the slide), or
  // immediately when paused / revealed / on finale so exploring never waits.
  const nearSlideEnd =
    nav.state.elapsedMs >= 1_500 ||
    nav.state.paused ||
    nav.state.finished ||
    slide?.kind === "finale" ||
    nav.state.riddlePhase === "revealed";

  // Finale wishes (last beat of the finale): the infinite default loop plays
  // instead of the per-slide tracks.
  const onWishesSlide = slide?.kind === "finale" && actIndex >= 2;

  // Slide transition without duplicating DOM: keep rendering the previous
  // slide for a short exit beat, then swap to the new slide so its own enter
  // animations run from mount. Never two .deck-slide trees at once.
  const [shown, setShown] = useState({
    key: slideKey,
    slide,
    actIndex,
    index,
    subIndex,
    leaving: false,
  });
  const latestRef = useRef({ key: slideKey, slide, actIndex, index, subIndex });
  latestRef.current = { key: slideKey, slide, actIndex, index, subIndex };
  const leaveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (leaveTimerRef.current !== null) return;
    if (slideKey === shown.key) return;
    setShown((prev) => ({ ...prev, leaving: true }));
    // Throttled: rapid key taps never postpone the swap indefinitely.
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null;
      setShown({ ...latestRef.current, leaving: false });
    }, 150);
  }, [slideKey, shown.key]);
  useEffect(
    () => () => {
      if (leaveTimerRef.current !== null) clearTimeout(leaveTimerRef.current);
    },
    [],
  );

  const viewSlide = shown.slide;
  const viewActIndex = shown.actIndex;
  const viewIndex = shown.index;
  const viewSubIndex = shown.subIndex;
  const viewKey = shown.key;
  const viewLeaving = shown.leaving;

  useEffect(() => {
    document.body.classList.add("deck-open");
    return () => document.body.classList.remove("deck-open");
  }, []);

  const audioPaused = nav.state.paused;
  const audioPausedRef = useRef(audioPaused);
  audioPausedRef.current = audioPaused;

  useEffect(() => {
    controller?.setSegment(index);
  }, [controller, index]);

  // Sync the track crossfade with the slide change: start switching the
  // segment track CROSSFADE_MS before the last beat of the segment ends so the
  // new track is fully faded in exactly when the next slide appears.
  useEffect(() => {
    if (!controller) return;
    const st = nav.state;
    if (
      st.mode !== "autoplay" ||
      st.paused ||
      st.finished ||
      st.riddlePhase === "hidden"
    ) {
      return;
    }
    if (index >= totalSegments - 1) return;
    const subCount = segmentSlideCounts[index] ?? 1;
    if (subIndex < subCount - 1) return;
    const pageMs = subSlideDurationsMs[index]?.[subIndex] ?? 30_000 / subCount;
    if (pageMs - st.elapsedMs > CROSSFADE_MS) return;
    controller.setSegment(index + 1);
  }, [
    controller,
    index,
    subIndex,
    totalSegments,
    segmentSlideCounts,
    subSlideDurationsMs,
    nav.state.elapsedMs,
    nav.state.mode,
    nav.state.paused,
    nav.state.finished,
    nav.state.riddlePhase,
  ]);

  useEffect(() => {
    controller?.setDefaultLoop(onWishesSlide);
  }, [controller, onWishesSlide]);

  // Music starts only together with the slide show (this component mounts
  // when the deck opens, after the pre-deck AI analysis step). If the tracks
  // are still loading, play() arms playback to begin as soon as they are ready.
  // Only an explicit pause freezes the audio: waiting for a riddle answer or
  // reaching the finale must not silence the soundtrack.
  useEffect(() => {
    if (!controller) return;
    if (audioPaused) {
      controller.pause();
      return;
    }
    if (!controller.play()) {
      void controller.prepare().then(() => {
        if (!audioPausedRef.current) controller.play();
      });
    }
  }, [controller, audioPaused]);

  useEffect(() => {
    if (!exportDone) return;
    const timer = setTimeout(() => setExportDone(false), 2600);
    return () => clearTimeout(timer);
  }, [exportDone]);

  async function handleExport() {
    if (!slide || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      await ensureFontsLoaded();
      const blob = await slideToPng(viewSlide ?? slide);
      downloadBlob(blob, `wrapped-${String(index + 1).padStart(2, "0")}.png`);
      setExportDone(true);
    } catch {
      setExportError(texts.downloadFailed);
    } finally {
      setExporting(false);
    }
  }

  function handleMuteClick() {
    if (!controller) return;
    if (
      shared &&
      soundtrack.state !== "default" &&
      soundtrack.state !== "playing"
    ) {
      if (!controller.play()) {
        void controller.prepare().then(() => {
          controller.play();
        });
      }
      return;
    }
    controller.toggleMute();
  }

  function handlePlayTrack(trackIndex: number) {
    if (!controller) return;
    const target = Math.max(
      0,
      Math.min(totalSegments - 1, Math.trunc(trackIndex)),
    );
    controller.setSegment(target);
    if (!controller.play() && controller.getSnapshot().state === "idle") {
      void controller.prepare().then(() => {
        controller.play();
      });
    }
  }

  function handleSelectRiddleOption(slideId: string, optionId: string) {
    setRiddleChoices((prev) => ({ ...prev, [slideId]: optionId }));
    nav.revealRiddle();
  }

  function handleRevealScratch(revealKey: string) {
    setRevealedScratches((prev) => {
      if (prev.has(revealKey)) return prev;
      const next = new Set(prev);
      next.add(revealKey);
      return next;
    });
  }

  async function handleShare() {
    if (shareStatus === "creating" || shareStatus === "deleting") return;
    if (shareStatus === "created" && createdLink !== null) {
      setShareToastOpen(true);
      return;
    }
    setShareToastOpen(true);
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

  const linksEnabled =
    !shared && soundtrack.configLoaded && soundtrack.config.links;

  return (
    <section
      class="stage deck-shell deck-shell--minimal"
      data-palette={theme.palette}
      // State hooks for tests and assistive tech: the minimal chrome has no
      // pause button, so the paused state is exposed on the root instead.
      data-paused={nav.state.paused ? "true" : "false"}
      data-nav-frozen={nav.frozen ? "true" : "false"}
      {...carouselProps()}
    >
      <GrainGradient
        palette={theme.palette}
        layout={theme.layout}
        seed={deckSeed + index * 31}
        playing={isPlayingAudio && !nav.state.paused}
      />

      {/* Screen-reader counter preserved without any visible "1/10" text */}
      <span class="deck-counter sr-only">
        {viewIndex + 1} / {totalSegments}
      </span>

      {/* Whisper-thin hairline story progress bar across very top edge */}
      <nav
        class="deck-segment-nav deck-segment-nav--hairline"
        aria-label={texts.deck.progressLabel}
      >
        {deck.segments.map((segment, segmentIndex) => {
          const isPast = segmentIndex < index;
          const isCurrent = segmentIndex === index;
          const segCls = [
            "deck-seg-bar",
            isPast ? "is-past" : "",
            isCurrent ? "is-current" : "",
          ]
            .filter(Boolean)
            .join(" ");
          // The current bar fills beat by beat so sub-slides read as progress.
          const segTotal = Math.max(1, segmentSlideCounts[segmentIndex] ?? 1);
          const segProgress = isCurrent
            ? Math.min(1, (subIndex + 1) / segTotal)
            : isPast
              ? 1
              : 0;
          return (
            <button
              key={segment.id}
              type="button"
              class={segCls}
              data-nav-ignore="true"
              aria-current={isCurrent ? "step" : undefined}
              aria-label={segment.slides[0]?.title ?? segment.id}
              onClick={() => nav.goToSlide(segmentIndex, 0)}
            >
              <span class="sr-only">{segmentIndex + 1}</span>
              <span
                class="deck-seg-bar__fill"
                aria-hidden="true"
                style={{ transform: `scaleX(${segProgress})` }}
              />
            </button>
          );
        })}
      </nav>

      {/* Top-center Dynamic Island pill — ONLY for custom (non-default) soundtrack tracks */}
      {customTrack ? (
        <aside
          class={`deck-dynamic-island${islandVisible ? " is-visible" : ""}${isPlayingAudio && !nav.state.paused && !isMuted ? " is-playing" : ""}`}
          data-nav-ignore="true"
          aria-label={soundtrackTexts.chip.region}
        >
          <span class="deck-island-spectrum" aria-hidden="true">
            <span class="deck-island-spectrum__bar" />
            <span class="deck-island-spectrum__bar" />
            <span class="deck-island-spectrum__bar" />
            <span class="deck-island-spectrum__bar" />
          </span>
          <span class="deck-island-text">
            <strong class="deck-island-title">{customTrack.title}</strong>
            <span class="deck-island-sep" aria-hidden="true">
              ·
            </span>
            <span class="deck-island-artist">{customTrack.artist}</span>
          </span>
        </aside>
      ) : null}

      {/* Top-right dock: hover-reveal WakeSlider, pause circle, mute circle */}
      <div class="deck-audio-dock" data-nav-ignore="true">
        <div class="deck-audio-dock__slider">
          <WakeSlider
            value={volumePercent}
            label={texts.deck.volume}
            onChange={(next) => {
              if (Number.isFinite(next)) controller?.setVolume(next / 100);
            }}
          />
        </div>
        <button
          type="button"
          class={`deck-circle-btn deck-pause-btn${nav.state.paused ? " is-paused" : ""}`}
          aria-label={pauseButtonLabel(nav.state)}
          aria-pressed={nav.state.paused}
          onClick={nav.togglePause}
        >
          {nav.state.paused ? <IconPlay size={17} /> : <IconPause size={17} />}
        </button>
        <button
          type="button"
          class={`deck-circle-btn deck-mute-btn${isMuted ? " is-muted" : ""}`}
          aria-label={
            isMuted ? soundtrackTexts.chip.unmute : soundtrackTexts.chip.mute
          }
          aria-pressed={isMuted}
          onClick={handleMuteClick}
        >
          {isMuted ? <IconVolumeMute size={18} /> : <IconVolume size={18} />}
        </button>
      </div>

      <div class="deck-stage">
        <ClickSparkLayer class="deck-spark-stage">
          <div
            class="deck-surface"
            onPointerDown={nav.handlers.onPointerDown}
            onPointerUp={nav.handlers.onPointerUp}
            onPointerCancel={nav.handlers.onPointerCancel}
            onWheel={nav.handlers.onWheel}
          >
            <div
              class="deck-slide-host"
              {...slideProps(
                viewIndex,
                totalSegments,
                viewSlide?.title ?? null,
              )}
            >
              {viewSlide ? (
                <SlideDom
                  key={viewKey}
                  slide={viewSlide}
                  deck={deck}
                  index={viewIndex}
                  subIndex={viewSubIndex}
                  actIndex={viewActIndex}
                  leaving={viewLeaving}
                  paused={nav.frozen}
                  riddleRevealed={nav.state.riddlePhase === "revealed"}
                  riddleRemainingMs={nav.state.riddleRemainingMs}
                  onRevealRiddle={nav.revealRiddle}
                  chosenOptionId={riddleChoices[viewSlide.id] ?? null}
                  onSelectRiddleOption={handleSelectRiddleOption}
                  selectedMirrorId={selectedMirrorId}
                  onSelectMirror={setSelectedMirrorId}
                  revealedScratches={revealedScratches}
                  onRevealScratch={handleRevealScratch}
                  scratchAutoReveal={
                    nav.state.mode === "autoplay" && !nav.state.paused
                  }
                  onPlayTrack={handlePlayTrack}
                  canShare={linksEnabled}
                  shareBusy={
                    shareStatus === "creating" || shareStatus === "deleting"
                  }
                  onShare={() => {
                    void handleShare();
                  }}
                  canOpenRecords={Boolean(
                    deck.recordsLibrary &&
                      deck.recordsLibrary.totalAvailable > 0,
                  )}
                  onOpenRecords={openRecordsPanel}
                />
              ) : (
                <p>{texts.noSlide}</p>
              )}
            </div>
          </div>
        </ClickSparkLayer>
      </div>

      <p class="sr-only">{viewSlide ? slideToText(viewSlide) : ""}</p>

      {/* Share result overlay when a 7-day link was created from Finale */}
      {linksEnabled &&
      shareToastOpen &&
      (shareStatus === "created" ||
        shareStatus === "deleting" ||
        shareStatus === "deleted" ||
        shareError !== null) ? (
        <section
          class="deck-share-toast"
          data-nav-ignore="true"
          aria-label={texts.share.button}
        >
          <button
            type="button"
            class="deck-share-toast__close"
            data-nav-ignore="true"
            aria-label={texts.share.close}
            title={texts.share.close}
            onClick={() => setShareToastOpen(false)}
          >
            <IconClose size={14} />
          </button>
          {shareStatus === "created" && createdLink ? (
            <>
              <p class="hint">{texts.share.created}</p>
              <p class="share-url">{createdLink.url}</p>
              <div class="share-actions">
                <SpecularButton
                  variant="primary"
                  data-nav-ignore="true"
                  onClick={() => {
                    void handleCopyLink();
                  }}
                >
                  {linkCopied ? texts.share.copied : texts.share.copy}
                </SpecularButton>
                <SpecularButton
                  variant="ghost"
                  data-nav-ignore="true"
                  onClick={() => {
                    void handleDeleteLink();
                  }}
                >
                  {texts.share.delete}
                </SpecularButton>
              </div>
            </>
          ) : null}
          {shareStatus === "deleting" ? (
            <p class="hint" role="status">
              {texts.share.deleting}
            </p>
          ) : null}
          {shareStatus === "deleted" ? (
            <p class="hint" role="status">
              {texts.share.deleted}
            </p>
          ) : null}
          {shareError !== null ? (
            <p class="error" role="alert">
              {shareError}
            </p>
          ) : null}
        </section>
      ) : null}

      {/* Explore overlay — never auto-open when presentation finishes on New Year wishes */}
      {nav.state.mode === "explore" && !nav.state.finished ? (
        <aside
          class="explore-panel"
          data-nav-ignore="true"
          aria-label={texts.exploreTocTitle}
        >
          <div class="explore-toc">
            <h3>{texts.exploreTocTitle}</h3>
            <ul class="plain-list">
              {flatBySegment.map((entries, segmentIndex) =>
                entries.map((entry, sub) => {
                  const beats = slideActCount(entry.slide, deck.mode);
                  return (
                    <li key={`${entry.slide.id}:${entry.actIndex}`}>
                      <button
                        type="button"
                        data-nav-ignore="true"
                        aria-current={
                          segmentIndex === index && sub === subIndex
                            ? "true"
                            : undefined
                        }
                        onClick={() => nav.goToSlide(segmentIndex, sub)}
                      >
                        {segmentIndex + 1}
                        {sub > 0 ? `.${sub + 1}` : ""}. {entry.slide.title}
                        {beats > 1 ? ` · ${entry.actIndex + 1}/${beats}` : ""}
                      </button>
                    </li>
                  );
                }),
              )}
            </ul>
          </div>
          <div class="receipts-panel">
            <h4>{texts.receiptsTitle}</h4>
            <ul class="plain-list">
              {deck.segments[0]?.slides[0]?.kind === "prologue" ? (
                <>
                  <li>
                    {texts.slides.messages}:{" "}
                    {deck.segments[0].slides[0].data.msgCount}
                  </li>
                  <li>
                    {texts.slides.activeDays}:{" "}
                    {deck.segments[0].slides[0].data.activeDays}
                  </li>
                  <li>
                    {texts.slides.participants}:{" "}
                    {deck.segments[0].slides[0].data.participantCount}
                  </li>
                </>
              ) : null}
              <li>
                {texts.deck.chapterNumber("")}: {deck.chapters.length}
              </li>
              <li>
                {texts.slides.finaleTracks}: {deck.tracks.length}
              </li>
            </ul>
            {deck.recordsLibrary ? (
              <details class="receipts-library-all">
                <summary>
                  {texts.recordsLibrary.ui.exploreReceiptsTitle}
                </summary>
                <ul class="plain-list">
                  {deck.recordsLibrary.items
                    .filter(
                      (item) =>
                        item.available &&
                        ((item.rows?.length ?? 0) > 0 ||
                          (item.monthly?.length ?? 0) > 0),
                    )
                    .map((item) => (
                      <li key={item.num}>
                        <details>
                          <summary>{item.title}</summary>
                          <ReceiptsTables item={item} deck={deck} />
                        </details>
                      </li>
                    ))}
                </ul>
              </details>
            ) : null}
          </div>
        </aside>
      ) : null}

      {recordsPanelMode !== null && deck.recordsLibrary ? (
        <RecordsLibraryPanel
          library={deck.recordsLibrary}
          deck={deck}
          mode={recordsPanelMode}
          onClose={closeRecordsPanel}
          onSwitchMode={openRecordsPanel}
        />
      ) : null}

      {/* Bottom-right ONLY floating element: circular translucent PNG download button appearing near end of slide */}
      <div
        class={`deck-download-dock${nearSlideEnd ? " is-visible" : ""}`}
        data-nav-ignore="true"
      >
        <button
          type="button"
          class="deck-circle-btn deck-download-btn"
          aria-label={texts.downloadPng}
          title={texts.downloadPng}
          disabled={exporting}
          onClick={() => {
            void handleExport();
          }}
        >
          <IconDownload size={18} />
        </button>
      </div>

      {exportDone && exportError === null ? (
        <p class="deck-status-toast" role="status">
          {texts.downloadDone}
        </p>
      ) : null}
      {exportError !== null ? (
        <p class="deck-status-toast deck-status-toast--error" role="alert">
          {exportError}
        </p>
      ) : null}

      <DeckNavigationAnnouncer text={nav.announcerText} />
    </section>
  );
}
