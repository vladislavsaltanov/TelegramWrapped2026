import { useEffect, useId, useState } from "react";
import ShinyText from "./ShinyText.tsx";
import "./ThoughtLine.css";

/**
 * ThoughtLine — React Bits ThoughtLine concept adapted to CSS motion + ShinyText.
 * Original concept: https://reactbits.dev — Copyright (c) 2026 David Haz (MIT + Commons Clause).
 * Local changes: no motion/react or Hugeicons dependencies; CSS breath/pulse motion, inline SVG
 * icons (currentColor, non-scaling-stroke), native button + aria-expanded trace toggle, props-driven labels.
 */
export interface ThoughtLineProps {
  label: string;
  doneLabel?: string;
  steps?: string[];
  /** Index of the currently running step (0..steps.length-1). steps.length means all done. */
  activeStep?: number;
  working: boolean;
  /** Elapsed seconds override; when omitted, counts up while `working`. */
  elapsed?: number;
  showTimer?: boolean;
  collapsible?: boolean;
  defaultOpen?: boolean;
  color?: string;
  glyphColor?: string;
  shimmerColor?: string;
  traceToggleLabel?: string;
  className?: string;
}

export default function ThoughtLine({
  label,
  doneLabel,
  steps = [],
  activeStep,
  working,
  elapsed,
  showTimer = true,
  collapsible = true,
  defaultOpen = true,
  color = "#F5EFE6",
  glyphColor = "#F4B860",
  shimmerColor = "#FFF3D6",
  traceToggleLabel,
  className,
}: ThoughtLineProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [tickSeconds, setTickSeconds] = useState(0);
  const rawId = useId();
  const traceId = `thought-trace-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useEffect(() => {
    if (!working || elapsed !== undefined || !showTimer) return;
    const started = performance.now();
    const id = window.setInterval(() => {
      setTickSeconds((performance.now() - started) / 1000);
    }, 200);
    return () => window.clearInterval(id);
  }, [working, elapsed, showTimer]);

  const currentStep = activeStep ?? (working ? 0 : steps.length);
  const seconds = elapsed ?? (working ? tickSeconds : tickSeconds);
  const secondsText = `${Math.max(0, Math.floor(seconds))} с`;
  const headline = working ? label : doneLabel || label;
  const hasTrace = steps.length > 0;
  const isExpanded = !collapsible || open;

  return (
    <div
      className={`thought-line${working ? " thought-line--working" : " thought-line--done"}${className ? ` ${className}` : ""}`}
      style={{ color }}
      data-working={working ? "true" : "false"}
    >
      <div className="thought-line__row">
        <span
          className="thought-line__glyph"
          style={{ color: glyphColor }}
          aria-hidden="true"
        >
          {working ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="currentColor"
            >
              <path d="M12 1.8c.6 5.7 4.5 9.6 10.2 10.2-5.7.6-9.6 4.5-10.2 10.2C11.4 16.5 7.5 12.6 1.8 12 7.5 11.4 11.4 7.5 12 1.8Z" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 6 9 17l-5-5" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
        </span>

        <div className="thought-line__headline">
          {working ? (
            <ShinyText
              text={headline}
              color={color}
              shineColor={shimmerColor}
              trigger="loop"
              speed={2.2}
              delay={0.9}
              shineWidth={26}
            />
          ) : (
            <span>{headline}</span>
          )}
          {showTimer ? (
            <span className="thought-line__timer"> · {secondsText}</span>
          ) : null}
        </div>

        {hasTrace && collapsible ? (
          <button
            type="button"
            className="thought-line__toggle"
            aria-expanded={isExpanded}
            aria-controls={traceId}
            onClick={() => setOpen((v) => !v)}
          >
            <span>
              {traceToggleLabel ?? `${open ? "Скрыть" : "Показать"} этапы`}
            </span>
            <svg
              className="thought-line__chevron"
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" vectorEffect="non-scaling-stroke" />
            </svg>
          </button>
        ) : null}
      </div>

      {hasTrace && isExpanded ? (
        <ol className="thought-line__steps" id={traceId}>
          {steps.map((step, index) => {
            const state =
              index < currentStep
                ? "done"
                : index === currentStep && working
                  ? "active"
                  : "pending";
            return (
              <li
                key={`${index}-${step}`}
                className={`thought-line__step thought-line__step--${state}`}
                {...(state === "active" ? { "aria-current": "step" } : {})}
              >
                <span className="thought-line__step-mark" aria-hidden="true">
                  {state === "done" ? (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      width="14"
                      height="14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path
                        d="M20 6 9 17l-5-5"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                  ) : state === "active" ? (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      width="14"
                      height="14"
                      fill="currentColor"
                    >
                      <path d="M12 2c.5 5.2 4.3 9 9.5 9.5-5.2.5-9 4.3-9.5 9.5C11.5 15.8 7.7 12 2.5 11.5 7.7 11 11.5 7.2 12 2Z" />
                    </svg>
                  ) : (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      width="14"
                      height="14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    >
                      <circle
                        cx="12"
                        cy="12"
                        r="6"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                  )}
                </span>
                <span className="thought-line__step-text">{step}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}
