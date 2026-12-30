import type { ComponentChildren, ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";

/**
 * Pure-Node-safe dynamic lazy wrapper for heavy official React Bits & Knowns UI
 * WebGL2 components. Keeps Vite initial JS well under the 150 KB gzip limit and
 * renders fallback cleanly without hooks in Node VNode unit tests.
 */
export function LazyBit<P extends object>({
  loader,
  props,
  fallback = null,
}: {
  loader: () => Promise<{ default: ComponentType<P> }>;
  props: P;
  fallback?: ComponentChildren;
}) {
  if (typeof window === "undefined") {
    return <>{fallback}</>;
  }
  const [Comp, setComp] = useState<ComponentType<P> | null>(null);

  useEffect(() => {
    let alive = true;
    void loader()
      .then((mod) => {
        if (alive) setComp(() => mod.default);
      })
      .catch(() => {
        // Fallback remains visible if WebGL chunk fails to load.
      });
    return () => {
      alive = false;
    };
  }, [loader]);

  if (!Comp) return <>{fallback}</>;
  return <Comp {...props} />;
}
