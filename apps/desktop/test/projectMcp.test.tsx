// @vitest-environment jsdom
// 项目 › 设置 › MCP（项目层） (modules/projects/ProjectMcp): the project's own servers on a cutex with scoped-mcp. A save
// sends the whole layer with the revision it read (an untouched secret stays <redacted>), a conflict reads the layer
// again and says so, the switch writes `enabled`, a removal waits for its undo toast; without scoped-mcp it is read only.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { McpDraft } from "../src/renderer/src/lib/codexTools";

const fx = vi.hoisted(() => {
  const projectMcp = vi.fn();
  const setProjectMcp = vi.fn();
  return {
  projectMcp,
  setProjectMcp,
  api: { projectMcp: (...a: unknown[]) => projectMcp(...a), setProjectMcp: (...a: unknown[]) => setProjectMcp(...a) },
  features: new Set<string>(["scoped-mcp"]),
  openSettings: vi.fn(),
  undo: [] as { commit(): unknown; cancel?(): void }[],
  form: null as null | { name: string | null; onSave(name: string, draft: McpDraft): Promise<void>; onDone(saved: boolean): void },
  };
});
vi.mock("../src/renderer/src/lib/targetHost", () => ({
  // Cached per host, as bridge apiFor is.
  useTargetApi: () => fx.api,
  useTargetFeatures: () => fx.features,
}));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ openSettings: fx.openSettings }) } }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ deferWithUndo: (_text: string, commit: () => unknown, cancel?: () => void) => fx.undo.push({ commit, cancel }) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${Object.values(vars).join(",")}` : key) }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => {
  const pass = ({ children }: { children?: unknown }) => h("div", null, children as never);
  return {
    Section: ({ children, title, actions }: { children?: unknown; title: string; actions?: unknown }) => h("section", { "data-title": title }, actions as never, children as never),
    ListRow: ({ title, detail, actions }: Record<string, unknown>) => h("div", { "data-row": "" }, title as never, h("span", null, detail as never), actions as never),
    RemoveButton: ({ title, onRemove, disabled }: { title: string; onRemove(): void; disabled?: boolean }) => h("button", { "data-remove": title, disabled, onClick: onRemove }),
    IconButton: ({ label, onClick, disabled }: { label: string; onClick(): void; disabled?: boolean }) => h("button", { "data-edit": label, disabled, onClick }),
    AddButton: ({ children, onClick, disabled }: { children?: unknown; onClick(): void; disabled?: boolean }) => h("button", { "data-add": "", disabled, onClick }, children as never),
    Toggle: ({ checked, onChange, label }: { checked: boolean; onChange(v: boolean): void; label: string }) => h("button", { role: "switch", "aria-checked": checked, "aria-label": label, onClick: () => onChange(!checked) }),
    LinkRow: ({ link, onClick }: { link: string; onClick(): void }) => h("button", { "data-link": "" , onClick }, link),
    EmptyState: pass, ErrorNote: ({ children }: { children?: unknown }) => h("p", { "data-error": "" }, children as never), Loading: () => null, SettingsGroup: pass,
  };
});
vi.mock("../src/renderer/src/components/settings/McpServerForm", () => ({
  McpServerForm: (props: NonNullable<typeof fx.form>) => { fx.form = props; return h("div", { "data-form": props.name ?? "" }); },
}));

import { ProjectMcpCard } from "../src/renderer/src/modules/projects/ProjectMcp";
import { emptyMcpDraft, mcpDraftFrom, REDACTED } from "../src/renderer/src/lib/codexTools";
import { zhCN } from "../src/renderer/src/modules/projects/i18n";
import { en } from "../src/renderer/src/modules/projects/i18n.en";

const github = { url: "https://x/mcp", http_headers: { Authorization: REDACTED } };
const layer = (revision: number, servers: Record<string, Record<string, unknown>> = { github }) => ({ servers, revision, updatedAt: null });

let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = () => act(async () => root.render(h(ProjectMcpCard, { projectId: "desktop" })));
const click = (sel: string) => act(async () => (div.querySelector(sel) as HTMLButtonElement).click());

describe("project MCP layer card", () => {
  beforeEach(() => {
    fx.projectMcp.mockReset();
    fx.setProjectMcp.mockReset();
    fx.openSettings.mockReset();
    fx.features = new Set(["scoped-mcp"]);
    fx.undo = [];
    fx.form = null;
    div = document.createElement("div");
    document.body.append(div);
    root = createRoot(div);
  });
  afterEach(() => { act(() => root.unmount()); div.remove(); });

  it("an edit sends the whole layer with the read revision; the untouched secret stays <redacted>", async () => {
    fx.projectMcp.mockResolvedValue(layer(3, { github, pw: { command: "npx" } }));
    fx.setProjectMcp.mockResolvedValue({ ok: true, view: layer(4) });
    await render();
    await click('[data-edit="codex-config.mcp.edit:github"]');
    expect(fx.form?.name).toBe("github");
    const draft = mcpDraftFrom(github);
    draft.url = "https://y/mcp";
    await act(() => fx.form!.onSave("github", draft));
    expect(fx.setProjectMcp).toHaveBeenCalledWith("desktop", { github: { url: "https://y/mcp", http_headers: { Authorization: REDACTED } }, pw: { command: "npx" } }, 3);
  });

  it("a new server joins the layer; a conflict reads the layer again and the form shows why", async () => {
    fx.projectMcp.mockResolvedValueOnce(layer(3)).mockResolvedValueOnce(layer(5));
    fx.setProjectMcp.mockResolvedValue({ ok: false, code: "revision_conflict", message: "changed", currentRevision: 5 });
    await render();
    await click("[data-add]");
    const draft = { ...emptyMcpDraft(), command: "npx" };
    await expect(act(() => fx.form!.onSave("pw", draft))).rejects.toThrow("projects.mcpError.conflict");
    expect(fx.setProjectMcp).toHaveBeenCalledWith("desktop", { github, pw: { command: "npx" } }, 3);
    expect(fx.projectMcp).toHaveBeenCalledTimes(2);
    // The next save goes with the revision read again.
    fx.setProjectMcp.mockResolvedValue({ ok: true, view: layer(6) });
    await act(() => fx.form!.onSave("pw", draft));
    expect(fx.setProjectMcp).toHaveBeenLastCalledWith("desktop", { github, pw: { command: "npx" } }, 5);
  });

  it("the switch writes enabled = false and on again drops it; a removal waits for the undo toast", async () => {
    fx.projectMcp.mockResolvedValue(layer(1));
    fx.setProjectMcp.mockResolvedValueOnce({ ok: true, view: layer(2, { github: { ...github, enabled: false } }) });
    await render();
    await click('[role="switch"]');
    expect(fx.setProjectMcp).toHaveBeenLastCalledWith("desktop", { github: { ...github, enabled: false } }, 1);
    expect(div.textContent).toContain("projects.mcpOff");
    fx.setProjectMcp.mockResolvedValueOnce({ ok: true, view: layer(3) });
    await click('[role="switch"]');
    expect(fx.setProjectMcp).toHaveBeenLastCalledWith("desktop", { github }, 2);
    await click('[data-remove="codex-config.mcp.remove:github"]');
    expect(div.querySelector("[data-row]")).toBeNull();
    expect(fx.setProjectMcp).toHaveBeenCalledTimes(2);
    fx.setProjectMcp.mockResolvedValueOnce({ ok: false, code: "scoped_mcp_store_unavailable", message: "" });
    await act(async () => { await fx.undo[0]!.commit(); });
    expect(fx.setProjectMcp).toHaveBeenLastCalledWith("desktop", {}, 3);
    // Refused: the row comes back with the reason.
    expect(div.querySelector("[data-row]")).not.toBeNull();
    expect(div.querySelector("[data-error]")?.textContent).toBe("projects.mcpError.store");
  });

  it("without scoped-mcp the rows are read only; the host-layer link opens 设置 › MCP", async () => {
    fx.features = new Set();
    fx.projectMcp.mockResolvedValue(layer(1));
    await render();
    expect(div.querySelector("[data-add]")).toBeNull();
    expect(div.querySelector('[role="switch"]')).toBeNull();
    await click("[data-link]");
    expect(fx.openSettings).toHaveBeenCalledWith("mcp", { anchor: "configured" });
  });

  it("every string has zh-CN and en", () => {
    const keys = Object.keys(zhCN).filter((k) => k.startsWith("projects.mcp"));
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) expect(en[k as keyof typeof en], k).toBeTruthy();
  });
});
