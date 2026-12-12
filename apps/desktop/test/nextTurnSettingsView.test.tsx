// @vitest-environment jsdom
// The 「下一回合生效」 marker beside the model / effort pickers (components/NextTurnSettings): the pending pair, the
// marker, and the (i) saying the current turn keeps its pair. English.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("NextTurnSettings", () => {
  it("shows the pending pair and the marker; the (i) names both pairs; narrow: the marker only", async () => {
    const { NextTurnSettings } = await import("../src/renderer/src/components/NextTurnSettings");
    const { I18nProvider, startLocaleReady } = await import("../src/renderer/src/i18n");
    await startLocaleReady;
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(h(I18nProvider, null, h(NextTurnSettings, { pending: "Opus 5.5 · High", current: "Sonnet 5.5 · Medium" }))));
    const chip = el.querySelector("[data-settings-next-turn]")!;
    expect(el.querySelector("[data-settings-next-turn-pair]")?.textContent).toBe("Opus 5.5 · High");
    expect(chip.textContent).toContain("Applies next turn");
    expect(chip.getAttribute("aria-label")).toBe("Applies next turn: Opus 5.5 · High");
    expect(el.querySelector("[data-info-mark]")?.getAttribute("data-tip")).toBe("The current turn keeps Sonnet 5.5 · Medium. The switch to Opus 5.5 · High takes effect when the next turn starts.");
    await act(async () => root.render(h(I18nProvider, null, h(NextTurnSettings, { pending: "Opus 5.5 · High", current: "Sonnet 5.5 · Medium", compact: true }))));
    expect(el.querySelector("[data-settings-next-turn-pair]")).toBeNull();
    expect(el.textContent).toContain("Applies next turn");
    act(() => root.unmount());
  }, 30_000);
});
