/**
 * Process-wide budget for live WebGL contexts used by decorative effects.
 * Mobile browsers (especially iOS Safari) aggressively evict contexts beyond
 * ~8–16. We keep at most MAX_LIVE_GL_CONTEXTS decorative contexts alive and
 * let extra surfaces stay on their CSS/Canvas2D fallback frame.
 */
export const MAX_LIVE_GL_CONTEXTS = 2;

const active = new Set<symbol>();

export function tryAcquireGlSlot(token: symbol): boolean {
  if (active.has(token)) return true;
  if (active.size >= MAX_LIVE_GL_CONTEXTS) return false;
  active.add(token);
  return true;
}

export function releaseGlSlot(token: symbol): void {
  active.delete(token);
}

/** Test-only introspection helper (kept tiny and pure). */
export function activeGlSlotCount(): number {
  return active.size;
}
