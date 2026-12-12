// @vitest-environment jsdom
// 运行 a script from its preview (owner 2026-12-07): which files run on which host (lib/scriptRun), the line (the file
// itself in its folder, quoted for the host's shell, no execution-policy bypass), the terminal's `{ create: true, run }`
// open param, and the split button's two-step confirm (modules/workspace/ScriptRunButton). English.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { maybeScript, scriptCommand, scriptFolder, scriptRunnable } from "../src/renderer/src/lib/scriptRun";
import { parseTerminalParams, RUN_MAX } from "../src/renderer/src/modules/terminal/terminalState";

describe("which scripts run where", () => {
  it("Windows: .ps1 / .cmd / .bat; Linux, macOS: .sh / .bash / .zsh; unknown OS: none", () => {
    for (const p of ["C:\\a\\Start.ps1", "C:\\a\\b.CMD", "C:\\a\\c.bat"]) expect(scriptRunnable(p, "windows")).toBe(true);
    for (const p of ["C:\\a\\d.sh", "C:\\a\\e.py", "C:\\a\\ps1"]) expect(scriptRunnable(p, "windows")).toBe(false);
    for (const p of ["/a/b.sh", "/a/b.bash", "/a/b.zsh"]) { expect(scriptRunnable(p, "linux")).toBe(true); expect(scriptRunnable(p, "macos")).toBe(true); }
    expect(scriptRunnable("/a/b.ps1", "linux")).toBe(false);
    expect(scriptRunnable("/a/b.sh", null)).toBe(false);
    expect(scriptRunnable("C:\\a\\b.ps1", null)).toBe(false);
    // The preview mounts 运行 only for a script of some host.
    expect(["a.ps1", "a.cmd", "a.bat", "a.sh", "a.bash", "a.zsh"].every(maybeScript)).toBe(true);
    expect(["main.ts", "README.md", "ps1"].some(maybeScript)).toBe(false);
  });
  it("the folder of a path; a root stays itself", () => {
    expect(scriptFolder("C:\\Users\\me\\.local\\Start-Griffin.ps1")).toBe("C:\\Users\\me\\.local");
    expect(scriptFolder("C:\\a.ps1")).toBe("C:\\");
    expect(scriptFolder("/home/me/run.sh")).toBe("/home/me");
    expect(scriptFolder("/run.sh")).toBe("/");
  });
});

describe("the line the terminal gets", () => {
  it("PowerShell: Set-Location -LiteralPath, then the call operator; single quotes doubled; no Bypass", () => {
    expect(scriptCommand("C:\\Users\\me\\.local\\Start-Griffin.ps1", "windows")).toBe("Set-Location -LiteralPath 'C:\\Users\\me\\.local'; & 'C:\\Users\\me\\.local\\Start-Griffin.ps1'");
    expect(scriptCommand("D:\\it's $here\\go.cmd", "windows")).toBe("Set-Location -LiteralPath 'D:\\it''s $here'; & 'D:\\it''s $here\\go.cmd'");
    expect(scriptCommand("C:\\a\\b.ps1", "windows")).not.toMatch(/Bypass|ExecutionPolicy/i);
  });
  it("POSIX: cd -- then bash (.sh, .bash) or zsh (.zsh); single quotes closed and escaped", () => {
    expect(scriptCommand("/home/me/run.sh", "linux")).toBe("cd -- '/home/me' && bash '/home/me/run.sh'");
    expect(scriptCommand("/Users/me/it's/x.zsh", "macos")).toBe("cd -- '/Users/me/it'\\''s' && zsh '/Users/me/it'\\''s/x.zsh'");
    expect(scriptCommand("/a/x.py", "linux")).toBeNull();
  });
});

describe("terminal open param { create: true, run }", () => {
  it("one line is kept for the new PTY; line breaks, empty or too long are refused; plain create unchanged", () => {
    expect(parseTerminalParams({ create: true, run: "echo hi" })).toMatchObject({ adopt: false, run: "echo hi" });
    expect(parseTerminalParams({ create: true })).not.toHaveProperty("run");
    for (const bad of ["a\nb", "a\rb", "  ", "x".repeat(RUN_MAX + 1)]) expect(parseTerminalParams({ create: true, run: bad })).toBeNull();
    expect(parseTerminalParams({ create: true, run: 5 })).toBeNull();
  });
});

// ── The split button ───────────────────────────────────────────────────────────────────────────────────────────────
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const fx = vi.hoisted(() => ({ platform: "windows" as string | null, opened: [] as unknown[][], gate: true }));
vi.mock("../src/renderer/src/lib/codeBlockActions", () => ({ useHostPlatform: () => fx.platform }));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openSide: (...a: unknown[]) => (fx.opened.push(a), { status: "opened" }) }));
vi.mock("../src/renderer/src/lib/hostGatingView", () => ({ useModuleHostGate: () => ({ ok: fx.gate, waiting: false, missing: [] }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("运行 on a script's preview", () => {
  let ScriptRunButton!: typeof import("../src/renderer/src/modules/workspace/ScriptRunButton")["ScriptRunButton"];
  let I18nProvider!: typeof import("../src/renderer/src/i18n")["I18nProvider"];
  let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
  beforeAll(async () => {
    ({ ScriptRunButton } = await import("../src/renderer/src/modules/workspace/ScriptRunButton"));
    const i18n = await import("../src/renderer/src/i18n");
    I18nProvider = i18n.I18nProvider;
    await i18n.startLocaleReady;
  }, 30_000);
  beforeEach(() => { Object.assign(fx, { platform: "windows", opened: [], gate: true }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const scope = { kind: "session" as const, id: "eva" };
  const render = (path: string, s: typeof scope | null = scope) => act(async () => root.render(h(I18nProvider, null, h(ScriptRunButton, { hostId: "host-a", path, scope: s }))));
  const main = () => host.querySelector<HTMLButtonElement>("[data-script-run-main]");

  it("first click arms and shows the exact line; the second opens a new terminal of the host in the Shelf with it", async () => {
    await render("C:\\w\\.local\\Start-Griffin.ps1");
    expect(main()?.textContent).toBe("Run");
    await act(async () => main()!.click());
    expect(fx.opened).toEqual([]);
    const line = "Set-Location -LiteralPath 'C:\\w\\.local'; & 'C:\\w\\.local\\Start-Griffin.ps1'";
    expect(document.body.textContent).toContain(`Click again to run: ${line}`);
    await act(async () => main()!.click());
    expect(fx.opened).toEqual([["terminal.pty", { create: true, run: line }, { focus: true, binding: { kind: "workspace", hostId: "host-a", key: "session:eva" } }]]);
  });

  it("no button: a file the host does not run, an unknown OS, no workspace, no terminal capability on the host", async () => {
    await render("C:\\w\\notes.md");
    expect(main()).toBeNull();
    fx.platform = null;
    await render("C:\\w\\a.ps1");
    expect(main()).toBeNull();
    fx.platform = "windows";
    await render("C:\\w\\a.ps1", null);
    expect(main()).toBeNull();
    fx.gate = false;
    await render("C:\\w\\a.ps1");
    expect(main()).toBeNull();
  });
});
