// @vitest-environment jsdom
// Project and agent IDs are findable (owner 2026-12-06: cutex-desktop-side was renamed 「cutex-waveline」; agents kept
// saying the ID and the owner could not tell which project it was).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { agentIdMatches, projectIdMatches } from "../src/renderer/src/lib/idSearch";
import { searchGroups } from "../src/renderer/src/lib/projectRemarks";
import type { SidebarGroup } from "../src/renderer/src/lib/sidebar";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string) => k, locale: "zh-CN" }) }));
const copied: string[] = [];
vi.mock("../src/renderer/src/lib/copyFeedback", () => ({ copyQuietly: async (text: string) => { copied.push(text); } }));
const { IdCopy } = await import("../src/renderer/src/components/IdCopy");
const projectsZh = (await import("../src/renderer/src/modules/projects/i18n")).zhCN as Record<string, string>;
const projectsEn = (await import("../src/renderer/src/modules/projects/i18n.en")).en as Record<string, string>;
const { zhHantCN } = await import("../src/renderer/src/i18n/zh-Hant-CN");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (id: string, name: string) => ({ id, name, session: { cutexSessionId: id } }) as never;
const group = (id: string, name: string, members: [string, string][]): SidebarGroup => ({ kind: "project", id, name, badge: "", color: "cyan", online: members.map(([i, n]) => row(i, n)), offline: [] });

describe("search by ID", () => {
  it.each([
    ["cutex-desktop-side", "cutex-desktop-side", true],
    ["cutex-desktop-side", "desktop-side", true],
    ["cutex-desktop-side", "x", false],
    ["cutex-desktop-side", "waveline", false],
  ])("project %s, typed %s → %s", (id, q, hit) => expect(projectIdMatches(id, q)).toBe(hit));

  it.each([
    ["cutex.bd203899-83dc-42aa-9b8a-7f44d39bf30b", "cutex.bd203899-83dc-42aa-9b8a-7f44d39bf30b", true],
    ["cutex.bd203899-83dc-42aa-9b8a-7f44d39bf30b", "7f44d39bf30b", true],
    ["cutex.bd203899-83dc-42aa-9b8a-7f44d39bf30b", "cutex.…9bf30b", true],
    ["cutex.bd203899-83dc-42aa-9b8a-7f44d39bf30b", "cutex.bd203899", true],
    ["cutex.bd203899-83dc-42aa-9b8a-7f44d39bf30b", "cutex.", false],
    ["cutex.bd203899-83dc-42aa-9b8a-7f44d39bf30b", "bf30b", false],
  ])("agent %s, typed %s → %s", (id, q, hit) => expect(agentIdMatches(id, q)).toBe(hit));

  it("the sidebar search keeps a project whole when its ID matches, though the name differs", () => {
    const groups = [group("cutex-desktop-side", "cutex-waveline", [["a", "wave-1"], ["b", "wave-2"]]), group("other", "other", [["c", "c"]])];
    const out = searchGroups(groups, "cutex-desktop-side", () => false, () => "");
    expect(out.map((g) => g.id)).toEqual(["cutex-desktop-side"]);
    expect(out[0]!.online).toHaveLength(2);
  });
});

describe("the project ID in 设置", () => {
  it("shows the ID with a copy button that copies it", async () => {
    const box = document.createElement("div"); document.body.append(box);
    const root = createRoot(box);
    act(() => root.render(h(IdCopy, { id: "cutex-desktop-side", attr: "data-project-id" })));
    expect(box.querySelector("[data-project-id]")?.textContent).toContain("cutex-desktop-side");
    await act(async () => (box.querySelector("button") as HTMLButtonElement).click());
    expect(copied).toEqual(["cutex-desktop-side"]);
    expect(box.querySelector("button")?.getAttribute("data-tip")).toBe("idCopy.copied");
    act(() => root.unmount()); box.remove();
  });

  it("has words in zh-CN, en and zh-Hant-CN; the (i) says agents through the {{agent}} term", () => {
    for (const cat of [projectsZh, projectsEn, zhHantCN as Record<string, string>]) {
      expect(cat["projects.idLabel"]).toBeTruthy();
      expect(cat["projects.idLine"]).toContain("{id}");
      expect(cat["projects.idInfo"]).toMatch(/\{\{agents?\}\}/);
    }
  });
});
