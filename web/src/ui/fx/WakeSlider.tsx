import OfficialWakeSlider from "../reactbits/WakeSlider/WakeSlider.tsx";

export interface WakeSliderProps {
  value: number;
  min?: number;
  max?: number;
  label: string;
  onChange: (next: number) => void;
  class?: string;
}

/** Official React Bits WakeSlider tuned for the Wrapped 2026 volume bar. */
export function WakeSlider({
  value,
  min = 0,
  max = 100,
  label,
  onChange,
  class: cls,
}: WakeSliderProps) {
  return (
    <OfficialWakeSlider
      value={value}
      min={min}
      max={max}
      step={1}
      bars={24}
      height={34}
      restHeight={9}
      gap={3}
      fillColor="var(--scene-accent)"
      trackColor="rgba(244, 241, 234, 0.22)"
      crestColor="#f4f1ea"
      sensitivity={1.15}
      reach={6}
      skew={0.62}
      ariaLabel={label}
      onChange={onChange}
      className={cls ? `wrapped-wake-slider ${cls}` : "wrapped-wake-slider"}
    />
  );
}
