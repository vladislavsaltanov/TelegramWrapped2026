import type { ComponentChildren } from "preact";

export interface IconProps {
  size?: number | undefined;
  class?: string | undefined;
}

function IconSvg({
  size = 18,
  class: cls,
  stroke = "currentColor",
  fill = "none",
  children,
}: IconProps & {
  stroke?: string;
  fill?: string;
  children: ComponentChildren;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={stroke}
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      class={cls ? `ui-icon ${cls}` : "ui-icon"}
    >
      {children}
    </svg>
  );
}

export function IconArrowLeft(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </IconSvg>
  );
}

export function IconArrowRight(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </IconSvg>
  );
}

export function IconArrowUp(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M12 19V5" />
      <path d="m6 11 6-6 6 6" />
    </IconSvg>
  );
}

export function IconArrowDown(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M12 5v14" />
      <path d="m6 13 6 6 6-6" />
    </IconSvg>
  );
}

export function IconPlay(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M7 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none" />
    </IconSvg>
  );
}

export function IconPause(props: IconProps) {
  return (
    <IconSvg {...props}>
      <rect
        x="6"
        y="5"
        width="4"
        height="14"
        rx="1"
        fill="currentColor"
        stroke="none"
      />
      <rect
        x="14"
        y="5"
        width="4"
        height="14"
        rx="1"
        fill="currentColor"
        stroke="none"
      />
    </IconSvg>
  );
}

export function IconVolume(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 5.5a9 9 0 0 1 0 13" />
    </IconSvg>
  );
}

export function IconVolumeMute(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 1.1 5.4" opacity="0.45" />
      <path d="M3 3 21 21" />
    </IconSvg>
  );
}

export function IconShare(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M12 3v12" />
      <path d="m7 8 5-5 5 5" />
      <path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
    </IconSvg>
  );
}

export function IconDownload(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 19h14" />
    </IconSvg>
  );
}

export function IconUpload(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </IconSvg>
  );
}

export function IconClose(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="m6 6 12 12" />
      <path d="m18 6-12 12" />
    </IconSvg>
  );
}

export function IconMusic(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M9 18V6l11-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </IconSvg>
  );
}

export function IconTrophy(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
      <path d="M7 6H4v2a3 3 0 0 0 3 3" />
      <path d="M17 6h3v2a3 3 0 0 1-3 3" />
      <path d="M12 14v5" />
      <path d="M8 19h8" />
    </IconSvg>
  );
}

export function IconGrid(props: IconProps) {
  return (
    <IconSvg {...props}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.2" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" />
    </IconSvg>
  );
}

export function IconLock(props: IconProps) {
  return (
    <IconSvg {...props}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </IconSvg>
  );
}

export function IconSparkle(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M12 2.5 14.3 9.7 21.5 12l-7.2 2.3L12 21.5l-2.3-7.2L2.5 12l7.2-2.3L12 2.5Z" />
    </IconSvg>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </IconSvg>
  );
}

export function IconCamera(props: IconProps) {
  return (
    <IconSvg {...props}>
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.5-2h4l1.5 2h2A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-9Z" />
      <circle cx="12" cy="13" r="3.2" />
    </IconSvg>
  );
}

export function IconPhone(props: IconProps) {
  return (
    <IconSvg {...props}>
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      <path d="M10.5 18h3" />
    </IconSvg>
  );
}

export function IconBrandMark({ size = 20, class: cls }: IconProps) {
  return (
    <IconSvg size={size} class={cls} stroke="none" fill="currentColor">
      <circle cx="12" cy="12" r="10" fill="currentColor" opacity="0.16" />
      <path d="M6.4 11.7 17 7.4c.5-.2 1 .2.8.8l-1.9 8.7c-.1.5-.7.7-1.1.4l-2.9-2.2-1.5 1.4c-.3.3-.8.1-.8-.3v-2.8l5.2-4.6-6.3 3.9-2.1-.7c-.5-.2-.5-.8 0-1Z" />
    </IconSvg>
  );
}
