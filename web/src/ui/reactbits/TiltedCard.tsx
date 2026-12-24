import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useRef,
} from "react";

export interface TiltedCardProps {
  children?: ReactNode;
  className?: string;
  /** Gyroscope is intentionally disabled; pointer tilt only. */
  gyroscope?: boolean;
  maxTiltDeg?: number;
  scaleOnHover?: number;
  style?: CSSProperties;
}

export function TiltedCard({
  children,
  className,
  gyroscope = false,
  maxTiltDeg = 9,
  scaleOnHover = 1.02,
  style,
}: TiltedCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const reduceRef = useRef(false);
  // gyroscope is accepted for API parity with React Bits but never enabled.
  void gyroscope;

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || event.pointerType === "touch") return;
    if (typeof window !== "undefined" && !reduceRef.current) {
      reduceRef.current =
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
        false;
    }
    if (reduceRef.current) return;
    const rect = el.getBoundingClientRect();
    const nx = (event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
    const ny = (event.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
    el.style.setProperty("--tc-rx", `${(-ny * maxTiltDeg * 2).toFixed(2)}deg`);
    el.style.setProperty("--tc-ry", `${(nx * maxTiltDeg * 2).toFixed(2)}deg`);
    el.style.setProperty("--tc-scale", String(scaleOnHover));
    el.style.setProperty("--tc-lx", `${((nx + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty("--tc-ly", `${((ny + 0.5) * 100).toFixed(1)}%`);
    el.classList.add("is-tilting");
  };
  const onLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--tc-rx", "0deg");
    el.style.setProperty("--tc-ry", "0deg");
    el.style.setProperty("--tc-scale", "1");
    el.classList.remove("is-tilting");
  };
  return (
    <div
      ref={ref}
      className={`tilted-card ${className ?? ""}`.trim()}
      style={style}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      onPointerUp={onLeave}
    >
      <div className="tilted-card__inner">
        {children}
        <span className="tilted-card__shine" aria-hidden="true" />
      </div>
    </div>
  );
}
