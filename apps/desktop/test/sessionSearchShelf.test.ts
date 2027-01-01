// 消息搜索 as a Shelf page of its own (owner 2026-12-05): its nav entry gives the page its icon on the Rail (not the
// generic window), puts it in the Shelf's ＋ and the window bar's 「⋯ 更多」, and a Shelf keeps it across a restart.
import { describe, expect, it, vi } from "vitest";
import { AppWindow, Search, TextSearch } from "lucide-react";
import { ICONS } from "@cutex-desktop/ui-icons";
import { SESSION_SEARCH_PAGE, searchPageRefParams } from "../src/renderer/src/lib/sessionSearchPage";
import { zhCN } from "../src/renderer/src/modules/session-search/i18n";
import { en } from "../src/renderer/src/modules/session-search/i18n.en";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const { MODULES } = await import("../src/renderer/src/modules/registry");
const { pageLookOf, paneKindOfPage } = await import("../src/renderer/src/lib/paneKinds");

const mod = MODULES.find((m) => m.id === "session-search")!;
const nav = mod.contributes!["nav.primary"]![0]!;
const page = mod.contributes!["main.page"]![0]!;

describe("消息搜索 on the Shelf", () => {
  it("has its own nav entry with a dedicated icon, hidden where no host can search", () => {
    expect(nav.target).toEqual({ page: SESSION_SEARCH_PAGE });
    expect(nav.icon).toBe(ICONS.messageSearch);
    expect(ICONS.messageSearch).toBe(TextSearch);
    // Not the search field's / ⌘K's magnifier, not the generic window a page without an entry gets.
    expect(nav.icon).not.toBe(Search);
    expect(nav.icon).not.toBe(AppWindow);
    expect(nav.unavailable).toBe("hide");
    expect(nav.area ?? "top").toBe("top");
    expect(nav.titleKey).toBe("session-search.title");
  });

  it("the page kind takes that icon and name (Rail, ＋, pane header) and is kept by the Shelf", () => {
    const look = pageLookOf(SESSION_SEARCH_PAGE, [{ moduleId: "session-search", mode: "show", item: nav } as never]);
    expect(look).toEqual({ icon: TextSearch, titleKey: "session-search.title" });
    const kind = paneKindOfPage(page as never, look, "session-search")!;
    expect(kind.icon).toBe(TextSearch);
    expect(kind.titleKey).toBe("session-search.title");
    expect(kind.persist).toBe(true);
    expect(kind.restore!({ q: "release", host: "alpha", archived: "1", extra: "x" }, 1)).toEqual({ q: "release", host: "alpha", archived: "1" });
    expect(kind.restore!({ q: 3 } as never, 1)).toBeNull();
  });

  it("keeps only the search's own params, the text capped as the page reads it", () => {
    expect(searchPageRefParams({})).toEqual({});
    expect(searchPageRefParams({ q: "x".repeat(200), archived: "0", pick: "t1" })).toEqual({ q: "x".repeat(128) });
  });

  it("is named for what it searches (not 查找旧任务)", () => {
    expect(zhCN["session-search.title"]).toBe("消息搜索");
    expect(en["session-search.title"]).toBe("Message search");
    expect(zhCN["session-search.description"]).not.toContain("旧任务");
    expect(en["session-search.description"]).not.toMatch(/old tasks/i);
  });
});
