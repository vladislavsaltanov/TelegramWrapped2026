import type { CSSProperties, ReactNode } from "react";

export interface GradientTextProps {
  children?: ReactNode;
  colors?: readonly string[];
  animationSpeed?: number;
  className?: string;
  style?: CSSProperties;
}

export function GradientText({
  children,
  colors = ["#FFC7A0", "#F7A6C1", "#B9B4FF", "#FFC7A0"],
  animationSpeed = 6,
  className,
  style,
}: GradientTextProps) {
  const palette = colors.length > 0 ? colors : ["#FFC7A0", "#F7A6C1"];
  const gradient = `linear-gradient(100deg, ${palette.join(", ")}, ${palette[0]})`;
  return (
    <span
      className={`gradient-text ${className ?? ""}`.trim()}
      style={{
        backgroundImage: gradient,
        backgroundSize: "300% 100%",
        animationDuration: `${Math.max(1, animationSpeed)}s`,
        ...(style ?? {}),
      }}
    >
      {children}
    </span>
  );
}
