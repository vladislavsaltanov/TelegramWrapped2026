import type { SearchResponse } from "@tgwrapped/contracts";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  isAbortError,
  MAX_SEARCH_QUERY_LENGTH,
  SoundtrackApiError,
  type SoundtrackApiOptions,
  searchTracks,
} from "../../soundtrack/api.ts";
import {
  isValidTrackSelection,
  limitSearchQuery,
  MAX_SELECTED_TRACKS,
  MIN_SELECTED_TRACKS,
  type SelectedTrack,
  toggleSelectedTrack,
  toSelectedTrack,
} from "../../soundtrack/selection.ts";
import { OcrTrackImport } from "./OcrTrackImport.tsx";
import {
  type PrefetchStatus,
  soundtrackTexts,
  type TrackPickerError,
  trackVersionLabel,
} from "./soundtrackTexts.ts";
import "./soundtrack.css";

export type TrackSearchResult = SelectedTrack & { version?: string };

export interface TrackPickerViewProps {
  query: string;
  results: readonly TrackSearchResult[];
  selected: readonly SelectedTrack[];
  /** Known track subtype (Deezer title_version) keyed by track id. */
  versions?: Readonly<Record<string, string>> | undefined;
  searching: boolean;
  searchDone: boolean;
  error: TrackPickerError | null;
  prefetchStatus: PrefetchStatus;
  maxSelected: number;
  onQueryChange: (value: string) => void;
  onToggle: (item: SelectedTrack) => void;
  onRemove: (id: string) => void;
  class?: string | undefined;
  /** Optional OCR import block rendered at the end of the picker section. */
  ocrSlot?: ComponentChildren;
}

export function TrackPickerView({
  query,
  results,
  selected,
  versions,
  searching,
  searchDone,
  error,
  prefetchStatus,
  maxSelected,
  onQueryChange,
  onToggle,
  onRemove,
  class: className,
  ocrSlot,
}: TrackPickerViewProps) {
  const texts = soundtrackTexts.picker;
  const limitReached = selected.length >= maxSelected;
  const belowMinimum = !isValidTrackSelection(selected.length);
  return (
    <section
      class={className ? `soundtrack-picker ${className}` : "soundtrack-picker"}
      aria-labelledby="soundtrack-picker-title"
    >
      <h3 id="soundtrack-picker-title" class="soundtrack-picker-title">
        {texts.title}
      </h3>
      <p class="soundtrack-picker-hint">{texts.hint}</p>

      <label class="soundtrack-search">
        <span class="soundtrack-search-label">{texts.searchLabel}</span>
        <input
          type="search"
          class="soundtrack-search-input"
          value={query}
          maxLength={MAX_SEARCH_QUERY_LENGTH}
          placeholder={texts.searchPlaceholder}
          autocomplete="off"
          onInput={(event) =>
            onQueryChange((event.currentTarget as HTMLInputElement).value)
          }
        />
      </label>

      {searching && (
        <p class="soundtrack-picker-status" role="status">
          {texts.searching}
        </p>
      )}
      {error !== null && (
        <p class="soundtrack-picker-error" role="alert">
          {error === "rate_limited" ? texts.rateLimited : texts.error}
        </p>
      )}
      {!searching &&
        error === null &&
        searchDone &&
        query.trim().length > 0 &&
        results.length === 0 && (
          <p class="soundtrack-picker-hint">{texts.empty}</p>
        )}

      {results.length > 0 && (
        <ul class="soundtrack-results" aria-label={texts.resultsLabel}>
          {results.map((item) => {
            const isSelected = selected.some((track) => track.id === item.id);
            const disabled = !isSelected && limitReached;
            const label = texts.trackLine(item.artist, item.title);
            const version = trackVersionLabel(item.version);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  class="soundtrack-result"
                  aria-pressed={isSelected}
                  aria-label={`${isSelected ? texts.added : texts.add}: ${label}`}
                  disabled={disabled}
                  onClick={() => onToggle(item)}
                >
                  <span class="soundtrack-result-main">
                    <span class="soundtrack-result-title-row">
                      <span class="soundtrack-track-title">{item.title}</span>
                      {version !== "" ? (
                        <span class="soundtrack-track-version">{version}</span>
                      ) : null}
                    </span>
                    <span class="soundtrack-track-artist">{item.artist}</span>
                  </span>
                  <span class="soundtrack-track-action" aria-hidden="true">
                    {isSelected ? texts.added : texts.add}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div class="soundtrack-selected">
        <p class="soundtrack-selected-count" role="status">
          {texts.selectedCount(selected.length, maxSelected)}
        </p>
        {limitReached && (
          <p class="soundtrack-picker-hint">
            {texts.limitReached(maxSelected)}
          </p>
        )}
        {selected.length > 0 ? (
          <ul class="soundtrack-selected-list" aria-label={texts.selectedLabel}>
            {selected.map((item) => {
              const label = texts.trackLine(item.artist, item.title);
              const version = trackVersionLabel(versions?.[item.id]);
              return (
                <li key={item.id} class="soundtrack-selected-item">
                  <span class="soundtrack-selected-name">
                    {label}
                    {version !== "" ? (
                      <span class="soundtrack-track-version">{version}</span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    class="soundtrack-remove"
                    aria-label={texts.removeLabel(label)}
                    onClick={() => onRemove(item.id)}
                  >
                    {texts.remove}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p class="soundtrack-picker-hint">{texts.defaultOnly}</p>
        )}
        {belowMinimum && (
          <p class="soundtrack-picker-hint soundtrack-picker-min" role="alert">
            {texts.minNotReached(MIN_SELECTED_TRACKS, selected.length)}
          </p>
        )}
        {selected.length > 0 && selected.length < maxSelected && (
          <p class="soundtrack-picker-hint">{texts.fallbackNote}</p>
        )}
        {prefetchStatus === "loading" && (
          <p class="soundtrack-picker-status" role="status">
            {texts.preparing}
          </p>
        )}
        {prefetchStatus === "ready" && selected.length > 0 && (
          <p
            class="soundtrack-picker-status soundtrack-picker-ready"
            role="status"
          >
            {texts.ready}
          </p>
        )}
      </div>
      {ocrSlot}
    </section>
  );
}

export type TrackSearchFn = (
  query: string,
  options?: SoundtrackApiOptions,
) => Promise<SearchResponse>;

export interface TrackPickerProps {
  enabled: boolean;
  selected: readonly SelectedTrack[];
  onChange: (selected: SelectedTrack[]) => void;
  prefetchStatus?: PrefetchStatus | undefined;
  search?: TrackSearchFn | undefined;
  debounceMs?: number | undefined;
  maxSelected?: number | undefined;
  class?: string | undefined;
}

export function TrackPicker(props: TrackPickerProps) {
  if (!props.enabled) return null;
  return <TrackPickerEnabled {...props} />;
}

function TrackPickerEnabled({
  selected,
  onChange,
  prefetchStatus = "idle",
  search,
  debounceMs = 300,
  maxSelected = MAX_SELECTED_TRACKS,
  class: className,
}: TrackPickerProps) {
  const limit = Math.max(
    1,
    Math.min(MAX_SELECTED_TRACKS, Math.trunc(maxSelected)),
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly TrackSearchResult[]>([]);
  const [versions, setVersions] = useState<Record<string, string>>({});
  const [searching, setSearching] = useState(false);
  const [searchDone, setSearchDone] = useState(false);
  const [error, setError] = useState<TrackPickerError | null>(null);
  const searchRef = useRef<TrackSearchFn>(search ?? searchTracks);
  searchRef.current = search ?? searchTracks;

  useEffect(() => {
    const runSearch = searchRef.current;
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      setResults([]);
      setSearching(false);
      setSearchDone(false);
      setError(null);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setSearching(true);
    setSearchDone(false);
    setError(null);
    const timer = setTimeout(
      () => {
        void runSearch(trimmed, { signal: controller.signal })
          .then((response) => {
            if (!active) return;
            setResults(
              response.items.map((item) => ({
                ...toSelectedTrack(item),
                ...(item.version ? { version: item.version } : {}),
              })),
            );
            setVersions((prev) => {
              let changed = false;
              const next = { ...prev };
              for (const item of response.items) {
                if (item.version && next[item.id] !== item.version) {
                  next[item.id] = item.version;
                  changed = true;
                }
              }
              return changed ? next : prev;
            });
            setSearching(false);
            setSearchDone(true);
          })
          .catch((caught: unknown) => {
            if (!active || isAbortError(caught)) return;
            setResults([]);
            setSearching(false);
            setSearchDone(true);
            setError(
              caught instanceof SoundtrackApiError &&
                caught.code === "rate_limited"
                ? "rate_limited"
                : "failed",
            );
          });
      },
      Math.max(0, debounceMs),
    );
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, debounceMs]);

  return (
    <TrackPickerView
      query={query}
      results={results}
      selected={selected}
      versions={versions}
      searching={searching}
      searchDone={searchDone}
      error={error}
      prefetchStatus={prefetchStatus}
      maxSelected={limit}
      onQueryChange={(value) => setQuery(limitSearchQuery(value))}
      onToggle={(item) => onChange(toggleSelectedTrack(selected, item, limit))}
      onRemove={(id) => onChange(selected.filter((track) => track.id !== id))}
      class={className}
      ocrSlot={
        <OcrTrackImport
          selected={selected}
          maxSelected={limit}
          onChange={onChange}
        />
      }
    />
  );
}
