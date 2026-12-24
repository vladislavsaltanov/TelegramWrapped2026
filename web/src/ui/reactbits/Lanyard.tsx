import {
  type CSSProperties,
  type PointerEvent,
  useEffect,
  useRef,
} from "react";

export interface LanyardProps {
  name: string;
  subtitle: string;
  initials: string;
  badge?: string;
  stats?: readonly { label: string; value: string }[];
  accentA?: string;
  accentB?: string;
  className?: string;
}

/**
 * Lightweight pass-on-a-lanyard adaptation. Kept in its own lazily imported
 * chunk; pointer drag pulls the badge and it springs back on release.
 */
export function Lanyard({
  name,
  subtitle,
  initials,
  badge = "ПРОПУСК 2026",
  stats = [],
  accentA = "#FFC7A0",
  accentB = "#B9B4FF",
  className,
}: LanyardProps) {
  const wrapRef = useRef<HTMLFieldSetElement>(null);
  const swingRef = useRef<HTMLDivElement>(null);
  const angleRef = useRef(0);
  const targetRef = useRef(0);
  const velocityRef = useRef(0);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const rafRef = useRef(0);
  const lastRef = useRef(0);

  useEffect(() => {
    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduce) return;
    const step = (now: number) => {
      rafRef.current = 0;
      const dt = lastRef.current
        ? Math.min(0.04, (now - lastRef.current) / 1000)
        : 1 / 60;
      lastRef.current = now;
      const target = draggingRef.current ? targetRef.current : 0;
      const stiffness = 90;
      const damping = 10;
      velocityRef.current +=
        (stiffness * (target - angleRef.current) -
          damping * velocityRef.current) *
        dt;
      angleRef.current += velocityRef.current * dt;
      if (swingRef.current) {
        swingRef.current.style.transform = `rotate(${angleRef.current.toFixed(3)}rad)`;
      }
      const moving =
        Math.abs(angleRef.current - target) > 0.0005 ||
        Math.abs(velocityRef.current) > 0.001;
      if (moving || draggingRef.current) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        lastRef.current = 0;
      }
    };
    const wake = () => {
      if (!rafRef.current) {
        lastRef.current = 0;
        rafRef.current = requestAnimationFrame(step);
      }
    };
    const el = wrapRef.current;
    if (!el) return;
    const onDown = (event: PointerEvent) => {
      draggingRef.current = true;
      startXRef.current = event.clientX;
      targetRef.current = angleRef.current;
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        // best effort
      }
      wake();
    };
    const onMove = (event: PointerEvent) => {
      if (!draggingRef.current) return;
      const dx = event.clientX - startXRef.current;
      targetRef.current = Math.max(-0.62, Math.min(0.62, dx / 260));
      wake();
    };
    const onUp = (event: PointerEvent) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      targetRef.current = 0;
      try {
        el.releasePointerCapture(event.pointerId);
      } catch {
        // best effort
      }
      wake();
    };
    const pointerDown = onDown as unknown as EventListener;
    const pointerMove = onMove as unknown as EventListener;
    const pointerUp = onUp as unknown as EventListener;
    el.addEventListener("pointerdown", pointerDown);
    el.addEventListener("pointermove", pointerMove);
    el.addEventListener("pointerup", pointerUp);
    el.addEventListener("pointercancel", pointerUp);
    // Gentle idle sway starts only once.
    velocityRef.current = 0.35;
    wake();
    return () => {
      cancelAnimationFrame(rafRef.current);
      el.removeEventListener("pointerdown", pointerDown);
      el.removeEventListener("pointermove", pointerMove);
      el.removeEventListener("pointerup", pointerUp);
      el.removeEventListener("pointercancel", pointerUp);
    };
  }, []);

  return (
    <fieldset
      ref={wrapRef}
      className={`lanyard ${className ?? ""}`.trim()}
      aria-label={`${badge}: ${name}, ${subtitle}`}
      style={
        { "--lanyard-a": accentA, "--lanyard-b": accentB } as CSSProperties
      }
    >
      <div ref={swingRef} className="lanyard__swing">
        <div className="lanyard__strap" aria-hidden="true">
          <span className="lanyard__strap-print">{badge}</span>
        </div>
        <div className="lanyard__clip" aria-hidden="true" />
        <div className="lanyard__badge">
          <div className="lanyard__badge-foil" aria-hidden="true" />
          <div className="lanyard__badge-head">
            <span className="lanyard__badge-mark" aria-hidden="true">
              ✦
            </span>
            <span>{badge}</span>
          </div>
          <div className="lanyard__portrait" aria-hidden="true">
            {initials}
          </div>
          <h3 className="lanyard__name">{name}</h3>
          <p className="lanyard__subtitle">{subtitle}</p>
          {stats.length > 0 && (
            <dl className="lanyard__stats">
              {stats.slice(0, 4).map((stat) => (
                <div key={stat.label}>
                  <dt>{stat.label}</dt>
                  <dd>{stat.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </fieldset>
  );
}

export default Lanyard;
