import type {
  Deck,
  RecordsGuessOption,
  RecordsLibrary,
  RecordsLibraryItem,
  RecordsRow,
} from "@tgwrapped/contracts";
import { useState } from "preact/hooks";
import { texts } from "../texts.ts";
import { formatNumber, participantLabel } from "./format.ts";

const MATRIX_CELLS = Array.from({ length: 168 }, (_, i) => ({
  id: `matrix-cell-${i}`,
  offset: i,
}));

function formatVal(value: string | number): string {
  return typeof value === "number" ? formatNumber(value) : value;
}

function optionLabel(deck: Deck, opt: RecordsGuessOption): string {
  if (opt.participantId) {
    const base = participantLabel(deck, opt.participantId);
    return opt.label ? `${base} — ${opt.label}` : base;
  }
  return opt.label;
}

export function recordsRowLabel(row: RecordsRow, deck: Deck): string {
  const p1 = row.participantId ? participantLabel(deck, row.participantId) : "";
  const p2 = row.targetParticipantId
    ? participantLabel(deck, row.targetParticipantId)
    : "";
  const people = p1 && p2 ? `${p1} → ${p2}` : p1 || p2;
  const label = row.label.trim();
  if (people && label) return `${people} — ${label}`;
  return people || label || "—";
}

export function ReceiptsTables({
  item,
  deck,
}: {
  item: RecordsLibraryItem;
  deck: Deck;
}) {
  const t = texts.recordsLibrary.ui;
  const rows = item.rows ?? [];
  const monthly = item.monthly ?? [];
  if (rows.length === 0 && monthly.length === 0) return null;
  return (
    <div class="records-receipts-tables">
      {rows.length > 0 && (
        <div class="records-top-block">
          <h5>{t.topTitle(rows.length)}</h5>
          <ul class="plain-list">
            {rows.map((r, i) => (
              <li key={`${recordsRowLabel(r, deck)}-${String(r.value)}-${i}`}>
                {recordsRowLabel(r, deck)}:{" "}
                <strong>{formatVal(r.value)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      {monthly.length > 0 && (
        <div class="records-monthly-block">
          <h5>{t.monthlyTitle}</h5>
          <ul class="plain-list">
            {monthly.map((m) => (
              <li key={m.month}>
                {m.label} ({m.month}): <strong>{formatVal(m.value)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function RecordsItemBody({
  item,
  deck,
}: {
  item: RecordsLibraryItem;
  deck: Deck;
}) {
  const t = texts.recordsLibrary.ui;
  const facts = item.facts ?? [];
  const rows = item.rows ?? [];
  const monthly = item.monthly ?? [];
  const grid = item.grid ?? [];

  return (
    <div class="records-item-body">
      {item.context && (
        <p class="records-context">
          {t.contextLabel}: {item.context}
        </p>
      )}
      {item.detail && <p class="records-detail">{item.detail}</p>}
      {facts.length > 0 && (
        <div class="records-facts">
          <h5>{t.factsTitle}</h5>
          <ul class="plain-list">
            {facts.map((r, i) => (
              <li key={`${recordsRowLabel(r, deck)}-${i}`}>
                {recordsRowLabel(r, deck)}:{" "}
                <strong>{formatVal(r.value)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      {grid.length === 168 && (
        <div class="records-matrix">
          <p>{t.matrixTitle}</p>
          <div
            class="records-heatmap"
            aria-hidden="true"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(24, minmax(0, 1fr))",
              gap: "2px",
              margin: "10px 0 12px",
            }}
          >
            {(() => {
              const maxGrid = Math.max(1, ...grid);
              return MATRIX_CELLS.map(({ id, offset }) => {
                const intensity = Math.min(
                  1,
                  Math.max(0, (grid[offset] ?? 0) / maxGrid),
                );
                return (
                  <span
                    key={id}
                    style={{
                      display: "block",
                      aspectRatio: "1",
                      borderRadius: "2px",
                      backgroundColor:
                        intensity < 0.03
                          ? "#282831"
                          : `rgba(213, 250, 105, ${(0.2 + intensity * 0.8).toFixed(2)})`,
                    }}
                  />
                );
              });
            })()}
          </div>
          <ul class="plain-list records-matrix-numbers">
            {texts.recordsLibrary.weekdayNames.map((dayName, w) => (
              <li key={dayName}>
                {dayName}: {grid.slice(w * 24, w * 24 + 24).join(", ")}
              </li>
            ))}
          </ul>
        </div>
      )}
      {grid.length === 48 && (
        <div class="records-pair-curves">
          <p>{t.pairCurvesTitle}</p>
          <svg
            class="records-curve-svg"
            viewBox="0 0 240 72"
            aria-hidden="true"
            style={{
              display: "block",
              width: "100%",
              height: "72px",
              margin: "8px 0",
            }}
          >
            {[0, 1].map((series) => {
              const values = grid.slice(series * 24, series * 24 + 24);
              const max = Math.max(1, ...values);
              const pts = values
                .map((v, h) => {
                  const x = (h / 23) * 236 + 2;
                  const y = 66 - (v / max) * 58;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(" ");
              return (
                <polyline
                  key={series}
                  points={pts}
                  fill="none"
                  stroke={series === 0 ? "#D5FA69" : "#B5A7FF"}
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              );
            })}
          </svg>
          <p>
            {item.participantId
              ? participantLabel(deck, item.participantId)
              : "—"}
            : {grid.slice(0, 24).join(", ")}
          </p>
          <p>
            {item.targetParticipantId
              ? participantLabel(deck, item.targetParticipantId)
              : "—"}
            : {grid.slice(24, 48).join(", ")}
          </p>
        </div>
      )}
      {(rows.length > 0 || monthly.length > 0) && (
        <details class="records-receipts-details">
          <summary>{t.showReceipts}</summary>
          <ReceiptsTables item={item} deck={deck} />
        </details>
      )}
    </div>
  );
}

export function RecordCard({
  item,
  deck,
}: {
  item: RecordsLibraryItem;
  deck: Deck;
}) {
  const t = texts.recordsLibrary.ui;
  const [revealed, setRevealed] = useState(false);
  const [chosenId, setChosenId] = useState<string | null>(null);

  const guess = item.available ? item.guess : undefined;
  const hasGuess = guess !== undefined;
  const hidden = hasGuess && !revealed && guess !== undefined;

  return (
    <article
      class="records-card"
      data-record-num={item.num}
      data-revealed={hidden ? "false" : "true"}
    >
      <h4>
        №{item.num} · {item.title}
      </h4>
      {!hidden && item.available && item.participantId && (
        <p class="records-person">
          {participantLabel(deck, item.participantId)}
          {item.targetParticipantId && item.num !== 41
            ? ` → ${participantLabel(deck, item.targetParticipantId)}`
            : ""}
        </p>
      )}
      {!item.available && (
        <p class="records-unavailable-note">
          {t.unavailShort}
          {item.reason ? `: ${item.reason}` : ""}
        </p>
      )}
      {hidden && guess ? (
        <div class="records-guess-box">
          <p class="records-guess-badge">{t.guessBeforeRevealBadge}</p>
          <p class="records-guess-question">{guess.question}</p>
          <ul class="plain-list records-options">
            {guess.options.map((opt) => (
              <li key={opt.id}>
                <button
                  type="button"
                  class="records-option-btn"
                  data-option-id={opt.id}
                  onClick={() => {
                    setChosenId(opt.id);
                    setRevealed(true);
                  }}
                >
                  {optionLabel(deck, opt)}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            class="records-skip-guess-btn"
            onClick={() => {
              setChosenId(null);
              setRevealed(true);
            }}
          >
            {t.showAnswer}
          </button>
        </div>
      ) : (
        item.available && (
          <div class="records-revealed-box">
            {guess && (
              <div class="records-guess-result">
                <ul class="plain-list records-options">
                  {guess.options.map((opt) => (
                    <li key={opt.id}>
                      <button
                        type="button"
                        class="records-option-btn"
                        disabled
                        data-option-id={opt.id}
                        data-correct={
                          opt.id === guess.correctOptionId ? "true" : "false"
                        }
                        data-chosen={opt.id === chosenId ? "true" : "false"}
                      >
                        {optionLabel(deck, opt)}
                        {opt.id === guess.correctOptionId
                          ? t.correctAnswerSuffix
                          : ""}
                      </button>
                    </li>
                  ))}
                </ul>
                {chosenId !== null && (
                  <p role="status" class="records-guess-feedback">
                    {chosenId === guess.correctOptionId
                      ? t.correctOption
                      : t.wrongOption}
                  </p>
                )}
              </div>
            )}
            <p class="records-value" data-record-value={item.num}>
              <strong>{formatVal(item.value)}</strong>
            </p>
            <RecordsItemBody item={item} deck={deck} />
          </div>
        )
      )}
    </article>
  );
}

export interface RecordsLibraryPanelProps {
  library: RecordsLibrary;
  deck: Deck;
  mode: "showcase" | "other";
  onClose: () => void;
  onSwitchMode: (mode: "showcase" | "other") => void;
}

export function RecordsLibraryPanel(props: RecordsLibraryPanelProps) {
  const t = texts.recordsLibrary.ui;
  const { library, deck, mode } = props;
  const [selectedNum, setSelectedNum] = useState<number | null>(null);

  const byNum = new Map(library.items.map((i) => [i.num, i]));
  const featured = library.featuredNums
    .map((num) => byNum.get(num))
    .filter((x): x is RecordsLibraryItem => x !== undefined);
  const featuredSet = new Set(library.featuredNums);
  const remaining = library.items.filter(
    (i) => i.available && !featuredSet.has(i.num),
  );
  const unavailable = library.items.filter((i) => !i.available);

  const switchMode = (next: "showcase" | "other") => {
    setSelectedNum(null);
    props.onSwitchMode(next);
  };

  const selectedIndex =
    selectedNum !== null
      ? featured.findIndex((i) => i.num === selectedNum)
      : -1;
  const selectedItem =
    selectedIndex >= 0 ? (featured[selectedIndex] ?? null) : null;

  return (
    <aside
      class="records-library-panel"
      data-nav-ignore="true"
      data-testid="records-library-panel"
      data-mode={mode}
      aria-label={mode === "showcase" ? t.showcaseTitle : t.otherTitle}
    >
      <div class="records-toolbar">
        {mode === "showcase" ? (
          <button
            type="button"
            class="records-switch-other-btn"
            data-testid="records-switch-other"
            onClick={() => switchMode("other")}
          >
            {t.otherButton}
          </button>
        ) : (
          <button
            type="button"
            class="records-switch-showcase-btn"
            onClick={() => switchMode("showcase")}
          >
            {t.showcaseButton}
          </button>
        )}
        <button
          type="button"
          class="records-close-btn"
          data-testid="records-close"
          onClick={props.onClose}
        >
          {t.close}
        </button>
      </div>

      {mode === "showcase" ? (
        <div class="records-showcase-view">
          <h3>{t.showcaseTitle}</h3>
          <p>{t.showcaseHint}</p>
          <p>
            {t.availableCount(library.totalAvailable)} ·{" "}
            {t.featuredCount(library.featuredNums.length)}
          </p>
          <p class="records-pause-note">{t.navPausedNote}</p>

          {selectedItem === null ? (
            <ul class="plain-list records-featured-list">
              {featured.map((item) => (
                <li key={item.num}>
                  <button
                    type="button"
                    class="records-open-card-btn"
                    data-record-btn={item.num}
                    aria-label={t.openRecordAria(item.title)}
                    onClick={() => setSelectedNum(item.num)}
                  >
                    №{item.num} · {item.title}
                    {item.available && !item.guess
                      ? ` — ${formatVal(item.value)}`
                      : ""}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div class="records-single-card-view">
              <div class="records-card-nav">
                <button
                  type="button"
                  class="records-prev-card-btn"
                  onClick={() => {
                    const next =
                      (selectedIndex - 1 + featured.length) %
                      Math.max(1, featured.length);
                    const target = featured[next];
                    if (target) setSelectedNum(target.num);
                  }}
                >
                  {t.prevCard}
                </button>
                <span class="records-card-counter">
                  {t.cardOf(selectedIndex + 1, featured.length)}
                </span>
                <button
                  type="button"
                  class="records-next-card-btn"
                  onClick={() => {
                    const next =
                      (selectedIndex + 1) % Math.max(1, featured.length);
                    const target = featured[next];
                    if (target) setSelectedNum(target.num);
                  }}
                >
                  {t.nextCard}
                </button>
                <button
                  type="button"
                  class="records-back-grid-btn"
                  onClick={() => setSelectedNum(null)}
                >
                  {t.backToGrid}
                </button>
              </div>
              <RecordCard
                key={selectedItem.num}
                item={selectedItem}
                deck={deck}
              />
            </div>
          )}
        </div>
      ) : (
        <div class="records-other-view">
          <h3>{t.otherTitle}</h3>
          <p>{t.otherSubtitle}</p>
          <p>{t.availableCount(library.totalAvailable)}</p>
          <p class="records-pause-note">{t.navPausedNote}</p>

          <ul class="plain-list records-other-list">
            {remaining.map((item) => (
              <li key={item.num}>
                <RecordCard item={item} deck={deck} />
              </li>
            ))}
          </ul>

          {unavailable.length > 0 && (
            <details class="records-unavailable-details">
              <summary>
                {t.unavailableTitle} ({unavailable.length})
              </summary>
              <p>{t.unavailableHint}</p>
              <ul class="plain-list">
                {unavailable.map((item) => (
                  <li key={item.num}>
                    №{item.num} · {item.title}: {item.reason ?? t.unavailShort}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </aside>
  );
}
