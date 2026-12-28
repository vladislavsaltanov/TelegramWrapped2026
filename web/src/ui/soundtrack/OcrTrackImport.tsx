import { useEffect, useRef, useState } from "preact/hooks";
import {
  MAX_OCR_FILES,
  type OcrProgress,
  recognizeTrackScreenshots,
} from "../../ocr/engine.ts";
import {
  type OcrSearchFn,
  type OcrSearchMatch,
  searchOcrCandidates,
} from "../../ocr/matchCandidates.ts";
import { parseOcrPagesToCandidates } from "../../ocr/parseTrackTsv.ts";
import { searchTracks } from "../../soundtrack/api.ts";
import {
  mergeSelectedTracks,
  type SelectedTrack,
  toggleSelectedTrack,
} from "../../soundtrack/selection.ts";
import { texts } from "../texts.ts";

interface CandidateRow {
  id: string;
  query: string;
  checked: boolean;
  title?: string | undefined;
  artist?: string | undefined;
}

type Phase = "idle" | "recognizing" | "verify" | "searching" | "results";

type RecognizeFn = typeof recognizeTrackScreenshots;

export interface OcrTrackImportProps {
  selected: readonly SelectedTrack[];
  maxSelected: number;
  onChange: (selected: SelectedTrack[]) => void;
  /** Injectable for tests; defaults to lazy browser tesseract.js engine. */
  recognize?: RecognizeFn | undefined;
  /** Injectable for tests; defaults to the same-origin Deezer search API. */
  search?: OcrSearchFn | undefined;
}

function errorName(caught: unknown): string {
  return caught instanceof Error ? caught.name : "";
}

export function OcrTrackImport(props: OcrTrackImportProps) {
  const t = texts.ocr;
  const [files, setFiles] = useState<File[]>([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [rows, setRows] = useState<CandidateRow[]>([]);
  const [matches, setMatches] = useState<OcrSearchMatch[]>([]);
  const [stoppedByRateLimit, setStoppedByRateLimit] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const limit = Math.max(1, Math.min(10, Math.trunc(props.maxSelected)));

  const handleFilesSelected = (list: FileList | null) => {
    const next = list ? Array.from(list).slice(0, MAX_OCR_FILES) : [];
    setFiles(next);
    setStatusNote(null);
  };

  const runOcr = async () => {
    if (files.length === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("recognizing");
    setStatusNote(null);
    setProgress({
      phase: "loading",
      fileIndex: 0,
      fileCount: Math.min(files.length, MAX_OCR_FILES),
      progress: 0,
    });
    const recognizeFn = props.recognize ?? recognizeTrackScreenshots;
    try {
      const pages = await recognizeFn(files.slice(0, MAX_OCR_FILES), {
        signal: controller.signal,
        onProgress: (p) => {
          if (mountedRef.current && !controller.signal.aborted) {
            setProgress(p);
          }
        },
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      const candidates = parseOcrPagesToCandidates(pages);
      setRows(
        candidates.map((c) => ({
          id: c.id,
          query: c.query,
          checked: c.confidence === "high",
          title: c.title,
          artist: c.artist,
        })),
      );
      setMatches([]);
      setPhase("verify");
    } catch (caught) {
      if (!mountedRef.current) return;
      setPhase("idle");
      setProgress(null);
      setStatusNote(
        controller.signal.aborted || errorName(caught) === "AbortError"
          ? t.abortedStatus
          : t.errorStatus,
      );
    }
  };

  const handleCancelOcr = () => {
    abortRef.current?.abort();
    if (mountedRef.current) {
      setPhase("idle");
      setProgress(null);
      setStatusNote(t.abortedStatus);
    }
  };

  const runSearch = async () => {
    const checked = rows
      .filter((r) => r.checked && r.query.trim().length > 0)
      .map((r) => ({
        id: r.id,
        query: r.query,
        ...(r.title !== undefined ? { title: r.title } : {}),
        ...(r.artist !== undefined ? { artist: r.artist } : {}),
      }));
    if (checked.length === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("searching");
    setStatusNote(null);
    const searchFn = props.search ?? searchTracks;
    const summary = await searchOcrCandidates(checked, searchFn, {
      signal: controller.signal,
    });
    if (!mountedRef.current || controller.signal.aborted) return;
    setMatches(summary.matches);
    setStoppedByRateLimit(summary.stoppedByRateLimit);
    setPhase("results");
  };

  const handleReset = () => {
    abortRef.current?.abort();
    setFiles([]);
    setFileInputKey((k) => k + 1);
    setRows([]);
    setMatches([]);
    setProgress(null);
    setStatusNote(null);
    setStoppedByRateLimit(false);
    setPhase("idle");
  };

  const checkedCount = rows.filter((r) => r.checked).length;

  return (
    <section class="ocr-track-import" aria-label={t.title}>
      <h4 class="ocr-title">{t.title}</h4>
      <p class="ocr-hint">{t.hint}</p>

      <label class="ocr-file-label">
        <span>{t.inputLabel}</span>
        <input
          key={fileInputKey}
          type="file"
          class="ocr-file-input"
          accept="image/*"
          multiple
          aria-label={t.inputAria}
          disabled={phase === "recognizing" || phase === "searching"}
          onChange={(event) => {
            const input = event.currentTarget as HTMLInputElement;
            handleFilesSelected(input.files);
          }}
        />
      </label>

      {files.length > 0 && phase === "idle" && (
        <p class="ocr-files-count" role="status">
          {t.filesSelected(files.length)}
        </p>
      )}

      {phase === "idle" && (
        <div class="start-actions">
          <button
            type="button"
            class="ocr-start-button"
            disabled={files.length === 0}
            onClick={() => void runOcr()}
          >
            {t.startButton}
          </button>
          {rows.length > 0 && (
            <button type="button" onClick={() => setPhase("verify")}>
              {t.backToCandidates}
            </button>
          )}
        </div>
      )}

      {statusNote !== null && phase === "idle" && (
        <p class="ocr-status" role="status">
          {statusNote}
        </p>
      )}

      {phase === "recognizing" && (
        <div class="ocr-progress-block" role="status" aria-live="polite">
          <progress
            class="ocr-progress"
            max={100}
            value={Math.round(
              (progress?.phase === "recognizing" && progress.fileCount > 0
                ? (progress.fileIndex + progress.progress) / progress.fileCount
                : (progress?.progress ?? 0) * 0.15) * 100,
            )}
          />
          <p class="ocr-status">
            {progress?.phase === "recognizing"
              ? t.fileStatus(progress.fileIndex + 1, progress.fileCount)
              : t.loadingStatus}
          </p>
          <button type="button" onClick={handleCancelOcr}>
            {t.cancelButton}
          </button>
        </div>
      )}

      {phase === "verify" && (
        <div class="ocr-verify-panel" data-testid="ocr-verify-panel">
          <h5>{t.verifyTitle}</h5>
          <p class="ocr-verify-hint">{t.verifyHint}</p>
          <p class="ocr-selected-count" role="status">
            {t.selectedCountLabel(checkedCount, rows.length)}
          </p>
          {rows.length === 0 ? (
            <p class="ocr-empty">{t.noCandidates}</p>
          ) : (
            <ul class="plain-list ocr-candidate-list">
              {rows.map((row, index) => (
                <li key={row.id} class="ocr-candidate-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={row.checked}
                      aria-label={t.rowAria(index + 1)}
                      onChange={(event) => {
                        const checked = (
                          event.currentTarget as HTMLInputElement
                        ).checked;
                        setRows((prev) =>
                          prev.map((r) =>
                            r.id === row.id ? { ...r, checked } : r,
                          ),
                        );
                      }}
                    />
                    <span class="sr-only">{t.rowAria(index + 1)}</span>
                  </label>
                  <input
                    type="text"
                    class="ocr-query-input"
                    aria-label={`${t.rowAria(index + 1)} — ${t.inputLabel}`}
                    maxLength={100}
                    value={row.query}
                    onInput={(event) => {
                      const value = (
                        event.currentTarget as HTMLInputElement
                      ).value.slice(0, 100);
                      setRows((prev) =>
                        prev.map((r) =>
                          r.id === row.id
                            ? {
                                ...r,
                                query: value,
                                title: undefined,
                                artist: undefined,
                              }
                            : r,
                        ),
                      );
                    }}
                  />
                  <button
                    type="button"
                    aria-label={t.removeRowAria(index + 1)}
                    onClick={() =>
                      setRows((prev) => prev.filter((r) => r.id !== row.id))
                    }
                  >
                    {t.removeRow}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div class="start-actions">
            <button
              type="button"
              class="ocr-search-button"
              disabled={checkedCount === 0}
              onClick={() => void runSearch()}
            >
              {t.searchButton}
            </button>
            <button type="button" onClick={handleReset}>
              {t.resetButton}
            </button>
          </div>
        </div>
      )}

      {phase === "searching" && (
        <div role="status" aria-live="polite">
          <p class="ocr-status">{t.searchingStatus}</p>
          <button
            type="button"
            class="ocr-cancel-search-button"
            onClick={() => {
              abortRef.current?.abort();
              if (mountedRef.current) {
                setPhase("verify");
                setStatusNote(t.abortedStatus);
              }
            }}
          >
            {t.cancelButton}
          </button>
        </div>
      )}

      {phase === "results" && (
        <div class="ocr-results-panel">
          <h5>{t.resultsTitle}</h5>
          <p class="ocr-results-summary" role="status">
            {t.resultsSummary(
              matches.filter((m) => m.track !== null).length,
              matches.length,
            )}
          </p>
          {stoppedByRateLimit && (
            <p class="ocr-rate-limit" role="alert">
              {t.rateLimitedStop}
            </p>
          )}
          <p class="ocr-hint">{t.resultsHint}</p>
          {matches.filter((m) => m.track !== null).length === 0 ? (
            <p class="ocr-empty">{t.emptyResults}</p>
          ) : (
            <ul class="plain-list ocr-found-list">
              {matches
                .filter((m) => m.track !== null)
                .map((m) => {
                  const track = m.track;
                  if (!track) return null;
                  const isSelected = props.selected.some(
                    (s) => s.id === track.id,
                  );
                  const line = `${track.artist} — ${track.title}`;
                  return (
                    <li key={`${m.candidateId}-${track.id}`}>
                      <span>{line}</span>{" "}
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={
                          isSelected ? t.removeFoundAria(line) : t.addAria(line)
                        }
                        disabled={!isSelected && props.selected.length >= limit}
                        onClick={() =>
                          props.onChange(
                            toggleSelectedTrack(props.selected, track, limit),
                          )
                        }
                      >
                        {isSelected ? t.addedButton : t.addButton}
                      </button>
                    </li>
                  );
                })}
            </ul>
          )}
          <div class="start-actions">
            <button
              type="button"
              class="ocr-add-all-button"
              onClick={() => {
                const found: SelectedTrack[] = [];
                for (const m of matches) if (m.track) found.push(m.track);
                props.onChange(
                  mergeSelectedTracks(props.selected, found, limit),
                );
              }}
            >
              {t.addAllFound(
                matches.filter((m) => m.track !== null).length,
                Math.max(0, limit - props.selected.length),
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setPhase("verify");
              }}
            >
              {t.backToCandidates}
            </button>
            <button type="button" onClick={handleReset}>
              {t.resetButton}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
