import type { ReactNode } from "react";

export interface ProfileStat {
  label: string;
  value: string;
}

export interface ProfileAxis {
  code: string;
  label: string;
  value: number;
}

export interface ProfileCardProps {
  name: string;
  initials: string;
  typeLabel: string;
  status?: string;
  words?: readonly string[];
  stats?: readonly ProfileStat[];
  axes?: readonly ProfileAxis[];
  accentA?: string;
  accentB?: string;
  className?: string;
  children?: ReactNode;
}

export function ProfileCard({
  name,
  initials,
  typeLabel,
  status,
  words = [],
  stats = [],
  axes = [],
  accentA = "#FFC7A0",
  accentB = "#F7A6C1",
  className,
  children,
}: ProfileCardProps) {
  return (
    <article
      className={`profile-card ${className ?? ""}`.trim()}
      style={
        {
          "--profile-a": accentA,
          "--profile-b": accentB,
        } as React.CSSProperties
      }
    >
      <div className="profile-card__head">
        <div className="profile-card__avatar" aria-hidden="true">
          <span>{initials}</span>
          <i className="profile-card__ring" />
        </div>
        <div className="profile-card__identity">
          <p className="profile-card__kicker">{typeLabel}</p>
          <h3 className="profile-card__name">{name}</h3>
          {status !== undefined && status !== "" && (
            <p className="profile-card__status">{status}</p>
          )}
        </div>
      </div>

      {words.length > 0 && (
        <fieldset className="profile-card__words" aria-label="Любимые слова">
          {words.slice(0, 5).map((word) => (
            <span key={word} className="profile-card__word">
              {word}
            </span>
          ))}
        </fieldset>
      )}

      {stats.length > 0 && (
        <dl className="profile-card__stats">
          {stats.slice(0, 4).map((stat) => (
            <div key={stat.label} className="profile-card__stat">
              <dt>{stat.label}</dt>
              <dd>{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {axes.length > 0 && (
        <div className="profile-card__axes">
          {axes.slice(0, 7).map((axis) => {
            const percent = Math.round(
              Math.min(1, Math.max(0, axis.value)) * 100,
            );
            return (
              <div key={axis.code} className="profile-card__axis">
                <span className="profile-card__axis-label">{axis.label}</span>
                <span className="profile-card__axis-track">
                  <i style={{ width: `${percent}%` }} />
                </span>
                <span className="profile-card__axis-value">{percent}</span>
              </div>
            );
          })}
        </div>
      )}
      {children}
    </article>
  );
}
