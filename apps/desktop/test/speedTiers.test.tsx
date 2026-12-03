// @vitest-environment jsdom
// Owner 2026-12-02: speed tiers (标准 / 快速 / 极速). The catalog decides what is offered (native r71 `serviceTiers`; a
// planned `availableServiceTiers` after policy); the composer's speed menu, and ⚡ / ⚡⚡ marks on rows and the header.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: object) => key + (vars ? JSON.stringify(vars) : ""), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/ownerContext", () => ({ useOwnerWindow: () => window }));

const { currentSpeedTier, fastTierOf, speedKindOf, speedPatch, speedTiersOf } = await import("../src/shared/fastMode");
const { agentSpeedOf } = await import("../src/renderer/src/lib/agentSpeed");
const { EffortPicker } = await import("../src/renderer/src/components/ConversationModelControls");
const { SpeedMark } = await import("../src/renderer/src/components/SpeedMark");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sol = { serviceTiers: [{ id: "priority", name: "Fast", description: "Priority" }, { id: "ultrafast", name: "Ultrafast", description: "Up to 4.5×", usageMultiplier: 6 }] };

describe("catalog tiers", () => {
  it("reads Fast and Ultrafast from serviceTiers, with the catalog's words and multiplier when sent", () => {
    expect(speedTiersOf(sol)).toEqual([
      { id: "priority", kind: "fast", name: "Fast", description: "Priority", usageMultiplier: null },
      { id: "ultrafast", kind: "ultrafast", name: "Ultrafast", description: "Up to 4.5×", usageMultiplier: 6 },
    ]);
    // Fast only (r71's built-in rows), the legacy field, flex / unknown tiers left out.
    expect(speedTiersOf({ serviceTiers: [{ id: "priority", name: "Fast", description: "" }, { id: "flex", name: "Flex", description: "" }] }).map((t) => t.kind)).toEqual(["fast"]);
    expect(speedTiersOf({ additionalSpeedTiers: ["fast"] })).toEqual([{ id: "priority", kind: "fast", name: "Fast", description: "", usageMultiplier: null }]);
    expect(speedTiersOf({})).toEqual([]);
    expect(fastTierOf(sol)).toBe("priority");
  });

  // cutex r311: the paid tiers this runtime and workspace allow; empty = Standard only; absent = serviceTiers as before.
  it("follows availableServiceTiers when the backend sends it (empty = Standard only)", () => {
    const allowedFast = { ...sol, availableServiceTiers: [{ id: "priority", name: "Fast", description: "Allowed here" }] };
    expect(speedTiersOf(allowedFast)).toEqual([{ id: "priority", kind: "fast", name: "Fast", description: "Allowed here", usageMultiplier: null }]);
    expect(speedTiersOf({ ...sol, availableServiceTiers: [] })).toEqual([]);
    expect(speedTiersOf({ additionalSpeedTiers: ["fast"], availableServiceTiers: [] })).toEqual([]);
    expect(speedTiersOf({ availableServiceTiers: [{ id: "ultrafast", name: "Ultrafast", description: "" }, "junk", null] }).map((x) => x.kind)).toEqual(["ultrafast"]);
  });

  it("names the thread's tier and builds the patch (standard is explicit `default`)", () => {
    const tiers = speedTiersOf(sol);
    expect(currentSpeedTier("ultrafast", tiers)?.kind).toBe("ultrafast");
    expect(currentSpeedTier("fast", tiers)?.id).toBe("priority");
    expect(currentSpeedTier("default", tiers)).toBeNull();
    expect(currentSpeedTier(null, tiers)).toBeNull();
    expect(speedPatch(tiers[1]!)).toEqual({ serviceTier: "ultrafast" });
    expect(speedPatch(null)).toEqual({ serviceTier: "default" });
    expect([speedKindOf("priority"), speedKindOf("fast"), speedKindOf("ultrafast"), speedKindOf("default"), speedKindOf("flex")]).toEqual(["fast", "fast", "ultrafast", null, null]);
  });

  it("an agent's speed: the kind from the tier id, the catalog entry once read", () => {
    expect(agentSpeedOf("ultrafast", null)).toEqual({ kind: "ultrafast", tier: null });
    expect(agentSpeedOf("ultrafast", speedTiersOf(sol))?.tier?.usageMultiplier).toBe(6);
    expect(agentSpeedOf("default", speedTiersOf(sol))).toBeNull();
    expect(agentSpeedOf(undefined, null)).toBeNull();
  });
});

const mount = async (node: ReturnType<typeof h>) => {
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(node));
  return { host, done: async () => { await act(async () => root.unmount()); host.remove(); } };
};

describe("marks and the speed menu", () => {
  it("⚡ for Fast, ⚡⚡ for Ultrafast, nothing at standard; the tip names the tier and the multiplier", async () => {
    const tiers = speedTiersOf(sol);
    const a = await mount(h("div", null, h(SpeedMark, { speed: { kind: "fast", tier: tiers[0]! } }), h(SpeedMark, { speed: { kind: "ultrafast", tier: tiers[1]! } }), h(SpeedMark, { speed: null })));
    const marks = [...a.host.querySelectorAll("[data-speed-mark]")];
    expect(marks.map((m) => [m.getAttribute("data-speed-mark"), m.querySelectorAll("svg").length])).toEqual([["fast", 1], ["ultrafast", 2]]);
    expect(marks[0]!.getAttribute("data-tip")).toBe('speed.markTip{"name":"speed.fast (Fast)"}\nspeed.multiplierUnknown\nPriority');
    expect(marks[1]!.getAttribute("data-tip")).toContain('speed.multiplier{"n":6}');
    await a.done();
  });

  it("lists 标准 and only the catalog's tiers; picking sends the tier, 标准 sends default", async () => {
    const tiers = speedTiersOf(sol);
    const onSelect = vi.fn();
    const { host, done } = await mount(h(EffortPicker, { effort: "high", efforts: ["low", "high"], onChange: () => {}, speed: { tiers, current: tiers[1]!, onSelect } }));
    expect(host.querySelectorAll("[data-speed-mark=ultrafast]")).toHaveLength(1); // the chip
    await act(async () => host.querySelector("button")!.click());
    const options = [...document.querySelectorAll("[data-speed-option]")];
    expect(options.map((o) => [o.getAttribute("data-speed-option"), o.getAttribute("aria-checked")])).toEqual([["standard", "false"], ["fast", "false"], ["ultrafast", "true"]]);
    expect(document.querySelector("[data-speed-menu] [role=tooltip]")?.textContent).toBe("speed.menuInfo");
    expect(document.querySelector("[data-speed-option=fast]")?.textContent).toContain("speed.multiplierUnknown");
    await act(async () => (options[0] as HTMLButtonElement).click());
    expect(onSelect).toHaveBeenLastCalledWith(null);
    await act(async () => (options[1] as HTMLButtonElement).click());
    expect(onSelect).toHaveBeenLastCalledWith(tiers[0]);
    await act(async () => (options[2] as HTMLButtonElement).click()); // already on: nothing sent
    expect(onSelect).toHaveBeenCalledTimes(2);
    // No Fast switch beside the menu.
    expect(document.querySelector("[role=switch]")).toBeNull();
    await done();
  });

  it("a Fast-only model keeps the one switch (no menu)", async () => {
    const { host, done } = await mount(h(EffortPicker, { effort: "high", efforts: ["low", "high"], onChange: () => {}, fast: { on: true, onToggle: () => {} } }));
    await act(async () => host.querySelector("button")!.click());
    expect(document.querySelector("[data-speed-menu]")).toBeNull();
    expect(document.body.textContent).toContain("composer.fast.title");
    await done();
  });
});
