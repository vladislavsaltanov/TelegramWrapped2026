import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useRef,
} from "react";

export interface ReflectiveStat {
  label: string;
  value: string;
}

export interface ReflectiveCardProps {
  name?: string;
  initials?: string;
  role?: string;
  badge?: string;
  status?: string | undefined;
  idLabel?: string | undefined;
  idValue?: string | undefined;
  stats?: readonly ReflectiveStat[];
  accentA?: string;
  accentB?: string;
  /** Webcam is never enabled. */
  webcam?: boolean;
  className?: string;
  children?: ReactNode;
}

export function ReflectiveCard({
  name,
  initials = "✦",
  role,
  badge = "WRAPPED 2026",
  status,
  idLabel,
  idValue,
  stats = [],
  accentA = "#FFC7A0",
  accentB = "#B9B4FF",
  webcam = false,
  className,
  children,
}: ReflectiveCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  void webcam; // Deliberately never requests the camera.
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || event.pointerType === "touch") return;
    const rect = el.getBoundingClientRect();
    const x = (event.clientX - rect.left) / Math.max(rect.width, 1);
    const y = (event.clientY - rect.top) / Math.max(rect.height, 1);
    el.style.setProperty("--rc-x", `${(x * 100).toFixed(1)}%`);
    el.style.setProperty("--rc-y", `${(y * 100).toFixed(1)}%`);
    el.style.setProperty("--rc-angle", `${(-35 + x * 70).toFixed(1)}deg`);
  };
  const onLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--rc-x", "35%");
    el.style.setProperty("--rc-y", "25%");
    el.style.setProperty("--rc-angle", "-20deg");
  };
  return (
    <article
      ref={ref}
      className={`reflective-card ${className ?? ""}`.trim()}
      style={{ "--rc-a": accentA, "--rc-b": accentB } as CSSProperties}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      <div className="reflective-card__foil" aria-hidden="true" />
      <div className="reflective-card__grain" aria-hidden="true" />
      <div className="reflective-card__content">
        <div className="reflective-card__top">
          <span className="reflective-card__badge">{badge}</span>
          <span className="reflective-card__mark" aria-hidden="true">
            ✦
          </span>
        </div>
        <div className="reflective-card__portrait" aria-hidden="true">
          <span>{initials}</span>
        </div>
        {name !== undefined && (
          <h3 className="reflective-card__name">{name}</h3>
        )}
        {role !== undefined && <p className="reflective-card__role">{role}</p>}
        {status !== undefined && (
          <p className="reflective-card__status">{status}</p>
        )}
        {idLabel !== undefined && idValue !== undefined && (
          <p className="reflective-card__id">
            <span>{idLabel}</span>
            <strong>{idValue}</strong>
          </p>
        )}
        {stats.length > 0 && (
          <dl className="reflective-card__stats">
            {stats.slice(0, 4).map((stat) => (
              <div key={stat.label}>
                <dt>{stat.label}</dt>
                <dd>{stat.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {children}
      </div>
    </article>
  );
}
