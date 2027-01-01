// Model menu ordering study (2026-11-28): a 79-model relay catalogue opened on antigravity / deep-research rows
// because the menu took the first four rows of an A–Z list. lib/modelMenu: pins → else default + account usage +
// the newest versions; snapshots fold under their line; specialised / hidden rows go down / away.
import type { SessionResource } from "@cutex-desktop/protocol";
import type { ProfileModelsView } from "../src/shared/ipc";
import { catalogOrder, orderedModels } from "../src/renderer/src/lib/modelOrder";
import { describe, expect, it } from "vitest";
import { GEMINI_PLAYGROUND_MODELS } from "../src/renderer/src/dev/mockGeminiModels";
import { isSpecialised, lineOf, modelMenu, stemOf } from "../src/renderer/src/lib/modelMenu";
import { PIN_MAX, pinDropped, pinMoved, pinToggled } from "../src/renderer/src/lib/models";
import { isStaleRevision, rowHidden, setModelVisibility, viewCanHide, visibilityPatch } from "../src/renderer/src/lib/modelVisibility";
import { vi } from "vitest";

const ids = (xs: readonly { model: string }[]) => xs.map((m) => m.model);

describe("modelMenu", () => {
  it("a big catalogue: without account data use current, then the newest versions — never the first rows A–Z", () => {
    const menu = modelMenu(GEMINI_PLAYGROUND_MODELS, { current: "gemini-4-argon" });
    expect(ids(menu.top)).toEqual(["gemini-4-argon", "gemini-4-flash", "gemini-4-flash-lite", "gemini-4-pro"]);
    expect(menu.topSource).toBe("auto");
    expect(menu.groups[0]!.stem).toBe("gemini");
    expect(menu.specialised.map((m) => m.model)).toContain("deep-research-max-preview-04-2026");
    // Hidden rows (non-chat models) are not offered.
    expect([...ids(menu.specialised), ...menu.groups.flatMap((g) => g.lines.flatMap((l) => ids([l.main, ...l.older])))]).not.toContain("text-embedding-004");
  });

  it("account and composer agree on default, usage in this account, then raw version even for custom names", () => {
    const models = ["gpt-6-astra", "gpt-6.3-astra", "gpt-5.4", "gpt-5.5", "gpt-5", "gpt-6.10-astra", "my-99"].map(id => ({
      id, model: id, entryDisplayName: id === "gpt-6-astra" ? "Newest 99" : null, requestModel: id === "my-99" ? "gpt-5.9" : null,
    }));
    const view = { profile: { id: "p", name: "P" }, models, selectedModel: "gpt-5" } as unknown as ProfileModelsView;
    const agent = (effectiveModel: string, profileId = "p") => ({ runtime: { modelCatalog: { profileId }, effectiveModel } }) as SessionResource;
    const order = catalogOrder(view, [agent("gpt-5.4"), agent("gpt-5.4"), agent("gpt-5.5"), agent("my-99", "q")]);
    const expected = ["gpt-5", "gpt-5.4", "gpt-5.5", "gpt-6.10-astra", "gpt-6.3-astra", "gpt-6-astra", "my-99"];
    expect(ids(orderedModels(models, r => r, order))).toEqual(expected);
    expect(ids(modelMenu(models, { current: "gpt-5.5", order }).top)).toEqual(expected);
    expect(ids(modelMenu([...models, { model: "other" }, { model: "another" }], { current: "gpt-5.5", order }).top)).toEqual(expected.slice(0, 4));
  });

  it("orders Claude fixed versions numerically", () => {
    const models = ["claude-opus-4-5-20251101", "claude-opus-5-2", "claude-opus-5-5"].map(id => ({ id }));
    expect(orderedModels(models, r => r).map(m => m.id)).toEqual(["claude-opus-5-5", "claude-opus-5-2", "claude-opus-4-5-20251101"]);
  });

  it("pins win, in their order, at most five; a small list shows everything up front, pinned first", () => {
    expect(ids(modelMenu(GEMINI_PLAYGROUND_MODELS, { current: "gemini-4-argon", pins: ["gemini-2.5-pro"] }).top)).toEqual(["gemini-2.5-pro"]);
    const six = ["gemini-2.5-pro", "gemini-4-flash", "gemini-2.0-flash", "gemini-4-flash-lite", "gemini-3.5-pro", "gemini-2.5-flash"];
    const pinned = modelMenu(GEMINI_PLAYGROUND_MODELS, { current: "gemini-4-argon", pins: six });
    expect(ids(pinned.top)).toEqual(six.slice(0, PIN_MAX));
    expect(pinned.pinnedCount).toBe(PIN_MAX);
    const small = [{ model: "gpt-5.5" }, { model: "gpt-5.5-mini" }, { model: "gpt-6.1-sol" }];
    expect(modelMenu(small, { current: "gpt-5.5" })).toMatchObject({ topSource: "all", moreCount: 0, pinnedCount: 0 });
    const smallPinned = modelMenu(small, { current: "gpt-5.5", pins: ["gpt-6.1-sol"] });
    expect(ids(smallPinned.top)).toEqual(["gpt-6.1-sol", "gpt-5.5", "gpt-5.5-mini"]);
    expect(smallPinned).toMatchObject({ pinnedCount: 1, moreCount: 0 });
  });

  it("pin list edits: toggle with a cap, move, drop", () => {
    expect(pinToggled(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    expect(pinToggled(["a", "b"], "a")).toEqual(["b"]);
    expect(pinToggled(["a", "b", "c", "d", "e"], "f")).toBeNull();
    expect(pinMoved(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
    expect(pinMoved(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(pinMoved(["a", "b", "c"], "c", -2)).toEqual(["c", "a", "b"]);
    expect(pinDropped(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(pinDropped(["a", "b", "c"], "a", null)).toEqual(["b", "c", "a"]);
    expect(pinDropped(["a", "b", "c"], "x", "a")).toEqual(["a", "b", "c"]);
  });

  it("a hidden current model is still the current selection", () => {
    const menu = modelMenu([{ model: "a-1" }, { model: "b-2", hidden: true }], { current: "b-2" });
    expect(ids(menu.top)).toContain("b-2");
  });

  it("id inference: stamps and previews fold into their line; stems; specialised tokens", () => {
    expect(lineOf("gemini-2.5-flash-preview-09-2025")).toBe("gemini-2.5-flash");
    expect(lineOf("gemini-2.0-flash-001")).toBe("gemini-2.0-flash");
    expect(lineOf("claude-haiku-4-5-20251001")).toBe("claude-haiku-4-5");
    expect(stemOf("gemma-3-27b-it")).toBe("gemma");
    expect(isSpecialised({ model: "gemini-4-pro-search" })).toBe(true);
    expect(isSpecialised({ model: "gemini-4-pro" })).toBe(false);
    expect(isSpecialised({ model: "anything", specialty: "image" })).toBe(true);
  });

  it("visibility: gate, patch with the revision, a stale revision re-reads and retries once", async () => {
    expect(viewCanHide(new Set(["profile-model-visibility"]), { modelVisibilitySupported: true })).toBe(true);
    expect(viewCanHide(new Set(["profile-model-visibility"]), {})).toBe(false);
    expect(viewCanHide(new Set(), { modelVisibilitySupported: true })).toBe(false);
    expect(rowHidden({ visibility: "hide" })).toBe(true);
    expect(rowHidden({ visibility: "list", hidden: true })).toBe(false);
    // Row revisions are opaque 64-character hex strings on the wire.
    const rev = (n: number) => n.toString(16).padStart(64, "0");
    expect(visibilityPatch(true, rev(4))).toEqual({ visibility: "hide", expectedRevision: rev(4) });
    expect(isStaleRevision(new Error(`revision_conflict: model row changed; current revision ${rev(9)}`))).toBe(true);
    expect(isStaleRevision(new Error("HTTP 409"))).toBe(true);
    expect(isStaleRevision(new Error("forbidden: owner only"))).toBe(false);
    const fresh = { models: [{ id: "m", visibility: "list", revision: rev(9) }] };
    const patchModel = vi.fn().mockRejectedValueOnce(new Error(`revision_conflict: model row changed; current revision ${rev(9)}`)).mockResolvedValue(fresh);
    const profileModels = vi.fn().mockResolvedValue(fresh);
    await setModelVisibility({ patchModel, profileModels } as never, "P", { id: "m", revision: rev(8) }, true);
    expect(patchModel.mock.calls.map((c) => c[2])).toEqual([{ visibility: "hide", expectedRevision: rev(8) }, { visibility: "hide", expectedRevision: rev(9) }]);
    // Already as asked after the re-read: no second write.
    const done = vi.fn().mockRejectedValueOnce(new Error("revision_conflict: stale"));
    await setModelVisibility({ patchModel: done, profileModels: vi.fn().mockResolvedValue({ models: [{ id: "m", visibility: "hide", revision: rev(2) }] }) } as never, "P", { id: "m", revision: rev(1) }, true);
    expect(done).toHaveBeenCalledTimes(1);
    await expect(setModelVisibility({ patchModel: vi.fn().mockRejectedValue(new Error("forbidden")), profileModels: vi.fn() } as never, "P", { id: "m" }, true)).rejects.toThrow("forbidden");
  });
});
