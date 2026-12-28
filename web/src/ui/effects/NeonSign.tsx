import "./NeonSign.css";

/**
 * NeonSign — lightweight SVG glass-tube neon sign inspired by React Bits NeonText.
 * Original concept: https://reactbits.dev — Copyright (c) 2026 David Haz (MIT + Commons Clause).
 *
 * Why not the full React Bits NeonText canvas tracer: the upstream 2508-line vector tracer
 * assumes external font loading and produces hundreds of strict-index errors; this component
 * renders real multi-stroke neon glass tubes in SVG (outer colored tube, hot inner filament)
 * with a crisp glow filter, self-hosted Onest font, zero network requests and zero hooks.
 * Hook-free: safe to render directly inside SlideDom.
 */
export interface NeonSignProps {
  id: string;
  text: string;
  label?: string;
  color?: string;
  glowColor?: string;
  coreColor?: string;
  fontSize?: number;
  fontWeight?: number;
  paused?: boolean;
  className?: string;
}

export function NeonSign({
  id,
  text,
  label,
  color = "#D5FA69",
  glowColor = "#B5A7FF",
  coreColor = "#F8FFF0",
  fontSize = 64,
  fontWeight = 650,
  paused = false,
  className,
}: NeonSignProps) {
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "-");
  const glowId = `neon-glow-${safeId}`;
  const chars = Array.from(text).length;
  const padX = fontSize * 0.55;
  const width = Math.ceil(chars * fontSize * 0.66 + padX * 2);
  const height = Math.ceil(fontSize * 1.7);
  const cx = width / 2;
  const cy = height / 2 + fontSize * 0.04;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`neon-sign${paused ? " neon-sign--paused" : ""}${className ? ` ${className}` : ""}`}
      role="img"
      aria-label={label ?? text}
      data-paused={paused ? "true" : "false"}
    >
      <defs>
        <filter
          id={glowId}
          x="-30%"
          y="-40%"
          width="160%"
          height="180%"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation={fontSize * 0.07}
            result="blur"
          />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="blur" />
          </feMerge>
        </filter>
      </defs>
      <g
        fontFamily="Onest, sans-serif"
        fontSize={fontSize}
        fontWeight={fontWeight}
        textAnchor="middle"
        dominantBaseline="central"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <text
          x={cx}
          y={cy}
          fill="none"
          stroke={glowColor}
          strokeWidth={fontSize * 0.13}
          opacity={0.38}
          filter={`url(#${glowId})`}
          className="neon-sign__halo"
        >
          {text}
        </text>
        <text
          x={cx}
          y={cy}
          fill="none"
          stroke={color}
          strokeWidth={fontSize * 0.075}
        >
          {text}
        </text>
        <text
          x={cx}
          y={cy}
          fill="none"
          stroke={coreColor}
          strokeWidth={fontSize * 0.028}
        >
          {text}
        </text>
      </g>
    </svg>
  );
}

export default NeonSign;
