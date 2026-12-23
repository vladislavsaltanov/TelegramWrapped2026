import type { LinkPayload } from "@tgwrapped/contracts";
import type { ComponentChildren, VNode } from "preact";
import { describe, expect, it } from "vitest";
import {
  LinkViewerScreen,
  linkChatTitle,
  linkViewerErrorKind,
  parseLinkLocation,
  stepLinkSlide,
} from "../src/link/index.ts";
import { linkTexts } from "../src/link/linkTexts.ts";
import { LinkClientError } from "../src/share/linkClient.ts";
import { encodeBase64Url } from "../src/share/linkCrypto.ts";

const ID = "0123456789abcdef0123456789abcdef";

function sampleKey(): string {
  return encodeBase64Url(new Uint8Array(32).fill(7));
}

function samplePayload(): LinkPayload {
  return {
    version: 1,
    year: 2026,
    chatKind: "group",
    chatTitle: "Синтетический чат",
    period: { from: "2026-01-01", to: "2026-12-31" },
    privacy: { hideNames: false, hideQuotes: true, hideDates: false },
    participants: [{ id: "p1", name: "Аня", msgCount: 10 }],
    slides: [
      {
        id: "s01",
        kind: "prologue",
        title: "Пролог",
        data: {
          msgCount: 10,
          activeDays: 5,
          participantCount: 1,
          firstMessage: null,
          balance: null,
        },
      },
    ],
    tracks: [],
  };
}

function textOf(node: ComponentChildren): string {
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }
  if (
    typeof node === "string" ||
    typeof node === "number" ||
    typeof node === "bigint"
  ) {
    return String(node);
  }
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object" && "props" in node) {
    const props = (node as VNode).props as { children?: ComponentChildren };
    return textOf(props.children);
  }
  return "";
}

function collect(tree: ComponentChildren, type: string): VNode[] {
  const found: VNode[] = [];
  const visit = (node: ComponentChildren) => {
    if (node === null || node === undefined || typeof node === "boolean")
      return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (typeof node !== "object") return;
    const vnode = node as VNode;
    if (vnode.type === type) found.push(vnode);
    const props = vnode.props as { children?: ComponentChildren };
    visit(props.children);
  };
  visit(tree);
  return found;
}

describe("parseLinkLocation", () => {
  it("extracts id and key from /w/<id>#<key>", () => {
    const key = sampleKey();
    expect(parseLinkLocation(`/w/${ID}`, `#${key}`)).toEqual({ id: ID, key });
  });

  it("rejects malformed paths and fragments", () => {
    const key = sampleKey();
    expect(parseLinkLocation(`/w/${ID}`, key)).toBeNull();
    expect(parseLinkLocation(`/w/${ID}`, "#")).toBeNull();
    expect(parseLinkLocation(`/w/${ID}`, "#short")).toBeNull();
    expect(parseLinkLocation(`/w/${ID}`, `#${key}=`)).toBeNull();
    expect(parseLinkLocation(`/w/${ID}`, `#${key}+`)).toBeNull();
    expect(parseLinkLocation(`/w/${ID}/`, `#${key}`)).toBeNull();
    expect(parseLinkLocation(`/w/${ID.toUpperCase()}`, `#${key}`)).toBeNull();
    expect(parseLinkLocation(`/w/${ID.slice(1)}`, `#${key}`)).toBeNull();
    expect(parseLinkLocation(`/other/${ID}`, `#${key}`)).toBeNull();
    expect(parseLinkLocation(`/w/${ID}/extra`, `#${key}`)).toBeNull();
  });
});

describe("link viewer helpers", () => {
  it("maps errors to invalid or network without leaking details", () => {
    for (const code of [
      "not_found",
      "invalid_payload",
      "decrypt_failed",
      "too_large",
      "invalid_response",
      "invalid_id",
      "forbidden",
    ] as const) {
      expect(linkViewerErrorKind(new LinkClientError(code))).toBe("invalid");
    }
    for (const code of [
      "network",
      "timeout",
      "aborted",
      "rate_limited",
      "unavailable",
      "server_error",
    ] as const) {
      expect(linkViewerErrorKind(new LinkClientError(code))).toBe("network");
    }
    expect(linkViewerErrorKind(new Error("boom"))).toBe("network");
    expect(linkViewerErrorKind(null)).toBe("network");
  });

  it("shows the same invalid/expired message for missing and broken links", () => {
    const notFound = LinkViewerScreen({
      state: {
        status: "error",
        kind: linkViewerErrorKind(new LinkClientError("not_found")),
      },
    });
    const broken = LinkViewerScreen({
      state: {
        status: "error",
        kind: linkViewerErrorKind(new LinkClientError("decrypt_failed")),
      },
    });
    expect(textOf(notFound)).toBe(linkTexts.invalid);
    expect(textOf(broken)).toBe(linkTexts.invalid);
    expect(textOf(notFound)).not.toContain("not_found");
    const alerts = collect(notFound, "p");
    expect(
      alerts.some((node) => (node.props as { role?: string }).role === "alert"),
    ).toBe(true);
  });

  it("renders loading, network error and ready states", () => {
    const loading = LinkViewerScreen({ state: { status: "loading" } });
    expect(textOf(loading)).toBe(linkTexts.loading);
    expect((loading as VNode).props as { "aria-busy"?: string }).toMatchObject({
      "aria-busy": "true",
    });

    const network = LinkViewerScreen({
      state: { status: "error", kind: "network" },
    });
    expect(textOf(network)).toBe(linkTexts.network);

    const payload = samplePayload();
    const ready = LinkViewerScreen({ state: { status: "ready", payload } });
    const vnode = ready as VNode;
    expect(typeof vnode.type).toBe("function");
    expect((vnode.props as unknown as { payload: LinkPayload }).payload).toBe(
      payload,
    );
  });

  it("shows a chat title only when it is non-null and non-empty", () => {
    const payload = samplePayload();
    expect(linkChatTitle(payload)).toBe("Синтетический чат");
    expect(linkChatTitle({ ...payload, chatTitle: null })).toBeNull();
    expect(linkChatTitle({ ...payload, chatTitle: "" })).toBeNull();
    expect(linkChatTitle({ ...payload, chatTitle: "   " })).toBeNull();
  });

  it("clamps slide navigation", () => {
    expect(stepLinkSlide(0, 1, 3)).toBe(1);
    expect(stepLinkSlide(2, 1, 3)).toBe(2);
    expect(stepLinkSlide(0, -1, 3)).toBe(0);
    expect(stepLinkSlide(1, -1, 3)).toBe(0);
    expect(stepLinkSlide(1, 0, 3)).toBe(1);
    expect(stepLinkSlide(0, 1, 0)).toBe(0);
  });
});
