import type { DeckSlide } from "@tgwrapped/contracts";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { buildProbeDeck } from "./deck/buildDeck.ts";
import type { TelegramChatInfo } from "./parser/parseTelegram.ts";
import type { ParseResponse } from "./parser/protocol.ts";
import { downloadBlob, slideToPng } from "./render/exportPng.ts";
import { ensureFontsLoaded } from "./render/fonts.ts";
import {
  CANONICAL_HEIGHT,
  CANONICAL_WIDTH,
  renderSlide,
  slideToText,
} from "./render/renderSlide.ts";
import { texts } from "./ui/texts.ts";
import "./styles.css";

interface ProgressState {
  bytesRead: number;
  totalBytes: number;
}

type Status = "idle" | "parsing" | "choosing" | "ready" | "error";

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function App() {
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [slide, setSlide] = useState<DeckSlide | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [chats, setChats] = useState<TelegramChatInfo[] | null>(null);
  const [selectedChat, setSelectedChat] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const pendingFileRef = useRef<File | null>(null);

  useEffect(() => {
    void ensureFontsLoaded();
    return () => {
      workerRef.current?.terminate();
    };
  }, []);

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
        0,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [slide]);

  function startParse(file: File, chatIndex?: number) {
    workerRef.current?.terminate();
    setStatus("parsing");
    setProgress(null);
    setSlide(null);
    setError(null);
    setChats(null);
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
      const built = buildProbeDeck(data.summary);
      setSlide(built.slide);
      setStatus("ready");
      worker.terminate();
      workerRef.current = null;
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
      tz: browserTimeZone(),
      ...(chatIndex === undefined ? {} : { chatIndex }),
    });
  }

  function handleFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    startParse(file);
  }

  async function handleExport() {
    if (!slide || exporting) return;
    setExporting(true);
    setError(null);
    try {
      await ensureFontsLoaded();
      const blob = await slideToPng(slide);
      downloadBlob(blob, "wrapped-01.png");
    } catch {
      setError(texts.downloadFailed);
    } finally {
      setExporting(false);
    }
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
      <header class="header">
        <h1>{texts.appTitle}</h1>
      </header>

      <section class="upload">
        <label class="upload-label">
          <span>{texts.uploadLabel}</span>
          <input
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
                  startParse(pendingFileRef.current, selectedChat);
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

      {slide && (
        <section class="stage">
          <div class="canvas-frame">
            <canvas
              ref={canvasRef}
              width={CANONICAL_WIDTH}
              height={CANONICAL_HEIGHT}
              aria-label={texts.a11y.slideCanvas}
            />
          </div>
          <p class="sr-only">{slideToText(slide)}</p>
          <button
            class="primary"
            type="button"
            onClick={handleExport}
            disabled={exporting}
          >
            {texts.downloadPng}
          </button>
        </section>
      )}
    </main>
  );
}

const root = document.getElementById("app");
if (root) {
  render(<App />, root);
}
