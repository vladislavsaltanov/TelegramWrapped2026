import type { CSSProperties } from "preact";

// Restore prompt styles aligned with the warm dark thermal editorial system.
// Keys match RestorePrompt.tsx (section/title/list/item/meta/stage/date/hint/
// actions/primary/ghost/note).
export const restoreStyles: Record<string, CSSProperties> = {
  section: {
    margin: "0 0 18px",
    padding: "18px 20px",
    borderRadius: "18px",
    background: "var(--bg-surface)",
    border: "1px solid var(--hairline)",
    display: "grid",
    gap: "10px",
  },
  title: {
    margin: "0",
    fontFamily: "var(--font-display)",
    fontSize: "clamp(1.05rem, 2.2vw, 1.3rem)",
    fontWeight: 700,
    lineHeight: 1.2,
    color: "var(--ink-primary)",
  },
  list: {
    display: "grid",
    gap: "10px",
    margin: "0",
    paddingLeft: 0,
    listStyle: "none",
  },
  item: {
    display: "grid",
    gap: "8px",
    padding: "12px 0 0",
    borderTop: "1px solid var(--hairline)",
  },
  meta: {
    display: "grid",
    gap: "2px",
    color: "var(--ink-secondary)",
    fontSize: "0.9rem",
  },
  stage: {
    margin: "0",
    fontWeight: 600,
    color: "var(--ink-primary)",
  },
  date: { margin: "0" },
  hint: { margin: "0" },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "10px",
    marginTop: "4px",
  },
  primary: {
    fontWeight: 700,
    padding: "10px 22px",
    background: "var(--accent-lime)",
    color: "#141318",
    borderColor: "transparent",
  },
  ghost: {
    fontWeight: 600,
    padding: "10px 22px",
  },
  note: {
    margin: "2px 0 0",
    fontSize: "0.86rem",
    color: "var(--ink-secondary)",
  },
};
