import type { ReactNode } from "react";

export interface ShinyTextProps {
  text?: string;
  children?: ReactNode;
  color?: string;
  shineColor?: string;
  speed?: number;
  angle?: number;
  className?: string;
}

export function ShinyText({
  text,
  children,
  color = "#FFF4E2",
  shineColor = "#A9E4F0",
  speed = 3.2,
  angle = 115,
  className,
}: ShinyTextProps) {
  const content = children ?? text ?? "";
  return (
    <span
      className={`shiny-text ${className ?? ""}`.trim()}
      style={{
        color,
        backgroundImage: `linear-gradient(${angle}deg, ${color} 0%, ${color} 34%, ${shineColor} 48%, #FFD48A 52%, ${color} 66%, ${color} 100%)`,
        animationDuration: `${Math.max(0.8, speed)}s`,
      }}
    >
      {content}
    </span>
  );
}
