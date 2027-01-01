// @vitest-environment jsdom
// 账号 → Codex 子智能体 → 并行上限 (owner 2026-12-30): the owner types the real number of sub-agents. cute-codex counts
// `[agents] max_concurrent_threads_per_session` as sub-agents (v1, default 6) and the v2 table's key with the lead
// (sub-agents = value − 1; unset it is `[agents]` + 1, else 4). The setting writes the shared config.toml only through the
// codex config route (`config/read` / `config/batchWrite`), drops the legacy `max_threads`, and keeps an existing v2 key
// in step (+1). Agents pick it up at their next start.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readSubagentLimit, subagentLimitEdits, SUBAGENT_LIMIT_KEY, SUBAGENT_LIMIT_LEGACY_KEY, SUBAGENT_LIMIT_V2_KEY } from "../src/renderer/src/lib/subagentLimit";

const fx = vi.hoisted(() => ({ fail: "", calls: [] as { method: string; params: unknown }[], config: {} as Record<string, unknown>, status: "ok" as string }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {}, platform: "win32" }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTargetHostId: () => "local",
  useTargetApi: () => ({
    codexRequest: async (method: string, params: unknown) => {
      fx.calls.push({ method, params });
      if (method === fx.fail) throw Error("config error: /private/config.toml");
      if (method === "config/read") return { config: fx.config, origins: {}, layers: null };
      if (method === "config/batchWrite") return { status: fx.status, version: "v2", filePath: "C:/h/config.toml", overriddenMetadata: fx.status === "okOverridden" ? { message: "set by the project", overridingLayer: {}, effectiveValue: 2 } : null };
      throw new Error(`unexpected ${method}`);
    },
  }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { SubagentLimitSection } = await import("../src/renderer/src/modules/subagents/SubagentLimitSection");

afterEach(() => {
  document.body.innerHTML = "";
  fx.fail = "";
  fx.calls = [];
  fx.config = {};
  fx.status = "ok";
});

describe("readSubagentLimit", () => {
  it("is the default with nothing set", () => {
    expect(readSubagentLimit({})).toEqual({ value: null, v2Key: false });
    expect(readSubagentLimit(undefined)).toEqual({ value: null, v2Key: false });
    expect(readSubagentLimit({ features: { multi_agent_v2: true } })).toEqual({ value: null, v2Key: false });
  });
  it("reads [agents] as the real count, the legacy name too", () => {
    expect(readSubagentLimit({ agents: { max_concurrent_threads_per_session: 8 } })).toEqual({ value: 8, v2Key: false });
    expect(readSubagentLimit({ agents: { max_threads: 4 } })).toEqual({ value: 4, v2Key: false });
  });
  it("hides the v2 key's lead: 5 there is 4 sub-agents", () => {
    expect(readSubagentLimit({ features: { multi_agent_v2: { enabled: true, max_concurrent_threads_per_session: 5 } } })).toEqual({ value: 4, v2Key: true });
    // [agents] is what v1 uses and what a save writes; it wins the display.
    expect(readSubagentLimit({ agents: { max_concurrent_threads_per_session: 3 }, features: { multi_agent_v2: { max_concurrent_threads_per_session: 9 } } })).toEqual({ value: 3, v2Key: true });
  });
  it("ignores values that are not counts", () => {
    expect(readSubagentLimit({ agents: { max_concurrent_threads_per_session: "6" } })).toEqual({ value: null, v2Key: false });
    expect(readSubagentLimit({ agents: { max_concurrent_threads_per_session: 2.5 } })).toEqual({ value: null, v2Key: false });
  });
});

describe("subagentLimitEdits", () => {
  it("writes [agents] and drops the legacy name", () => {
    expect(subagentLimitEdits({ value: null, v2Key: false }, 10)).toEqual([
      { keyPath: SUBAGENT_LIMIT_KEY, value: 10, mergeStrategy: "replace" },
      { keyPath: SUBAGENT_LIMIT_LEGACY_KEY, value: null, mergeStrategy: "replace" },
    ]);
  });
  it("keeps an existing v2 key in step with the lead counted", () => {
    expect(subagentLimitEdits({ value: 4, v2Key: true }, 2)).toContainEqual({ keyPath: SUBAGENT_LIMIT_V2_KEY, value: 3, mergeStrategy: "replace" });
  });
  it("clears every key to go back to the default", () => {
    expect(subagentLimitEdits({ value: 4, v2Key: true }, null).map((e) => [e.keyPath, e.value])).toEqual([
      [SUBAGENT_LIMIT_KEY, null],
      [SUBAGENT_LIMIT_LEGACY_KEY, null],
      [SUBAGENT_LIMIT_V2_KEY, null],
    ]);
  });
});

async function mount() {
  const div = document.createElement("div");
  document.body.append(div);
  const root = createRoot(div);
  await act(async () => root.render(h(SubagentLimitSection)));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  return div;
}

async function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    input.focus();
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe("SubagentLimitSection", () => {
  it("shows the default, says the next start and default 6, and saves through config/batchWrite", async () => {
    const div = await mount();
    expect(fx.calls[0]).toEqual({ method: "config/read", params: { includeLayers: false } });
    const row = div.querySelector<HTMLElement>("[data-setting-row]")!;
    expect(row.getAttribute("data-effect-timing")).toBe("next");
    expect(row.textContent).toContain("subagents.limit.label");
    expect(div.innerHTML).toContain('"v1":6');
    const input = row.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!;
    expect(input.value).toBe("");
    expect(input.placeholder).toBe("subagents.limit.default");
    await type(input, "12");
    const write = fx.calls.find((c) => c.method === "config/batchWrite")!;
    expect(write.params).toEqual({ edits: subagentLimitEdits({ value: null, v2Key: false }, 12) });
    expect(input.value).toBe("12");
  });

  it("shows a v2 key without the lead and clamps to at least one", async () => {
    fx.config = { features: { multi_agent_v2: { enabled: true, max_concurrent_threads_per_session: 7 } } };
    const div = await mount();
    const input = div.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!;
    expect(input.value).toBe("6");
    await type(input, "0");
    const write = fx.calls.find((c) => c.method === "config/batchWrite")!;
    expect((write.params as { edits: unknown[] }).edits).toContainEqual({ keyPath: SUBAGENT_LIMIT_V2_KEY, value: 2, mergeStrategy: "replace" });
    expect((write.params as { edits: unknown[] }).edits).toContainEqual({ keyPath: SUBAGENT_LIMIT_KEY, value: 1, mergeStrategy: "replace" });
  });

  it("retries failed reads and never repeats a failed write or displays the host path", async () => {
    fx.config = { agents: { max_concurrent_threads_per_session: 4 } };
    fx.fail = "config/read";
    const div = await mount();
    expect(div.textContent).toContain("hostAction.readFailed");
    expect(div.innerHTML).not.toContain("/private");
    fx.fail = "config/batchWrite";
    await act(async () => div.querySelector<HTMLButtonElement>("[data-error-retry]")!.click());
    const input = div.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!;
    expect(input.value).toBe("4");
    await type(input, "8");
    expect(div.textContent).toContain("hostAction.saveFailed");
    expect(div.innerHTML).not.toContain("/private");
    await act(async () => div.querySelector<HTMLButtonElement>("[data-error-retry]")!.click());
    expect(fx.calls.filter(c => c.method === "config/batchWrite")).toHaveLength(1);
    expect(div.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!.value).toBe("4");
  });

  it("says when another config layer overrides the saved value", async () => {
    fx.config = { agents: { max_concurrent_threads_per_session: 4 } };
    fx.status = "okOverridden";
    const div = await mount();
    await type(div.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!, "5");
    expect(div.textContent).toContain("subagents.limit.overriddenPlain");
    expect(div.textContent).not.toContain("set by the project");
    expect(div.innerHTML).not.toContain("config.toml");
    expect(div.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!.value).toBe("5");
  });
});
