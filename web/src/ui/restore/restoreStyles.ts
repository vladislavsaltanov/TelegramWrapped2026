import type { CSSProperties } from "preact";

// Restore prompt styles aligned with the warm dark thermal editorial system.
export const restoreStyles: Record<string, CSSProperties> = {
  wrap: {
    margin: "0 0 8px",
    padding: "16px 18px",
    borderRadius: "16px",
    background: "var(--bg-surface)",
    border: "1px solid var(--hairline)",
  },
  box: { margin: "8px 0" },
  list: {
    display: "grid",
    gap: "10px",
    margin: "10px 0",
    paddingLeft: 0,
    listStyle: "none",
  },
  item: {
    display: "grid",
    gap: "6px",
    padding: "10px 0",
    borderTop: "1px solid var(--hairline)",
  },
  meta: { color: "var(--ink-secondary)", fontSize: "0.9rem" },
  buttonRow: { display: "flex", flexWrap: "wrap", gap: "8px" },
  button: {},
  primaryButton: {
    fontWeight: 700,
    background: "var(--accent-lime)",
    color: "#141318",
    borderColor: "transparent",
  },
  secondaryButton: {},
};
