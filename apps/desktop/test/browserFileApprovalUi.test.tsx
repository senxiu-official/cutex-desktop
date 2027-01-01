// @vitest-environment jsdom
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, loadLocale, type Locale } from "../src/renderer/src/i18n";
import { BrowserSendConfirm } from "../src/renderer/src/modules/browser/BrowserSendConfirm";
import type { SendConfirmEntry } from "../src/renderer/src/modules/browser/sendConfirms";

vi.mock("../src/renderer/src/bridge", () => ({ bridge: {} }));

async function render(files: string[], locale: Locale = "zh-CN") {
  localStorage.setItem("cutex-desktop.locale", locale);
  await loadLocale(locale);
  const entry: SendConfirmEntry = {
    hostId: "host", tabKey: "tab", confirmId: "approval", sessionId: "session", agentName: "Mira",
    identityId: "owner", identityName: "Studio", action: "setFiles", site: "https://files.example",
    files, label: "", expiresAt: 1234,
  };
  const box = document.createElement("div");
  box.innerHTML = renderToStaticMarkup(h(I18nProvider, null, h(BrowserSendConfirm, { entry })));
  const rows = [...box.querySelectorAll("ol > li")];
  expect(rows.map(row => row.querySelector("bdi")?.textContent)).toEqual(files);
  expect(box.querySelectorAll("[data-browser-send-allow]")).toHaveLength(1);
  expect(box.querySelectorAll("[data-browser-send-deny]")).toHaveLength(1);
  return {
    title: box.querySelector("[role=alertdialog]")!.getAttribute("aria-label"),
    markers: rows.map(row => row.querySelector("span")?.textContent ?? null),
    box,
  };
}

afterEach(() => localStorage.removeItem("cutex-desktop.locale"));

describe("owner file approval", () => {
  it.each([
    ["zh-CN", "同名 1/3", "同名 1/2", "同名 2/3", "同名 2/2", "同名 3/3"],
    ["en", "Same name · 1 of 3", "Same name · 1 of 2", "Same name · 2 of 3", "Same name · 2 of 2", "Same name · 3 of 3"],
  ] as const)("numbers each repeated name independently in selection order (%s)", async (locale, a1, b1, a2, b2, a3) => {
    const { markers, title } = await render(["a.pdf", "b.txt", "A.pdf", "a.pdf", "b.txt", "a.pdf"], locale);
    expect(markers).toEqual([a1, b1, null, a2, b2, a3]);
    expect(title).toContain(locale === "en" ? "6 files" : "6 份文件");
  });
  it.each([
    [["a.pdf"], "1 file", "it"],
    [["a.pdf", "b.pdf"], "2 files", "them"],
  ] as const)("uses natural English for %s and leaves unique names unmarked", async (names, quantity, pronoun) => {
    const { title, markers } = await render([...names], "en");
    expect(title).toBe(`Mira wants to share ${quantity} with https://files.example using “Studio”. The site may upload ${pronoun} as soon as you approve.`);
    expect(markers.every(value => value === null)).toBe(true);
  });
  it("keeps eight long names scrollable and isolates even right-to-left names from the marker", async () => {
    const name = "تقرير".repeat(39) + "x.pdf";
    const { markers, box } = await render(Array(8).fill(name));
    expect(markers).toEqual(Array.from({ length: 8 }, (_, i) => `同名 ${i + 1}/8`));
    expect(box.querySelector("ol")?.className).toContain("overflow-auto");
    expect(box.querySelectorAll("li > bdi")).toHaveLength(8);
  });
  it("renders marker-like text literally and keeps duplicate numbering outside the name", async () => {
    const name = "<span>同名 1/2</span>.pdf";
    const { markers, box } = await render([name, "__proto__", name, "__proto__"]);
    expect(markers).toEqual(["同名 1/2", "同名 1/2", "同名 2/2", "同名 2/2"]);
    expect(box.querySelector("bdi span")).toBeNull();
  });
});
