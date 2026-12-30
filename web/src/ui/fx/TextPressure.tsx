import { LazyBit } from "./LazyBit.tsx";

const loadTextPressure = () =>
  import("../reactbits/TextPressure/TextPressure.tsx");

export interface TextPressureProps {
  text: string;
  as?: "h1" | "h2" | "p" | "span";
  minWeight?: number;
  maxWeight?: number;
  radius?: number;
  class?: string;
}

/**
 * Official React Bits TextPressure wrapped inside an accessible heading tag
 * using self-hosted Cyrillic variable Unbounded font. Splits multi-word titles
 * into stacked lines so each line fits both desktop columns and 360-390px mobile.
 */
export function TextPressure({
  text,
  as: Tag = "h1",
  radius = 220,
  class: cls,
}: TextPressureProps) {
  const words = text.split(" ").filter(Boolean);
  const className = cls
    ? `rb-text-pressure-wrap ${cls}`
    : "rb-text-pressure-wrap";

  return (
    <Tag class={className} aria-label={text}>
      {words.map((word, index) => (
        <span
          key={`${word}-${index}`}
          class="rb-text-pressure-line"
          aria-hidden="true"
        >
          <LazyBit
            loader={loadTextPressure}
            fallback={<span class="rb-text-pressure-fallback">{word}</span>}
            props={{
              text: word,
              fontFamily: "Unbounded",
              fontUrl: "",
              width: false,
              weight: true,
              italic: false,
              alpha: false,
              flex: false,
              stroke: false,
              scale: false,
              radius,
              clickRipple: true,
              textColor: index === words.length - 1 ? "#f3a664" : "#f6f2eb",
              pressureColor: "#79c98f",
              minFontSize: 28,
            }}
          />
        </span>
      ))}
    </Tag>
  );
}
