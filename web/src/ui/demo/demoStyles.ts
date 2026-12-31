import type { CSSProperties } from "preact";

// Auxiliary screen styles aligned with the warm dark thermal editorial system.
export const demoStyles: Record<string, CSSProperties> = {
  section: {
    display: "grid",
    gap: "12px",
    padding: "20px 22px",
    borderRadius: "20px",
    background: "var(--bg-surface)",
    border: "1px solid var(--hairline)",
  },
  kicker: {
    margin: 0,
    fontFamily: "var(--font-condensed)",
    fontWeight: 700,
    letterSpacing: "0.1em",
    textTransform: "uppercase",
    color: "var(--accent-lime)",
    fontSize: "0.95rem",
  },
  title: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "1.45rem",
    fontWeight: 700,
    color: "var(--ink-primary)",
  },
  lead: { margin: 0, color: "var(--ink-secondary)" },
  steps: {
    display: "grid",
    gap: "12px",
    margin: 0,
    paddingLeft: 0,
    listStyle: "none",
    color: "var(--ink-secondary)",
  },
  stepTitle: { fontWeight: 600, color: "var(--ink-primary)" },
  buttonRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "10px",
    marginTop: "8px",
  },
  primaryButton: {
    fontWeight: 700,
    background: "var(--accent-lime)",
    color: "#141318",
    borderColor: "transparent",
  },
  secondaryButton: {},
  input: { width: "100%", maxWidth: "480px" },
  urlBox: {
    fontFamily: "var(--font-mono)",
    wordBreak: "break-all",
    margin: "4px 0",
    color: "var(--accent-frost)",
  },
  status: { margin: 0, color: "var(--ink-secondary)" },
  error: { margin: 0, color: "var(--accent-danger)" },
  list: {
    margin: 0,
    paddingLeft: "1.2rem",
    color: "var(--ink-secondary)",
  },
  text: { margin: 0, color: "var(--ink-secondary)" },
};
