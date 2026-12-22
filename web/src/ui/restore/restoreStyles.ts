import type { CSSProperties } from "preact";

export const restoreStyles = {
  section: {
    display: "grid",
    gap: "0.85rem",
    padding: "1.25rem",
    borderRadius: "20px",
    border: "1px solid rgba(255, 255, 255, 0.12)",
    background: "rgba(255, 255, 255, 0.04)",
  },
  title: {
    margin: 0,
    fontSize: "clamp(1.3rem, 5vw, 1.9rem)",
    lineHeight: 1.15,
  },
  list: {
    margin: 0,
    padding: 0,
    listStyle: "none",
    display: "grid",
    gap: "0.75rem",
  },
  item: {
    display: "grid",
    gap: "0.75rem",
    padding: "0.85rem",
    borderRadius: "14px",
    background: "rgba(255, 255, 255, 0.05)",
  },
  meta: {
    display: "grid",
    gap: "0.2rem",
  },
  stage: {
    margin: 0,
    fontSize: "1rem",
    fontWeight: 700,
  },
  date: {
    margin: 0,
    color: "#d4d4d8",
    fontSize: "0.875rem",
  },
  hint: {
    margin: 0,
    color: "#a1a1aa",
    fontSize: "0.85rem",
    lineHeight: 1.4,
  },
  actions: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "0.6rem",
  },
  primary: {
    padding: "0.8rem 1rem",
    border: 0,
    borderRadius: "14px",
    background: "#3b82f6",
    color: "#ffffff",
    fontSize: "0.95rem",
    fontWeight: 700,
    cursor: "pointer",
  },
  ghost: {
    padding: "0.8rem 1rem",
    border: "1px solid rgba(255, 255, 255, 0.2)",
    borderRadius: "14px",
    background: "transparent",
    color: "#f5f5f7",
    fontSize: "0.95rem",
    fontWeight: 600,
    cursor: "pointer",
  },
  note: {
    margin: 0,
    color: "#a1a1aa",
    fontSize: "0.85rem",
    lineHeight: 1.4,
  },
} satisfies Record<string, CSSProperties>;
