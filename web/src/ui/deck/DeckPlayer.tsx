import type { Deck, DeckSlide } from "@tgwrapped/contracts";
import type { ComponentChildren } from "preact";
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
import type {
  SoundtrackController,
  SoundtrackSnapshot,
} from "../../soundtrack/controller.ts";
import { RbMount } from "../effects/RbMount.tsx";
import WakeSlider from "../effects/rb/WakeSlider.tsx";
import {
  carouselProps,
  DeckNavigationAnnouncer,
  pauseButtonLabel,
  slideProps,
  useDeckNavigation,
} from "../navigation/index.ts";
import { NowPlayingChip } from "../soundtrack/NowPlayingChip.tsx";
import { texts } from "../texts.ts";
import "./deck.css";
import { BackdropArt, Sparkle } from "./DeckGraphics.tsx";
import { ReceiptsTables, RecordsLibraryPanel } from "./RecordsLibraryPanel.tsx";
import { SlideDom } from "./SlideDom.tsx";
import { getSlideTheme } from "./slideTheme.ts";

function PauseIcon({ paused }: { paused: boolean }) {
  return paused ? (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M4.5 2.5v11l9-5.5z" fill="currentColor" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M4 3h3.2v10H4zM8.8 3H12v10H8.8z" fill="currentColor" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3.5 6 8 10.5 12.5 6"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

function IconList() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M2 4h12M2 8h12M2 12h8"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
      />
    </svg>
  );
}

function IconGrid() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M2.5 2.5h4.4v4.4H2.5zM9.1 2.5h4.4v4.4H9.1zM2.5 9.1h4.4v4.4H2.5zM9.1 9.1h4.4v4.4H9.1z"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
      />
    </svg>
  );
}

function IconDownload() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M8 2v7.5M5 6.5 8 9.5l3-3M2.5 12.5h11"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

export interface DeckPlayerProps {
  deck: Deck;
  controller: SoundtrackController | null;
  soundtrack: SoundtrackSnapshot;
  variant?: "owner" | "shared";
  nlpPanel?: ComponentChildren;
}

export function DeckPlayer({
  deck,
  controller,
  soundtrack,
  variant = "owner",
  nlpPanel,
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
  const subCount = segmentSlideCounts[index] ?? 1;
  const volumePercent = Math.round(soundtrack.volume * 100);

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

  async function handleExport() {
    if (!slide || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      await ensureFontsLoaded();
      // PNG renders the revealed data state (scratch overlay is DOM-only).
      const blob = await slideToPng(slide);
      downloadBlob(blob, `wrapped-${String(index + 1).padStart(2, "0")}.png`);
      setExportDone(true);
    } catch {
      setExportError(texts.downloadFailed);
    } finally {
      setExporting(false);
    }
  }

  function startSharedMusic() {
    if (!controller) return;
    if (controller.play()) return;
    void controller.prepare().then(() => {
      controller.play();
    });
  }

  function handlePlayTrack(trackIndex: number) {
    if (!controller) return;
    // Selected tracks are mapped to segment slots 0..N-1 in SoundtrackController.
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
  const theme = slide ? getSlideTheme(slide) : null;
  const currentDurationMs =
    nav.state.durationMs > 0 ? nav.state.durationMs : 30_000;
  const subProgress = Math.min(
    1,
    Math.max(
      0,
      (subIndex +
        (nav.state.mode === "autoplay"
          ? Math.min(1, nav.state.elapsedMs / currentDurationMs)
          : 0)) /
        Math.max(1, subCount),
    ),
  );

  return (
    <section class="stage deck-shell" {...carouselProps()}>
      <header class="deck-top">
        <div class="deck-top-row">
          <div class="deck-top-cluster" data-nav-ignore="true">
            <button
              type="button"
              class="deck-toc-btn"
              aria-label={
                nav.state.mode === "explore"
                  ? texts.exploreCloseLabel
                  : texts.exploreOpenLabel
              }
              onClick={() => {
                if (nav.state.mode === "explore") nav.resumeAutoplay();
                else nav.enterExplore();
              }}
            >
              <IconList />
            </button>
            {deck.recordsLibrary && deck.recordsLibrary.totalAvailable > 0 ? (
              <button
                type="button"
                class="deck-records-btn"
                data-testid="records-showcase-button"
                aria-label={texts.recordsLibrary.ui.showcaseShortButton}
                onClick={() => openRecordsPanel("showcase")}
              >
                <IconGrid />
              </button>
            ) : null}
            {shared &&
            soundtrack.state !== "default" &&
            soundtrack.state !== "playing" ? (
              <button
                type="button"
                class="deck-music-btn"
                onClick={startSharedMusic}
              >
                {texts.deck.playMusic}
              </button>
            ) : null}
          </div>
          <div class="deck-top-center" data-nav-ignore="true">
            {soundtrack.state !== "idle" && soundtrack.state !== "loading" ? (
              <div class="deck-song-pill">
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
              </div>
            ) : (
              <span class="deck-logo" aria-hidden="true">
                <Sparkle size={18} />
              </span>
            )}
          </div>
          <div
            class="deck-top-cluster deck-top-cluster--right"
            data-nav-ignore="true"
          >
            <div class="deck-volume" data-nav-ignore="true">
              <WakeSlider
                value={volumePercent}
                min={0}
                max={100}
                step={1}
                bars={12}
                height={20}
                restHeight={7}
                gap={2}
                fillColor="#D4F651"
                trackColor="#333333"
                crestColor="#FFA494"
                sensitivity={1.2}
                ariaLabel={texts.deck.volume}
                onChange={(next) => controller?.setVolume(next / 100)}
              />
            </div>
            <button
              type="button"
              class="deck-pause"
              aria-label={pauseButtonLabel(nav.state)}
              onClick={() => {
                const willPause = !nav.frozen;
                nav.togglePause();
                if (!controller) return;
                if (willPause) controller.pause();
                else controller.resume();
              }}
            >
              <PauseIcon paused={nav.state.paused} />
              <span class="sr-only">
                {nav.state.paused ? texts.deck.resume : texts.deck.pause}
              </span>
            </button>
            <button
              type="button"
              class="deck-action"
              aria-label={texts.downloadPng}
              disabled={exporting}
              onClick={() => {
                void handleExport();
              }}
            >
              <IconDownload />
            </button>
          </div>
        </div>
        <div class="deck-toast">
          {exportDone && exportError === null ? (
            <p class="hint" role="status">
              {texts.downloadDone}
            </p>
          ) : null}
          {exportError !== null ? (
            <p class="error" role="alert">
              {exportError}
            </p>
          ) : null}
        </div>
        {linksEnabled && shareStatus !== "idle" ? (
          <section class="share-panel" aria-label={texts.share.button}>
            {shareStatus === "created" && createdLink ? (
              <>
                <p class="hint">{texts.share.created}</p>
                <p class="share-url">{createdLink.url}</p>
                <div class="share-actions">
                  <button
                    type="button"
                    data-nav-ignore="true"
                    onClick={() => {
                      void handleCopyLink();
                    }}
                  >
                    {linkCopied ? texts.share.copied : texts.share.copy}
                  </button>
                  <button
                    type="button"
                    data-nav-ignore="true"
                    onClick={() => {
                      void handleDeleteLink();
                    }}
                  >
                    {texts.share.delete}
                  </button>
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
      </header>

      {nlpPanel ? <div class="deck-nlp-slot">{nlpPanel}</div> : null}

      <div class="deck-stage">
        <div
          class="deck-surface"
          onPointerDown={nav.handlers.onPointerDown}
          onPointerUp={nav.handlers.onPointerUp}
          onPointerCancel={nav.handlers.onPointerCancel}
          onWheel={nav.handlers.onWheel}
        >
          <div
            class="deck-slide-host"
            style={theme ? { backgroundColor: theme.palette.bg } : undefined}
            {...slideProps(index, totalSegments, slide?.title ?? null)}
          >
            {slide && theme ? (
              <div
                key={`backdrop-${slide.id}`}
                class="slide-backdrop"
                aria-hidden="true"
                data-nav-ignore="true"
              >
                {theme.art !== "none" ? (
                  <BackdropArt variant={theme.variant} id={`art-${slide.id}`} />
                ) : null}
                {theme.backdrop ? (
                  <RbMount
                    key={`${slide.id}-${theme.backdrop.effect}`}
                    effect={theme.backdrop.effect}
                    needsGlSlot={theme.backdrop.needsGlSlot}
                    decorative
                    className={theme.backdrop.variantClass}
                    props={{
                      ...theme.backdrop.props,
                      paused: nav.frozen,
                    }}
                  />
                ) : null}
              </div>
            ) : null}
            {slide ? (
              <SlideDom
                key={slide.id}
                slide={slide}
                deck={deck}
                index={index}
                subIndex={subIndex}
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
      </div>

      <p class="sr-only">{slide ? slideToText(slide) : ""}</p>

      <footer class="deck-bottom" data-nav-ignore="true">
        <div class="deck-bottom-row">
          <button
            type="button"
            class="deck-next-btn"
            aria-label={texts.slides.nextHint}
            onClick={() => nav.next()}
          >
            <span class="deck-next-label" aria-hidden="true">
              {texts.slides.nextHint}
            </span>
            <span class="deck-next-circle" aria-hidden="true">
              <ChevronDownIcon />
            </span>
          </button>
          {linksEnabled && slide?.kind !== "finale" ? (
            <button
              type="button"
              class="deck-share-pill"
              aria-label={texts.share.button}
              disabled={
                shareStatus === "creating" || shareStatus === "deleting"
              }
              onClick={() => {
                void handleShare();
              }}
            >
              {shareStatus === "creating"
                ? texts.share.creating
                : texts.share.button}
            </button>
          ) : (
            <span />
          )}
          <span class="deck-counter" aria-hidden="true">
            {index + 1} / {totalSegments}
          </span>
        </div>
        <nav class="deck-segment-nav" aria-label={texts.deck.progressLabel}>
          {deck.segments.map((segment, segmentIndex) => {
            const fillRatio =
              segmentIndex < index
                ? 1
                : segmentIndex === index
                  ? Math.max(0.08, subProgress)
                  : 0;
            return (
              <button
                key={segment.id}
                type="button"
                data-nav-ignore="true"
                aria-current={segmentIndex === index ? "step" : undefined}
                aria-label={segment.slides[0]?.title ?? segment.id}
                onClick={() => nav.goTo(segmentIndex)}
              >
                <span class="seg-track" aria-hidden="true">
                  <span
                    class="seg-fill"
                    style={{ width: `${fillRatio * 100}%` }}
                  />
                </span>
                <span class="sr-only">{segmentIndex + 1}</span>
              </button>
            );
          })}
        </nav>
      </footer>

      {slide?.kind === "finale" &&
      deck.recordsLibrary &&
      deck.recordsLibrary.totalAvailable > 0 ? (
        <div class="records-finale-actions" data-nav-ignore="true">
          <button
            type="button"
            class="records-finale-showcase-btn"
            onClick={() => openRecordsPanel("showcase")}
          >
            {texts.recordsLibrary.ui.showcaseButton}
          </button>{" "}
          <button
            type="button"
            class="records-finale-other-btn"
            data-testid="records-other-stats-button"
            onClick={() => openRecordsPanel("other")}
          >
            {texts.recordsLibrary.ui.otherButton}
          </button>
        </div>
      ) : null}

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

      <DeckNavigationAnnouncer text={nav.announcerText} />
    </section>
  );
}
