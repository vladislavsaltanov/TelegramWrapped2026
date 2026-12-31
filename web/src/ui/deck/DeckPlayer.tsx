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
import type {
  SoundtrackController,
  SoundtrackSnapshot,
} from "../../soundtrack/controller.ts";
import {
  ClickSparkLayer,
  GrainGradient,
  IconDownload,
  IconGrid,
  IconTrophy,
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
  slideProps,
  useDeckNavigation,
} from "../navigation/index.ts";
import { soundtrackTexts } from "../soundtrack/soundtrackTexts.ts";
import { texts } from "../texts.ts";
import { ReceiptsTables, RecordsLibraryPanel } from "./RecordsLibraryPanel.tsx";
import { SlideDom } from "./SlideDom.tsx";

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

  const [revealedScratches, setRevealedScratches] = useState<
    ReadonlySet<string>
  >(() => new Set<string>());
  const [riddleChoices, setRiddleChoices] = useState<Record<string, string>>(
    {},
  );
  const [selectedMirrorId, setSelectedMirrorId] = useState<string | null>(null);
  const segmentSlideCounts = deck.segments.map((segment) =>
    Math.min(5, Math.max(1, segment.slides.length)),
  );
  const riddleSubIndices = deck.segments.map((segment) =>
    segment.slides
      .map((item, subIndex) => (item.kind === "riddle" ? subIndex : -1))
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
    riddleIndices,
    riddleSubIndices,
    segmentDurationMs: 30_000,
    riddleRevealMs: 15_000,
    getSlideTitle: (segmentIndex, subIndex = 0) =>
      deck.segments[segmentIndex]?.slides[subIndex]?.title ??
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
  const slide: DeckSlide | null =
    deck.segments[index]?.slides[subIndex] ??
    deck.segments[index]?.slides[0] ??
    null;
  const totalSegments = deck.segments.length;
  const volumePercent = Math.round(soundtrack.volume * 100);
  const theme = slideTheme(slide);
  const deckSeed = deckMusicSeed(deck);
  const isPlayingAudio =
    soundtrack.state === "playing" || soundtrack.state === "default";
  const isMuted = soundtrack.muted || volumePercent === 0;

  // Show Dynamic Island track pill ONLY when a custom (non-default) track is active.
  const customTrack =
    soundtrack.mode !== "default" && soundtrack.currentTrack !== null
      ? soundtrack.currentTrack
      : null;

  // Reveal bottom-right download circle (and custom track pill) 5 seconds into
  // the slide, or immediately when paused / revealed / on finale so the user
  // never has to wait when exploring.
  const slideDuration = Math.max(1, nav.state.durationMs);
  const slidePageMs =
    slideDuration / Math.max(1, segmentSlideCounts[index] ?? 1);
  const nearSlideEnd =
    nav.state.elapsedMs >= 5_000 ||
    nav.state.paused ||
    nav.state.finished ||
    slide?.kind === "finale" ||
    nav.state.riddlePhase === "revealed";

  useEffect(() => {
    document.body.classList.add("deck-open");
    return () => document.body.classList.remove("deck-open");
  }, []);

  useEffect(() => {
    controller?.setSegment(index);
  }, [controller, index]);

  useEffect(() => {
    if (!controller) return;
    if (nav.frozen) controller.pause();
    else controller.resume();
  }, [controller, nav.frozen]);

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
      const blob = await slideToPng(slide);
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
    if (!controller.play()) {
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
        playing={isPlayingAudio && !nav.frozen}
      />

      {/* Screen-reader counter preserved without any visible "1/10" text */}
      <span class="deck-counter sr-only">
        {index + 1} / {totalSegments}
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
          return (
            <button
              key={segment.id}
              type="button"
              class={segCls}
              data-nav-ignore="true"
              aria-current={isCurrent ? "step" : undefined}
              aria-label={segment.slides[0]?.title ?? segment.id}
              onClick={() => nav.goTo(segmentIndex)}
            >
              <span class="sr-only">{segmentIndex + 1}</span>
            </button>
          );
        })}
      </nav>

      {/* Top-center Dynamic Island pill — ONLY for custom (non-default) soundtrack tracks */}
      {customTrack ? (
        <aside
          class={`deck-dynamic-island${nearSlideEnd ? " is-visible" : ""}${isPlayingAudio && !nav.frozen && !isMuted ? " is-playing" : ""}`}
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

      {/* Top-right single translucent circular mute button + desktop hover-reveal WakeSlider */}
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
              {...slideProps(index, totalSegments, slide?.title ?? null)}
            >
              {slide ? (
                <SlideDom
                  key={slide.id}
                  slide={slide}
                  deck={deck}
                  index={index}
                  subIndex={subIndex}
                  paused={nav.frozen}
                  slidePageMs={slidePageMs}
                  riddleRevealed={nav.state.riddlePhase === "revealed"}
                  riddleRemainingMs={nav.state.riddleRemainingMs}
                  onRevealRiddle={nav.revealRiddle}
                  chosenOptionId={riddleChoices[slide.id] ?? null}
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
                />
              ) : (
                <p>{texts.noSlide}</p>
              )}
            </div>
          </div>
        </ClickSparkLayer>
      </div>

      <p class="sr-only">{slide ? slideToText(slide) : ""}</p>

      {/* Finale-only extra stats actions live cleanly above the fold inside Finale */}
      {slide?.kind === "finale" &&
      deck.recordsLibrary &&
      deck.recordsLibrary.totalAvailable > 0 ? (
        <div class="records-finale-actions" data-nav-ignore="true">
          <SpecularButton
            variant="ghost"
            class="records-finale-showcase-btn"
            data-testid="records-showcase-button"
            onClick={() => openRecordsPanel("showcase")}
          >
            <IconTrophy size={16} />
            <span>{texts.recordsLibrary.ui.showcaseButton}</span>
          </SpecularButton>
          <SpecularButton
            variant="ghost"
            class="records-finale-other-btn"
            data-testid="records-other-stats-button"
            onClick={() => openRecordsPanel("other")}
          >
            <IconGrid size={16} />
            <span>{texts.recordsLibrary.ui.otherButton}</span>
          </SpecularButton>
        </div>
      ) : null}

      {/* Share result overlay when a 7-day link was created from Finale */}
      {linksEnabled &&
      (shareStatus === "created" ||
        shareStatus === "deleting" ||
        shareStatus === "deleted" ||
        shareError !== null) ? (
        <section
          class="deck-share-toast"
          data-nav-ignore="true"
          aria-label={texts.share.button}
        >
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

      {/* Explore overlay (opened via Escape key) */}
      {nav.state.mode === "explore" ? (
        <aside
          class="explore-panel"
          data-nav-ignore="true"
          aria-label={texts.exploreTocTitle}
        >
          <div class="explore-toc">
            <h3>{texts.exploreTocTitle}</h3>
            <ul class="plain-list">
              {deck.segments.map((segment, segmentIndex) =>
                segment.slides.slice(0, 5).map((item, sub) => (
                  <li key={item.id}>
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
                      {sub > 0 ? `.${sub + 1}` : ""}. {item.title}
                    </button>
                  </li>
                )),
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
