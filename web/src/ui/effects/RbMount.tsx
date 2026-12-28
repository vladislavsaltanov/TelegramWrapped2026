import type { ComponentChildren, ComponentType } from "preact";
import { h, render } from "preact";
import { releaseGlSlot, tryAcquireGlSlot } from "./glBudget.ts";
import { RB_EFFECT_LOADERS, type RbEffectKey } from "./loaders.ts";

/**
 * Hook-free bridge for mounting stateful Preact effect components inside SlideDom.
 *
 * Why: SlideDom (and its child helpers) are called synchronously as plain functions
 * in unit tests that walk VNodes without running a Preact commit. Hooks therefore
 * cannot run in SlideDom's component tree. RbMount itself calls NO hooks and renders
 * a plain <div>. The unit-test walker never invokes `ref`, so nothing mounts in tests.
 *
 * Browser lifecycle:
 * - ONE module-level ref callback: Preact never re-invokes it on parent re-renders.
 * - Props updates arrive via `data-rb-config` + MutationObserver and reconcile the
 *   same inner component type in place (keeps WebGL context and animation clock alive).
 * - Unmount cleanup runs in queueMicrotask after Preact's DOM commit so DOM reorders
 *   (`isConnected` still true) never cause false unmounts.
 */
export interface RbMountProps {
  effect: RbEffectKey;
  /** JSON-serializable props forwarded to the lazy-loaded component. */
  props: Record<string, unknown>;
  className?: string;
  decorative?: boolean;
  /** Reserve a WebGL slot from glBudget before mounting. Default true for shader effects. */
  needsGlSlot?: boolean;
  children?: ComponentChildren;
  keepFallback?: boolean;
}

type LoadedComponent = ComponentType<Record<string, unknown>>;

type HostRecord = {
  host: HTMLDivElement;
  stage: HTMLDivElement;
  effect: RbEffectKey;
  load: () => Promise<{ default: LoadedComponent }>;
  keepFallback: boolean;
  token: symbol;
  acquiredSlot: boolean;
  cancelled: boolean;
  component: LoadedComponent | null;
  observer: MutationObserver | null;
  pendingProps: Record<string, unknown>;
};

const RECORDS = new Set<HostRecord>();
const CONFIG_ATTR = "data-rb-config";
const EFFECT_ATTR = "data-rb-effect";

type SerializedConfig = {
  props: Record<string, unknown>;
  needsGlSlot: boolean;
  keepFallback: boolean;
};

function serializeConfig(props: RbMountProps): string {
  const payload: SerializedConfig = {
    props: props.props,
    needsGlSlot: props.needsGlSlot !== false,
    keepFallback: Boolean(props.keepFallback),
  };
  return JSON.stringify(payload);
}

function parseConfig(raw: string | null): SerializedConfig | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Partial<SerializedConfig>;
    if (!obj.props || typeof obj.props !== "object" || Array.isArray(obj.props))
      return null;
    return {
      props: obj.props,
      needsGlSlot: Boolean(obj.needsGlSlot),
      keepFallback: Boolean(obj.keepFallback),
    };
  } catch {
    return null;
  }
}

function cleanupRecord(rec: HostRecord): void {
  if (rec.cancelled) return;
  rec.cancelled = true;
  RECORDS.delete(rec);
  if (rec.observer) {
    rec.observer.disconnect();
    rec.observer = null;
  }
  if (rec.acquiredSlot) {
    releaseGlSlot(rec.token);
    rec.acquiredSlot = false;
  }
  const stage = rec.stage;
  queueMicrotask(() => {
    render(null, stage);
    stage.remove();
  });
}

function sweepDetached(): void {
  for (const rec of Array.from(RECORDS)) {
    if (!rec.host.isConnected) cleanupRecord(rec);
  }
}

function attachToHost(host: HTMLDivElement): void {
  const key = host.getAttribute(EFFECT_ATTR) as RbEffectKey | null;
  const cfg = parseConfig(host.getAttribute(CONFIG_ATTR));
  if (!key || !cfg || !(key in RB_EFFECT_LOADERS)) return;
  const load = RB_EFFECT_LOADERS[key];

  const token = Symbol("rb-mount");
  const stage = document.createElement("div");
  stage.className = "rb-mount__stage";
  stage.style.width = "100%";
  stage.style.height = "100%";
  stage.style.position = "relative";

  let acquiredSlot = false;
  if (cfg.needsGlSlot) {
    if (!tryAcquireGlSlot(token)) {
      // Budget exhausted: keep the CSS/2D fallback already in the host.
      return;
    }
    acquiredSlot = true;
  }

  host.appendChild(stage);
  const rec: HostRecord = {
    host,
    stage,
    effect: key,
    load,
    keepFallback: cfg.keepFallback,
    token,
    acquiredSlot,
    cancelled: false,
    component: null,
    observer: null,
    pendingProps: cfg.props,
  };
  RECORDS.add(rec);

  rec.observer = new MutationObserver(() => {
    if (rec.cancelled) return;
    const next = parseConfig(host.getAttribute(CONFIG_ATTR));
    if (!next) return;
    rec.keepFallback = next.keepFallback;
    rec.pendingProps = next.props;
    if (rec.component) {
      render(h(rec.component, rec.pendingProps), rec.stage);
    }
  });
  rec.observer.observe(host, {
    attributes: true,
    attributeFilter: [CONFIG_ATTR],
  });

  load()
    .then((mod) => {
      if (rec.cancelled || !rec.host.isConnected) {
        cleanupRecord(rec);
        return;
      }
      rec.component = mod.default;
      render(h(rec.component, rec.pendingProps), rec.stage);
      if (!rec.keepFallback) {
        for (const child of Array.from(host.childNodes)) {
          if (child !== rec.stage) host.removeChild(child);
        }
      }
    })
    .catch(() => {
      cleanupRecord(rec);
    });
}

function handleHostRef(host: HTMLDivElement | null): void {
  if (host) attachToHost(host);
  queueMicrotask(sweepDetached);
}

export function RbMount(props: RbMountProps): preact.JSX.Element {
  return (
    <div
      key={props.effect}
      ref={handleHostRef}
      class={`rb-mount${props.className ? ` ${props.className}` : ""}`}
      data-rb-effect={props.effect}
      data-rb-config={serializeConfig(props)}
      {...(props.decorative
        ? { "aria-hidden": true, "data-nav-ignore": "true" }
        : {})}
    >
      {props.children}
    </div>
  );
}
