import { announcerProps } from "./a11y.ts";

export interface DeckNavigationAnnouncerProps {
  text: string;
  class?: string;
}

export function DeckNavigationAnnouncer({
  text,
  class: className = "sr-only",
}: DeckNavigationAnnouncerProps) {
  return (
    <div {...announcerProps()} class={className}>
      {text}
    </div>
  );
}
