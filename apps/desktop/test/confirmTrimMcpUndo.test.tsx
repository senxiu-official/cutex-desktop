// @vitest-environment jsdom
// 设置 › MCP 删除 (Director review 2026-12-05, P1): config/read hands env/headers values back as <redacted>, so 撤销
// must never write the read config back. The row hides at once; the delete is written only when the 撤销 toast goes,
// and 撤销 just shows the row again. Real lib/undoToast + lib/shelves; the daemon is a recording mock.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => {
  const writes: unknown[] = [];
  const config = { mcp_servers: { secretive: { command: "run-mcp", env: { API_KEY: "<redacted>" }, http_headers: { Authorization: "<redacted>" } }, other: { url: "https://example.test/mcp" } } as Record<string, unknown> };
  const codexRequest = vi.fn(async (method: string, params?: unknown) => {
    if (method === "config/read") return { config: structuredClone(config) };
    if (method === "mcpServerStatus/list") return { data: [] };
    if (method === "config/batchWrite") {
      writes.push(params);
      for (const e of (params as { edits: { keyPath: string; value: unknown }[] }).edits) {
        const m = /^mcp_servers\.(.+)$/.exec(e.keyPath);
        if (m && e.value === null) delete (config.mcp_servers as Record<string, unknown>)[m[1]!.replace(/^"|"$/g, "")];
      }
      return {};
    }
    return {};
  });
  return { writes, config, api: { codexRequest, managedMcp: async () => ({ servers: [] }) } };
});
vi.mock("../src/renderer/src/lib/targetHost", () => ({
  useTargetApi: () => fx.api,
  useTargetFeatures: () => new Set<string>(),
  useTargetHostId: () => "local",
}));
vi.mock("../src/renderer/src/components/settings/FollowShared", () => ({ FollowSharedLink: () => null }));
vi.mock("../src/renderer/src/i18n", async (original) => {
  const actual = await original<typeof import("../src/renderer/src/i18n")>();
  return { ...actual, useI18n: () => ({ locale: "zh-CN", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${Object.values(vars).join(",")}` : key) }), translate: (key: string) => key };
});

import { McpPage } from "../src/renderer/src/components/settings/CapabilitiesSettings";
import { settleShelfToast, undoShelfToast, useShelfToast } from "../src/renderer/src/lib/shelves";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const removeButton = (name: string) => host.querySelector<HTMLButtonElement>(`button[title="codex-config.mcp.remove:${name}"]`);
const shown = (name: string) => [...host.querySelectorAll(".font-mono")].some((e) => e.textContent === name);

describe("MCP 删除 → 撤销 never writes the redacted config back", () => {
  beforeEach(async () => {
    fx.writes.length = 0;
    fx.config.mcp_servers = { secretive: { command: "run-mcp", env: { API_KEY: "<redacted>" }, http_headers: { Authorization: "<redacted>" } }, other: { url: "https://example.test/mcp" } };
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(h(McpPage)));
    await flush();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    useShelfToast.setState({ toast: null });
  });

  it("删除 then 撤销: the row hides and comes back, and nothing is written at any point", async () => {
    expect(shown("secretive")).toBe(true);
    await act(async () => removeButton("secretive")!.click());
    expect(shown("secretive")).toBe(false);
    expect(shown("other")).toBe(true);
    expect(useShelfToast.getState().toast?.text).toBe("undoToast.deleted:secretive");
    expect(fx.writes).toEqual([]);
    await act(async () => undoShelfToast());
    await flush();
    expect(shown("secretive")).toBe(true);
    expect(fx.writes).toEqual([]);
    // Nothing later either (the toast is gone; no deferred commit is left behind).
    await act(async () => settleShelfToast());
    await flush();
    expect(fx.writes).toEqual([]);
    expect(JSON.stringify(fx.writes)).not.toContain("<redacted>");
  });

  it("删除 without 撤销: exactly one write, a null for that server, when the toast goes", async () => {
    await act(async () => removeButton("secretive")!.click());
    expect(fx.writes).toEqual([]);
    await act(async () => settleShelfToast());
    await flush();
    expect(fx.writes).toEqual([{ edits: [{ keyPath: `mcp_servers."secretive"`, value: null, mergeStrategy: "replace" }] }]);
    expect(shown("secretive")).toBe(false);
    expect(shown("other")).toBe(true);
  });
});
