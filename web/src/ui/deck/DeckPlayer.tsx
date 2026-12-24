import type { Deck, DeckSlide } from "@tgwrapped/contracts";
import { useEffect, useState } from "preact/hooks";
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
import {
  carouselProps,
  DeckNavigationAnnouncer,
  navigationTexts,
  pauseButtonLabel,
  slideProps,
  useDeckNavigation,
} from "../navigation/index.ts";
import { WakeSlider } from "../reactbits/index.ts";
import { NowPlayingChip } from "../soundtrack/NowPlayingChip.tsx";
import { texts } from "../texts.ts";
import { DeckBackdrop } from "./DeckBackdrop.tsx";
import { accentsForSlide, SlideDom } from "./SlideDom.tsx";

export interface DeckPlayerProps {
  deck: Deck;
  controller: SoundtrackController | null;
  soundtrack: SoundtrackSnapshot;
  variant?: "owner" | "shared";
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
  const [createdLink, setCreatedLink] = useState<CreatedLink | null>(null);
  const [shareStatus, setShareStatus] = useState<
    "idle" | "creating" | "created" | "deleting" | "deleted" | "error"
  >("idle");
  const [shareError, setShareError] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  const riddleIndices = deck.segments
    .map((segment, index) =>
      segment.slides.some((item) => item.kind === "riddle") ? index : -1,
    )
    .filter((index) => index >= 0);
  const nav = useDeckNavigation({
    count: deck.segments.length,
    riddleIndices,
    segmentDurationMs: 30_000,
    riddleRevealMs: 15_000,
    getSlideTitle: (index) => deck.segments[index]?.slides[0]?.title ?? null,
  });
  const index = nav.state.index;
  const slide: DeckSlide | null = deck.segments[index]?.slides[0] ?? null;
  const riddleRevealed = nav.state.riddlePhase === "revealed";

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
      const blob = await slideToPng(slide);
      downloadBlob(blob, `wrapped-${String(index + 1).padStart(2, "0")}.png`);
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

  const riddleHidden =
    nav.state.riddlePhase === "hidden" && nav.state.riddleRemainingMs !== null;
  const segmentProgress = riddleHidden
    ? 1 -
      Math.max(0, nav.state.riddleRemainingMs ?? 0) /
        Math.max(1, nav.state.riddleRevealMs)
    : Math.min(1, nav.state.elapsedMs / Math.max(1, nav.state.durationMs));
  const totalSegments = deck.segments.length;
  const volumePercent = Math.round(soundtrack.volume * 100);
  const [accentA, accentB] = accentsForSlide(index);

  return (
    <section
      class="stage deck-shell"
      {...carouselProps()}
      style={{ "--accent-a": accentA, "--accent-b": accentB }}
    >
      <DeckBackdrop />

      <header class="deck-top">
        <span class="deck-brand">{texts.deck.brand}</span>
        <div
          class="deck-progress"
          aria-hidden="true"
          style={{ "--segments": totalSegments }}
        >
          {deck.segments.map((segment, segmentIndex) => {
            const fill =
              segmentIndex < index
                ? 1
                : segmentIndex === index
                  ? segmentProgress
                  : 0;
            return (
              <span
                key={segment.id}
                class={`deck-progress__bar ${
                  segmentIndex === index ? "is-current" : ""
                }`}
              >
                <span
                  class="deck-progress__fill"
                  style={{ width: `${(fill * 100).toFixed(1)}%` }}
                />
              </span>
            );
          })}
        </div>
        <span class="deck-counter">
          {index + 1} / {totalSegments}
        </span>
      </header>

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
            {...slideProps(index, totalSegments, slide?.title ?? null)}
          >
            {slide && (
              <SlideDom
                key={slide.id}
                slide={slide}
                deck={deck}
                index={index}
                riddleRevealed={riddleRevealed}
                riddleRemainingMs={nav.state.riddleRemainingMs}
                onRevealRiddle={nav.revealRiddle}
                onShare={() => {
                  void handleShare();
                }}
                canShare={
                  !shared && soundtrack.configLoaded && soundtrack.config.links
                }
                shareBusy={
                  shareStatus === "creating" || shareStatus === "deleting"
                }
              />
            )}
          </div>
        </div>
      </div>

      <p class="sr-only">{slide ? slideToText(slide) : ""}</p>

      <footer class="deck-dock">
        <div class="deck-dock__row">
          <div class="deck-nav">
            <button
              type="button"
              aria-label={navigationTexts.previous}
              disabled={!nav.canPrev}
              onClick={nav.prev}
            >
              ←
            </button>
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
        </div>

        <div class="deck-dock__row deck-dock__row--secondary">
          <div class="deck-volume">
            <span class="deck-volume__label">{texts.deck.volume}</span>
            <WakeSlider
              value={volumePercent}
              onChange={(next) => controller?.setVolume(next / 100)}
              min={0}
              max={100}
              step={1}
              bars={22}
              height={26}
              restHeight={7}
              fillColor={accentA}
              crestColor={accentB}
              ariaLabel={texts.deck.volume}
              formatValue={texts.deck.volumeValue}
            />
            <span class="deck-volume__value">{volumePercent}%</span>
          </div>
          <div class="deck-actions">
            <button
              type="button"
              class="deck-action"
              onClick={() => {
                void handleExport();
              }}
              disabled={exporting}
            >
              {exporting ? "…" : texts.downloadPng}
            </button>
            {!shared && soundtrack.configLoaded && soundtrack.config.links && (
              <button
                type="button"
                class="deck-action"
                onClick={() => {
                  void handleShare();
                }}
                disabled={
                  shareStatus === "creating" || shareStatus === "deleting"
                }
              >
                {shareStatus === "creating"
                  ? texts.share.creating
                  : texts.share.button}
              </button>
            )}
            {shared &&
              soundtrack.state !== "default" &&
              soundtrack.state !== "playing" && (
                <button
                  type="button"
                  class="deck-action deck-action--primary"
                  onClick={startSharedMusic}
                >
                  {texts.deck.playMusic}
                </button>
              )}
          </div>
        </div>

        {exportError !== null && (
          <p class="error" role="alert">
            {exportError}
          </p>
        )}

        {!shared && soundtrack.configLoaded && soundtrack.config.links && (
          <section class="share-panel" aria-label={texts.share.button}>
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
      </footer>

      <DeckNavigationAnnouncer text={nav.announcerText} />
    </section>
  );
}
