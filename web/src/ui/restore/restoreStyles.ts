import type { CSSProperties } from "preact";

// Inline styles for the restore block.
export const restoreStyles: Record<string, CSSProperties> = {
  wrap: {
    margin: "0.75rem 0",
    padding: "0.5rem 0",
    borderTop: "1px solid #cccccc",
    borderBottom: "1px solid #cccccc",
  },
  box: { margin: "0.5rem 0" },
  list: {
    display: "grid",
    gap: "0.5rem",
    margin: "0.5rem 0",
    paddingLeft: 0,
    listStyle: "none",
  },
  item: { display: "grid", gap: "0.25rem", padding: "0.35rem 0" },
  meta: { color: "#444444", fontSize: "0.92rem" },
  buttonRow: { display: "flex", flexWrap: "wrap", gap: "0.4rem" },
  button: {},
  primaryButton: { fontWeight: 600 },
  secondaryButton: {},
};
