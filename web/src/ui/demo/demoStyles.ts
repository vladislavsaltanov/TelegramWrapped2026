import type { CSSProperties } from "preact";

// Inline styles for auxiliary screens.
export const demoStyles: Record<string, CSSProperties> = {
  section: {
    display: "grid",
    gap: "0.6rem",
    padding: "0.75rem 0",
    borderTop: "1px solid #cccccc",
  },
  kicker: { margin: 0, color: "#444444", fontSize: "0.92rem" },
  title: { margin: 0, fontSize: "1.4rem", fontWeight: 600 },
  lead: { margin: 0, color: "#333333" },
  steps: { display: "grid", gap: "0.5rem", margin: 0, paddingLeft: "1.2rem" },
  stepTitle: { fontWeight: 600 },
  buttonRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.5rem",
    marginTop: "0.5rem",
  },
  primaryButton: { fontWeight: 600 },
  secondaryButton: {},
  input: { width: "100%", maxWidth: "480px" },
  urlBox: {
    fontFamily: "monospace",
    wordBreak: "break-all",
    margin: "0.3rem 0",
  },
  status: { margin: 0, color: "#333333" },
  error: { margin: 0, color: "#a31313" },
  list: { margin: 0, paddingLeft: "1.2rem" },
  text: { margin: 0 },
};
