// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AltOverlay } from "../src/renderer/src/components/AltOverlay";
import { setKeybindingPlatform } from "../src/renderer/src/lib/keybindings";
import { setUiPref } from "../src/renderer/src/lib/prefs";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/i18n", async importOriginal => ({
  ...(await importOriginal<object>()), useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("../src/renderer/src/lib/needsYouView", () => {
  const view = { scope: { focus: "local", ids: [], scope: { kind: "all" } }, rows: [{ id: "a", name: "Alice" }], items: [] };
  return { useNeedsYouView: () => view };
});

it.each(["light", "medium", "full"] as const)("pairs keys and target names at %s density", density => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setKeybindingPlatform("windows");
  setUiPref("altOverlayDensity", density);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const sidebar = document.body.appendChild(document.createElement("div"));
  sidebar.dataset.sidebarMode = "test";
  const row = sidebar.appendChild(document.createElement("button"));
  row.dataset.rowKey = "a";
  row.textContent = "Alice, message preview";
  const targets = [row, ...Array.from({ length: 26 }, (_, i) => {
    const button = document.body.appendChild(document.createElement("button"));
    button.dataset.titlebarEntry = String(i);
    button.setAttribute("aria-label", `Entry ${i}`);
    return button;
  })];
  targets.forEach((el, i) => { el.getBoundingClientRect = () => new DOMRect(i * 20, 0, 20, 20); });
  document.elementFromPoint = x => targets[Math.floor(x / 20)] ?? null;
  try {
    act(() => root.render(<AltOverlay />));
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", altKey: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt" }));
    });
    const stop = document.activeElement!;
    const description = document.getElementById(stop.getAttribute("aria-describedby")!);
    expect(description?.getAttribute("aria-live")).toBe("polite");
    expect(description?.textContent).toMatch(/^A · Alice, S · Entry 0, .*M A · Entry 24, M S · Entry 25$/);
    expect(description?.childNodes).toHaveLength(1);
    expect(document.getElementById(stop.getAttribute("aria-details")!)?.dataset.altOverlay).toBe(density);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "m", code: "Semicolon" })); });
    expect(description?.textContent).toBe("M A · Entry 24, M S · Entry 25");
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(description?.textContent).toBe("");
  } finally {
    act(() => root.unmount());
    document.body.replaceChildren();
    Reflect.deleteProperty(document, "elementFromPoint");
    setKeybindingPlatform(null);
    vi.unstubAllGlobals();
  }
});
