import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useRef,
} from "react";

export interface HoloCardProps {
  initials?: string;
  name?: string;
  label?: string;
  hint?: string;
  accentA?: string;
  accentB?: string;
  className?: string;
  children?: ReactNode;
}

export function HoloCard({
  initials = "✦",
  name,
  label,
  hint,
  accentA = "#FFC7A0",
  accentB = "#F7A6C1",
  className,
  children,
}: HoloCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || event.pointerType === "touch") return;
    const rect = el.getBoundingClientRect();
    const x = (event.clientX - rect.left) / Math.max(rect.width, 1);
    const y = (event.clientY - rect.top) / Math.max(rect.height, 1);
    el.style.setProperty("--holo-x", `${(x * 100).toFixed(1)}%`);
    el.style.setProperty("--holo-y", `${(y * 100).toFixed(1)}%`);
    el.style.setProperty("--holo-rx", `${((0.5 - y) * 12).toFixed(2)}deg`);
    el.style.setProperty("--holo-ry", `${((x - 0.5) * 14).toFixed(2)}deg`);
    el.classList.add("is-sheened");
  };
  const onLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--holo-x", "50%");
    el.style.setProperty("--holo-y", "35%");
    el.style.setProperty("--holo-rx", "0deg");
    el.style.setProperty("--holo-ry", "0deg");
    el.classList.remove("is-sheened");
  };
  return (
    <div
      ref={ref}
      className={`holo-card ${className ?? ""}`.trim()}
      style={{ "--holo-a": accentA, "--holo-b": accentB } as CSSProperties}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      <div className="holo-card__inner">
        <div className="holo-card__glare" aria-hidden="true" />
        <div className="holo-card__art" aria-hidden="true">
          <span className="holo-card__initials">{initials}</span>
          <span className="holo-card__orbit holo-card__orbit--a" />
          <span className="holo-card__orbit holo-card__orbit--b" />
        </div>
        <div className="holo-card__body">
          {label !== undefined && <p className="holo-card__label">{label}</p>}
          {name !== undefined && <p className="holo-card__name">{name}</p>}
          {children}
          {hint !== undefined && <p className="holo-card__hint">{hint}</p>}
        </div>
      </div>
    </div>
  );
}
