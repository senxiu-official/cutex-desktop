// @vitest-environment jsdom
// 设置 → 外观 → 颜色's preview (owner 2026-11-28): each pane takes its palette's colours from the same :root rules that
// theme the app (lib/palettePreview), with the 强调色 set on the pane; pointing at a palette shows it before it is picked.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { customProperties, paletteSelectors, paletteVars, resetPaletteCacheForTest } from "../src/renderer/src/lib/palettePreview";
import { DARK_PALETTES, LIGHT_PALETTES } from "../src/renderer/src/lib/theme";
import { ColorPreview } from "../src/renderer/src/components/settings/ColorPreview";

vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "zh-CN" }),
}));
const translate = (key: string) => key;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const CSS = readFileSync(join(__dirname, "../src/renderer/src/styles.css"), "utf8");

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  resetPaletteCacheForTest();
});

describe("palette selectors", () => {
  it("every palette's rule exists in styles.css (light, dark, both contrasts)", () => {
    for (const p of LIGHT_PALETTES.slice(1)) for (const sel of paletteSelectors("light", p, "high")) expect(CSS, sel).toContain(`${sel} {`);
    for (const p of DARK_PALETTES.slice(1)) for (const sel of paletteSelectors("dark", p, "max")) expect(CSS, sel).toContain(`${sel} {`);
  });

  it("reads custom properties only, last one wins in cascade order", () => {
    expect(customProperties("--bg: #fff; color: red; --fg: var(--x, #000)")).toEqual([["--bg", "#fff"], ["--fg", "var(--x, #000)"]]);
    const style = document.createElement("style");
    style.textContent = ':root { --bg: #fff; --fg: #111; } :root[data-theme="dark"] { --bg: #000; } :root[data-theme="dark"][data-dark-palette="tea"] { --bg: #221; } :root[data-light-palette="paper"] { --bg: #ffe; }';
    document.head.append(style);
    expect(paletteVars("dark", "tea", "standard")).toMatchObject({ "--bg": "#221", "--fg": "#111" });
    expect(paletteVars("light", "paper", "standard")).toMatchObject({ "--bg": "#ffe" });
    expect(paletteVars("light", "plain", "standard")).toMatchObject({ "--bg": "#fff" });
  });
});

describe("ColorPreview", () => {
  it("one pane per theme, each on its palette, marked current for the window's theme, with the accent's value", async () => {
    const style = document.createElement("style");
    style.textContent = ':root { --bg: #fff; } :root[data-theme="dark"] { --bg: #000; } :root[data-theme="dark"][data-dark-palette="ink"] { --bg: #010101; }';
    document.head.append(style);
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    await act(async () => root.render(h(ColorPreview, { light: "paper", dark: "ink", accent: "blue", contrast: "standard", scheme: "dark" })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const panes = [...host.querySelectorAll<HTMLElement>("[data-color-preview]")];
    expect(panes.map((p) => [p.dataset.colorPreview, p.dataset.colorPreviewPalette])).toEqual([["light", "paper"], ["dark", "ink"]]);
    expect(panes[1]!.style.getPropertyValue("--bg")).toBe("#010101");
    expect(panes[1]!.style.getPropertyValue("--accent-dark")).toBe("#79acff");
    expect(panes[1]!.textContent).toContain("#79acff");
    expect(panes[1]!.textContent).toContain(translate("appearance.colorPreview.now"));
    expect(panes[0]!.textContent).not.toContain(translate("appearance.colorPreview.now"));
    act(() => root.unmount());
  });
});
