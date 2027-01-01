// @vitest-environment jsdom
// 这两台都是我的 on hosts without the restore (r337; no revert-own-host): once the preset ran
// or stopped half-way, one line says where both hosts' link settings are adjusted by hand, next to 重试 when there is
// one; no restore button anywhere. The hook is a stand-in (lib/ownerPair's own tests cover the calls).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnerPairState } from "../src/renderer/src/lib/useOwnerPair";
import { en, zhCN } from "../src/renderer/src/lib/ownerPairMessages";

const EPOCH = "5f0c2a7e-3b1d-4c8e-9a6f-2d4b7e1c0a93";
const fx = vi.hoisted(() => ({ state: null as unknown as OwnerPairState }));
vi.mock("../src/renderer/src/lib/useOwnerPair", () => ({ useOwnerPair: () => fx.state }));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${Object.values(v).join("|")}` : key), locale: "en" }),
}));

const { OwnerPairAction } = await import("../src/renderer/src/components/OwnerPairAction");

const end = (hostId: string) => ({ hostId, label: hostId.toUpperCase(), connected: true, instanceId: `ci-${hostId}`, features: new Set<string>(), owner: true, peers: [] });
const state = (result: OwnerPairState["result"]): OwnerPairState => ({
  view: { status: "paired", action: null, block: null, offline: false } as never,
  a: end("a"),
  b: end("b"),
  step: null,
  result,
  revertable: false,
  reverting: false,
  reverts: [],
  reverted: false,
  lastReverts: [],
  revertedRound: false,
  revertNotice: null,
  unsettled: false,
  unreadable: [],
  reread: vi.fn(),
  presetEnded: false,
  run: vi.fn(async () => {}),
  retryPreset: vi.fn(async () => {}),
  revert: vi.fn(async () => {}),
});

let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
});
const render = (s: OwnerPairState) => {
  fx.state = s;
  act(() => root.render(h(OwnerPairAction, { a: "a", b: "b" })));
};
const q = (sel: string) => el.querySelector<HTMLElement>(sel);

describe("OwnerPairAction: where to adjust the link settings", () => {
  it("after the preset: the hint, no restore button", () => {
    render(state({ ok: true, epoch: EPOCH, preset: "applied" }));
    expect(q('[data-owner-pair="done"] [data-owner-pair-adjust]')?.textContent).toBe("ownerPair.adjustHint");
    expect(q("[data-owner-pair-undo]")).toBeNull();
    expect(el.textContent).not.toContain("ownerPair.undo");
  });

  it("the preset refused on one host: 重试 and the hint", () => {
    render(state({ ok: false, epoch: EPOCH, failure: { step: "preset", call: "preset", hostId: "a", code: "owner_local_only", message: "x" } }));
    expect(q('[data-owner-pair="presetFailed"] [data-owner-pair-retry]')).not.toBeNull();
    expect(q('[data-owner-pair="presetFailed"] [data-owner-pair-adjust]')).not.toBeNull();
    expect(q("[data-owner-pair-undo]")).toBeNull();
  });

  it("no preset on these hosts (older cutex): nothing changed, so no hint", () => {
    render(state({ ok: true, epoch: EPOCH, preset: "unsupported" }));
    expect(q("[data-owner-pair-adjust]")).toBeNull();
  });

  it("the hint is in both languages and names the page as the app does", () => {
    expect(zhCN["ownerPair.adjustHint"]).toContain("设置 → 协作 → 跨主机设置");
    expect(en["ownerPair.adjustHint"]).toContain("Settings → Collaboration → Cross-host settings");
  });
});
