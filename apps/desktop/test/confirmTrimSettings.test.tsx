// @vitest-environment jsdom
// Owner 2026-12-05 (「二次确认太过分」): recoverable settings change at once; recoverable-but-inconvenient actions act at
// once and offer 撤销 (lib/undoToast offerUndo). One regression per settings site that used to click-twice / confirm.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  clear: vi.fn(async () => {}),
  saveHostGroups: vi.fn(async (_groups: unknown) => true),
  offerUndo: vi.fn((_text: string, _undo: () => unknown) => {}),
}));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {},
  apiFor: () => ({}),
  bridge: {
    on: () => () => {},
    imageCache: {
      state: async () => ({ days: 7, maxBytes: 5 * 1024 ** 3, bytes: 2048, entries: 3 }),
      configure: async () => {},
      clear: fx.clear,
    },
  },
  onEvent: () => () => {},
  cleanIpcMessage: (m: string) => m,
}));
vi.mock("../src/renderer/src/i18n", async (original) => {
  const actual = await original<typeof import("../src/renderer/src/i18n")>();
  return { ...actual, useI18n: () => ({ t: actual.translate, locale: "en" }) };
});
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: fx.offerUndo, deferWithUndo: vi.fn() }));
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => {
  const local = { id: "local", label: "Local", color: "#888888", indicator: { status: "connected" } };
  return {
    ...(await original<object>()),
    saveHostGroups: fx.saveHostGroups,
    setViewScope: vi.fn(),
    useHostScope: () => ({ hosts: [local], host: (id: string) => (id === "local" ? local : null), scope: { kind: "all" } }),
  };
});

import { ImageCacheSettings } from "../src/renderer/src/modules/storage/ImageCacheSettings";
import { HostGroupsSection } from "../src/renderer/src/components/settings/HostGroupsSection";
import { useApp } from "../src/renderer/src/store";
import { translate } from "../src/renderer/src/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const src = (file: string) => readFileSync(join(__dirname, "../src/renderer/src", file), "utf8");
const between = (text: string, from: string, to: string) => {
  const start = text.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  const end = text.indexOf(to, start + from.length);
  return text.slice(start, end < 0 ? undefined : end);
};
const ARMED = /useArmed|ArmedRemove|ArmedButton|SettingsRiskConfirmation|ARMED_FORM_BUTTON/;

describe("source: the confirmation is gone from each site", () => {
  it("归档时直接删除空的智能体: the toggle patches both ways, no armed panel", () => {
    const body = between(src("components/settings/AppSettings.tsx"), "export function ArchiveBehaviour", "\n}\n");
    expect(body).not.toMatch(ARMED);
    expect(body).not.toMatch(/useSettingsRisk|settings\.ia\.emptyConfirm/);
    expect(body).toContain("onChange={(v) => void patch({ archiveDeleteEmpty: v })}");
  });

  it("清空缓存: a plain button", () => {
    const text = src("modules/storage/ImageCacheSettings.tsx");
    expect(text).not.toMatch(ARMED);
    expect(text).toContain('data-testid="image-cache-clear"');
  });

  it("用量 price / mapping draft rows: RemoveButton", () => {
    const text = src("modules/usage/UsagePage.tsx");
    expect(text).not.toMatch(/ArmedRemove/);
    expect(text).toMatch(/<RemoveButton title=\{t\("usage\.removePrice"\)\}/);
    expect(text).toMatch(/<RemoveButton title=\{t\("usage\.map\.remove"\)\}/);
  });

  it("头像风格 都换成当前风格 / 重新分配: applied on the click, the card's own 撤销 stays", () => {
    const text = src("components/settings/PortraitSettings.tsx");
    expect(text).not.toMatch(ARMED);
    expect(text).not.toMatch(/data-style-bulk-confirm/);
    expect(text).toContain('onClick={() => apply("replace")}');
    expect(text).toContain('onClick={() => apply("reassign")}');
    expect(text).toContain("undoPortraitChanges");
  });

  it("归档管理 恢复所选: at once", () => {
    const text = src("modules/archive/ArchivedManager.tsx");
    expect(text).not.toMatch(ARMED);
    expect(text).not.toMatch(/restoreArmed|data-archived-restore-armed/);
    expect(text).toMatch(/onClick=\{restoreSelected\}>\{t\("archive\.manage\.restore"\)\}/);
  });

  it("MCP server 删除: RemoveButton; deferred delete, never a write-back (behaviour in confirmTrimMcpUndo.test.tsx)", () => {
    const text = src("components/settings/CapabilitiesSettings.tsx");
    expect(text).not.toMatch(/ArmedRemove|offerUndo/);
    expect(text).toContain('<RemoveButton title={t("codex-config.mcp.remove", { name })} onRemove={() => remove(name)} />');
    expect(between(text, "const remove = (name: string)", "\n  };")).toContain('deferWithUndo(t("undoToast.deleted", { name })');
  });

  it("主机分组 删除: at once, 撤销 saves the groups as they were", () => {
    const text = src("components/settings/HostGroupsSection.tsx");
    expect(text).not.toMatch(ARMED);
    expect(text).not.toMatch(/hostGroups\.deleteArmed/);
    expect(text).toContain('offerUndo(t("undoToast.deleted", { name: group.name }), () => saveHostGroups(snapshot))');
  });

  it("插件市场 移除: RemoveButton; deferred remove, never marketplace/add (its source is read from config/read, redacted)", () => {
    const text = src("components/settings/PluginsSettings.tsx");
    expect(text).not.toMatch(/ArmedRemove|offerUndo|"marketplace\/add", \{ source, refName \}/);
    expect(text).toContain('<RemoveButton disabled={busy} title={t("codex-config.plugins.market.remove")} onRemove={() => remove(m)} />');
    const remove = between(text, "const remove = (m: MarketplaceRow)", "\n  };");
    expect(remove).toContain('deferWithUndo(t("undoToast.removed", { name: m.display })');
    expect(remove).toContain('api.codexRequest("marketplace/remove", { marketplaceName: m.name })');
    expect(remove.indexOf("setHiddenMarkets((h) => new Set(h).add(m.name))")).toBeLessThan(remove.indexOf("deferWithUndo"));
  });
});

describe("behaviour", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    fx.clear.mockClear();
    fx.saveHostGroups.mockClear();
    fx.offerUndo.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });

  it("清空缓存 clears on the first click", async () => {
    act(() => root.render(h(ImageCacheSettings)));
    await flush();
    const clear = host.querySelector<HTMLButtonElement>('[data-testid="image-cache-clear"]')!;
    expect(clear.disabled).toBe(false);
    await act(async () => clear.click());
    await flush();
    expect(fx.clear).toHaveBeenCalledOnce();
    expect(host.querySelector("[data-armed]")).toBeNull();
  });

  it("主机分组 删除 saves without the deleted group on the first click; 撤销 saves the snapshot", async () => {
    const groups = [
      { id: "grp-aaaa", name: "Work", hosts: ["local"] },
      { id: "grp-bbbb", name: "Home", hosts: ["local"], color: "#ff0000" },
    ];
    const before = useApp.getState().hosts;
    useApp.setState({ hosts: { ...(before ?? {}), hosts: [], groups } as never });
    try {
      act(() => root.render(h(HostGroupsSection)));
      const del = [...host.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === translate("hostGroups.delete"));
      expect(del).toHaveLength(2);
      await act(async () => del[0]!.click());
      await flush();
      expect(fx.saveHostGroups).toHaveBeenCalledOnce();
      expect((fx.saveHostGroups.mock.calls[0]![0] as { id?: string }[]).map((g) => g.id)).toEqual(["grp-bbbb"]);
      expect(fx.offerUndo).toHaveBeenCalledOnce();
      const [text, undo] = fx.offerUndo.mock.calls[0]!;
      expect(text).toBe(translate("undoToast.deleted", { name: "Work" }));
      await act(async () => void (await undo()));
      expect(fx.saveHostGroups).toHaveBeenLastCalledWith(groups);
    } finally {
      useApp.setState({ hosts: before });
    }
  });
});
