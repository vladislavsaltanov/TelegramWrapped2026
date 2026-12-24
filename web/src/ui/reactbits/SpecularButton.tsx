import type {
  ButtonHTMLAttributes,
  CSSProperties,
  PointerEvent,
  ReactNode,
} from "react";

export interface SpecularButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  children?: ReactNode;
  size?: "sm" | "md" | "lg";
  radius?: number;
  tint?: string;
  tintOpacity?: number;
  textColor?: string;
  lineColor?: string;
  baseColor?: string;
  intensity?: number;
  idleIntensity?: number;
  shineSize?: number;
  autoAnimate?: boolean;
  type?: "button" | "submit" | "reset";
}

export function SpecularButton({
  children,
  size = "lg",
  radius = 18,
  tint = "#B9B4FF",
  tintOpacity = 0.12,
  textColor = "#FFF4E2",
  lineColor = "#A9E4F0",
  baseColor = "rgba(242,240,255,0.22)",
  intensity = 1,
  idleIntensity = 0.45,
  shineSize = 12,
  autoAnimate = false,
  className,
  disabled,
  onClick,
  onPointerMove,
  onPointerLeave,
  style,
  type = "button",
  ...rest
}: SpecularButtonProps) {
  const handlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    target.style.setProperty("--sb-x", `${x}px`);
    target.style.setProperty("--sb-y", `${y}px`);
    const angle = Math.atan2(y - rect.height / 2, x - rect.width / 2);
    target.style.setProperty(
      "--sb-angle",
      `${((angle * 180) / Math.PI + 90).toFixed(1)}deg`,
    );
    onPointerMove?.(event);
  };
  const handlePointerLeave = (event: PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.style.removeProperty("--sb-x");
    event.currentTarget.style.removeProperty("--sb-y");
    event.currentTarget.style.removeProperty("--sb-angle");
    onPointerLeave?.(event);
  };
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={[
        "specular-button",
        `specular-button--${size}`,
        autoAnimate ? "specular-button--auto" : "",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={
        {
          "--sb-radius": `${radius}px`,
          "--sb-tint": tint,
          "--sb-tint-opacity": String(tintOpacity),
          "--sb-text-color": textColor,
          "--sb-line-color": lineColor,
          "--sb-base-color": baseColor,
          "--sb-intensity": String(intensity),
          "--sb-idle": String(idleIntensity),
          "--sb-shine-size": `${shineSize}deg`,
          ...((style as CSSProperties | undefined) ?? {}),
        } as CSSProperties
      }
      {...rest}
    >
      <span className="specular-button__label">{children}</span>
    </button>
  );
}
