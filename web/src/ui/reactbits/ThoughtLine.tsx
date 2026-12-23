export interface ThoughtLineProps {
  label: string;
  doneLabel?: string;
  steps?: readonly string[];
  working?: boolean;
  elapsedSec?: number;
  className?: string;
}

export function ThoughtLine({
  label,
  doneLabel,
  steps = [],
  working = true,
  elapsedSec = 0,
  className,
}: ThoughtLineProps) {
  const done = !working;
  const seconds = Math.max(0, elapsedSec).toFixed(1);
  return (
    <section
      className={`thought-line ${done ? "is-done" : "is-working"} ${className ?? ""}`.trim()}
      aria-label={label}
      aria-live="polite"
    >
      <div className="thought-line__head">
        <span className="thought-line__glyph" aria-hidden="true">
          ✦
        </span>
        <span className="thought-line__label">
          {done ? (doneLabel ?? label) : label}
        </span>
        {steps.length > 0 && (
          <span className="thought-line__timer" aria-hidden="true">
            {seconds} с
          </span>
        )}
      </div>
      {steps.length > 0 && (
        <ol className="thought-line__steps">
          {steps.map((step, index) => {
            const state =
              done || index < steps.length - 1
                ? "done"
                : index === steps.length - 1
                  ? "current"
                  : "pending";
            return (
              <li
                key={step}
                className={`thought-line__step thought-line__step--${state}`}
              >
                <span className="thought-line__mark" aria-hidden="true">
                  {state === "done" ? "✓" : state === "current" ? "●" : "○"}
                </span>
                <span>{step}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
