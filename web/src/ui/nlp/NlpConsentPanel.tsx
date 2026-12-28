import type { Deck } from "@tgwrapped/contracts";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { applyNlpToDeck, type NlpAggregate } from "../../nlp/aggregator.ts";
import { getDefaultNlpStore, type NlpStore } from "../../nlp/nlpStore.ts";
import {
  type AiTransport,
  createHttpAiTransport,
} from "../../nlp/queueClient.ts";
import { type NlpProgress, runNlpSession } from "../../nlp/runner.ts";
import type { NlpSampleItem } from "../../nlp/sampler.ts";
import { texts } from "../texts.ts";

export interface NlpConsentPanelProps {
  deck: Deck;
  sample: readonly NlpSampleItem[];
  /** Store key `${chatId}|${year}`. */
  sessionKey: string;
  onApplyDeck: (deck: Deck) => void;
  store?: NlpStore;
  transport?: AiTransport;
}

type PanelState =
  | { kind: "idle" }
  | { kind: "running"; progress: NlpProgress }
  | { kind: "done"; sampleSize: number }
  | { kind: "cached"; aggregate: NlpAggregate }
  | { kind: "cancelled" }
  | { kind: "error"; code: string };

const CONSENT_STORAGE_KEY = "tgwrapped.nlpConsent.v1";

function readStoredConsent(sessionKey: string): boolean {
  try {
    return sessionStorage.getItem(CONSENT_STORAGE_KEY) === sessionKey;
  } catch {
    return false;
  }
}

function writeStoredConsent(sessionKey: string | null): void {
  try {
    if (sessionKey === null) sessionStorage.removeItem(CONSENT_STORAGE_KEY);
    else sessionStorage.setItem(CONSENT_STORAGE_KEY, sessionKey);
  } catch {
    // sessionStorage may be disabled; per-click consent still works.
  }
}

export function NlpConsentPanel({
  deck,
  sample,
  sessionKey,
  onApplyDeck,
  store: storeProp,
  transport: transportProp,
}: NlpConsentPanelProps) {
  const [state, setState] = useState<PanelState>({ kind: "idle" });
  const [pendingCount, setPendingCount] = useState(0);
  const [hiddenByUser, setHiddenByUser] = useState(false);

  const storeRef = useRef<NlpStore | null>(null);
  if (storeRef.current === null) {
    storeRef.current = storeProp ?? getDefaultNlpStore();
  }
  const transportRef = useRef<AiTransport | null>(null);
  if (transportRef.current === null) {
    transportRef.current = transportProp ?? createHttpAiTransport();
  }
  const abortRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);
  const mountedRef = useRef(true);
  const deckRef = useRef(deck);
  deckRef.current = deck;
  const sampleRef = useRef(sample);
  sampleRef.current = sample;
  const hasStartedRef = useRef(false);
  const onApplyRef = useRef(onApplyDeck);
  onApplyRef.current = onApplyDeck;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const startRun = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    hasStartedRef.current = true;
    const sample = sampleRef.current;
    const store = storeRef.current;
    const transport = transportRef.current;
    if (!store || !transport) return;
    const controller = new AbortController();
    abortRef.current = controller;
    writeStoredConsent(sessionKey);
    if (mountedRef.current) {
      setState({
        kind: "running",
        progress: {
          phase: "submitting",
          verifiedCount: 0,
          totalCount: sample.length,
        },
      });
    }

    const outcome = await runNlpSession({
      sessionKey,
      sample,
      store,
      transport,
      signal: controller.signal,
      onProgress: (progress) => {
        if (mountedRef.current) {
          setState({ kind: "running", progress });
        }
      },
    });

    runningRef.current = false;
    if (outcome.status === "done" || outcome.status === "cancelled") {
      // Revoke per-tab auto-resume consent on completion or cancellation so a
      // subsequent reload never restarts sending chat windows on its own.
      writeStoredConsent(null);
    }
    if (!mountedRef.current) return;
    if (outcome.status === "done") {
      onApplyRef.current(applyNlpToDeck(deckRef.current, outcome.aggregate));
      setState({ kind: "done", sampleSize: outcome.aggregate.sampleSize });
      const existing = await store.get(sessionKey).catch(() => null);
      if (mountedRef.current) {
        setPendingCount(
          existing && !existing.done ? existing.pending.length : 0,
        );
      }
    } else if (outcome.status === "cancelled") {
      setState({ kind: "cancelled" });
      const existing = await store.get(sessionKey).catch(() => null);
      if (mountedRef.current) {
        setPendingCount(existing ? existing.pending.length : 0);
      }
    } else {
      setState({ kind: "error", code: outcome.errorCode });
      const existing = await store.get(sessionKey).catch(() => null);
      if (mountedRef.current) {
        setPendingCount(existing ? existing.pending.length : 0);
      }
    }
  }, [sessionKey]);

  // Mount / chat change: discover resumable or completed checkpoint in IDB.
  useEffect(() => {
    let active = true;
    const store = storeRef.current;
    if (!store) return;
    void store.get(sessionKey).then((record) => {
      if (!active || !record || hasStartedRef.current || runningRef.current)
        return;
      if (record.done && record.aggregated) {
        setState({ kind: "cached", aggregate: record.aggregated });
        return;
      }
      if (!record.done) {
        setPendingCount(record.pending.length);
        // Resume automatically only if consent was already given in this tab session.
        if (readStoredConsent(sessionKey) && record.pending.length > 0) {
          void startRun();
        }
      }
    });
    return () => {
      active = false;
    };
  }, [sessionKey, startRun]);

  const handleCancel = () => {
    writeStoredConsent(null);
    abortRef.current?.abort();
  };

  const handleWipe = async () => {
    abortRef.current?.abort();
    await storeRef.current?.delete(sessionKey).catch(() => {});
    writeStoredConsent(null);
    if (mountedRef.current) {
      setPendingCount(0);
      setState({ kind: "idle" });
    }
  };

  const t = texts.nlp;

  if (hiddenByUser) {
    return (
      <section
        class="nlp-banner"
        data-nav-ignore="true"
        aria-label={t.summaryTitle}
      >
        <span class="hint">{t.dismissingNote}</span>{" "}
        <button
          type="button"
          data-nav-ignore="true"
          onClick={() => setHiddenByUser(false)}
        >
          {t.summaryTitle}
        </button>
      </section>
    );
  }

  return (
    <section
      class="nlp-banner"
      data-nav-ignore="true"
      aria-label={t.summaryTitle}
    >
      <div class="nlp-banner-head">
        <strong>{t.summaryTitle}</strong>
      </div>
      <div class="nlp-panel-body">
        <p class="hint">{t.dismissingNote}</p>

        {state.kind === "idle" ? (
          <>
            <p>{t.consentBody}</p>
            {sample.length > 0 || pendingCount > 0 ? (
              <div class="nlp-actions">
                <button
                  type="button"
                  data-nav-ignore="true"
                  onClick={() => void startRun()}
                >
                  {pendingCount > 0 && sample.length === 0
                    ? t.resumeButton(pendingCount)
                    : t.startButton}
                </button>
                <button
                  type="button"
                  data-nav-ignore="true"
                  onClick={() => setHiddenByUser(true)}
                >
                  {t.noButton}
                </button>
              </div>
            ) : (
              <p class="hint">{t.dismissingNote}</p>
            )}
          </>
        ) : null}

        {state.kind === "cached" ? (
          <>
            <p>{t.cachedLabel}</p>
            <div class="nlp-actions">
              <button
                type="button"
                data-nav-ignore="true"
                onClick={() =>
                  onApplyDeck(applyNlpToDeck(deckRef.current, state.aggregate))
                }
              >
                {t.applyCachedButton}
              </button>
              <button
                type="button"
                data-nav-ignore="true"
                onClick={() => void handleWipe()}
              >
                {t.wipeButton}
              </button>
            </div>
          </>
        ) : null}

        {state.kind === "running" ? (
          <div role="status" aria-live="polite">
            <p>
              {state.progress.phase === "submitting"
                ? t.runningLabel
                : state.progress.phase === "queued"
                  ? t.queuedLabel
                  : t.runningLabel}
            </p>
            {state.progress.position !== undefined &&
            state.progress.position !== null ? (
              <p>{t.positionLabel(state.progress.position)}</p>
            ) : null}
            {state.progress.reason === "cpu_load" ? (
              <p>{t.reasonCpu}</p>
            ) : state.progress.reason === "ram_load" ? (
              <p>{t.reasonRam}</p>
            ) : state.progress.reason === "busy" ? (
              <p>{t.reasonBusy}</p>
            ) : null}
            {state.progress.cpuLoad !== undefined ? (
              <p class="hint">
                {t.cpuLoadLabel}: {Math.round(state.progress.cpuLoad)}% ·{" "}
                {t.ramLoadLabel}: {Math.round(state.progress.ramLoad ?? 0)}%
              </p>
            ) : null}
            <p>
              {t.verifiedLabel(
                state.progress.verifiedCount,
                state.progress.totalCount,
              )}
            </p>
            <progress
              max={Math.max(1, state.progress.totalCount)}
              value={state.progress.verifiedCount}
            />
            <div class="nlp-actions">
              <button
                type="button"
                data-nav-ignore="true"
                onClick={handleCancel}
              >
                {t.cancelButton}
              </button>
            </div>
          </div>
        ) : null}

        {state.kind === "done" ? (
          <p role="status">{t.doneLabel(state.sampleSize)}</p>
        ) : null}

        {state.kind === "cancelled" ? (
          <div>
            <p role="status">{t.cancelledLabel}</p>
            <div class="nlp-actions">
              {pendingCount > 0 ? (
                <button
                  type="button"
                  data-nav-ignore="true"
                  onClick={() => void startRun()}
                >
                  {t.resumeButton(pendingCount)}
                </button>
              ) : null}
              <button
                type="button"
                data-nav-ignore="true"
                onClick={() => void handleWipe()}
              >
                {t.wipeButton}
              </button>
            </div>
          </div>
        ) : null}

        {state.kind === "error" ? (
          <div>
            <p role="alert">{t.errorLabel(state.code)}</p>
            <div class="nlp-actions">
              <button
                type="button"
                data-nav-ignore="true"
                onClick={() => void startRun()}
              >
                {t.retryButton}
              </button>
              <button
                type="button"
                data-nav-ignore="true"
                onClick={() => void handleWipe()}
              >
                {t.wipeButton}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
