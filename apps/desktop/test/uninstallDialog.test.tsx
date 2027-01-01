// @vitest-environment jsdom
// 卸载 cutex (docs/deploy/UNINSTALL.md): the plan sorted for the owner, what blocks which selection, the words for the
// issue codes, and the dialog — personal data kept unless ticked, one confirmation (stronger with data), the
// selection sent, the receipt after `scheduled`, unknown codes shown as is. Never a real uninstall: a stub bridge.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UninstallIssue, UninstallPreview, UninstallResult } from "../src/shared/uninstall";
const env = vi.hoisted(() => ({ preview: vi.fn(), execute: vi.fn(), platform: "win32" }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { get platform() { return env.platform; }, uninstall: { preview: env.preview, execute: env.execute } } }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k}(${Object.values(v).join(",")})` : k) }) }));
vi.mock("../src/renderer/src/lib/ownerContext", () => ({ useOwnerWindow: () => window }));
import { UninstallDialog } from "../src/renderer/src/components/UninstallDialog";
import { openUninstallDialog, closeUninstallDialog, uninstallRequested } from "../src/renderer/src/lib/uninstallDialog";
import { backendRemovable, blockingIssues, initialChoice, issueWords, planOf, selectionOf, sizeText, uninstallAvailability } from "../src/renderer/src/lib/uninstall";

const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}(${Object.values(v).join(",")})` : k);
function preview(over: Partial<UninstallPreview> = {}): UninstallPreview {
  return {
    schema: "cutex/uninstall/v1", previewId: "p1", scope: "local", remoteHostsAffected: false,
    services: [{ id: "cutex.service", disposition: "stopAndRemove", option: "removeBackend" }],
    paths: [
      { kind: "desktopInstall", path: "/opt/cutex", bytes: 1000, disposition: "remove" },
      { kind: "backendInstall", path: "/home/u/.local/lib/cutex", bytes: 500, disposition: "remove", option: "removeBackend" },
      { kind: "desktopData", path: "/home/u/.config/cutex-desktop", bytes: 200, disposition: "optional", option: "removeDesktopData" },
      { kind: "backendData", path: "/home/u/.cutex", bytes: null, disposition: "optional", option: "removeBackendData" },
      { kind: "project", path: "/home/u/src/app", bytes: null, disposition: "keep" },
    ],
    issues: [],
    defaults: { removeBackend: true, removeDesktopData: false, removeBackendData: false },
    ...over,
  };
}

describe("uninstall plan", () => {
  it("keeps personal data by default and counts what the selection deletes", () => {
    const p = preview();
    const choice = initialChoice(p);
    expect(choice).toEqual({ removeBackend: true, removeDesktopData: false, removeBackendData: false });
    const plan = planOf(p, choice);
    expect(plan.remove.map((x) => x.kind)).toEqual(["desktopInstall", "backendInstall"]);
    expect(plan.bytes).toBe(1500);
    expect(plan.partial).toBe(false);
    expect(planOf(p, { ...choice, removeBackendData: true }).partial).toBe(true);
    expect(plan.keep.map((x) => x.kind)).toEqual(["project"]);
  });
  it("desktop only keeps the backend, its services and its data", () => {
    const p = preview();
    const plan = planOf(p, { removeBackend: false, removeDesktopData: true, removeBackendData: true });
    expect(plan.services).toEqual([]);
    expect(plan.remove.map((x) => x.kind)).toEqual(["desktopInstall"]);
    expect(plan.bytes).toBe(1200); // desktop + desktop data; backend data not with the backend kept
    expect(selectionOf(p, { removeBackend: false, removeDesktopData: true, removeBackendData: true })).toEqual({ previewId: "p1", removeBackend: false, removeDesktopData: true, removeBackendData: false });
  });
  it("a backend the desktop may not remove leaves only the desktop", () => {
    const p = preview({ issues: [{ code: "backendUnavailable", area: "backend", blocking: false }], defaults: { removeBackend: true, removeDesktopData: false, removeBackendData: false } });
    expect(backendRemovable(p)).toBe(false);
    expect(initialChoice(p).removeBackend).toBe(false);
    expect(selectionOf(p, { removeBackend: true, removeDesktopData: false, removeBackendData: true }).removeBackend).toBe(false);
  });
  it("a backend issue blocks only with the backend chosen", () => {
    const issues: UninstallIssue[] = [{ code: "serviceBusy", area: "backend", blocking: true }, { code: "notPortable", area: "desktop", blocking: false }];
    expect(blockingIssues(issues, { removeBackend: true, removeDesktopData: false, removeBackendData: false })).toHaveLength(1);
    expect(blockingIssues(issues, { removeBackend: false, removeDesktopData: false, removeBackendData: false })).toHaveLength(0);
  });
  it("words known codes and shows unknown ones raw; sizes; availability; the start flag", () => {
    expect(issueWords(t, { code: "permissionDenied", area: "desktop", blocking: true })).toBe("uninstall.issue.permissionDenied");
    expect(issueWords(t, { code: "future_code" as UninstallIssue["code"], area: "desktop", blocking: true })).toBe("uninstall.issue.other(future_code)");
    expect(sizeText(null)).toBeNull();
    expect(sizeText(512)).toBe("512 B");
    expect(sizeText(412_000_000)).toBe("393 MB");
    expect(uninstallAvailability({ platform: "darwin", uninstall: {} })).toBe("unsupported");
    expect(uninstallAvailability({ platform: "win32" })).toBe("missing");
    expect(uninstallAvailability({ platform: "linux", uninstall: {} })).toBe("ok");
    expect(uninstallRequested("?uninstall=1")).toBe(true);
    expect(uninstallRequested("?theme=dark")).toBe(false);
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement;
const button = (key: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === key);
const box = (key: string) => [...host.querySelectorAll("label")].find((l) => l.textContent?.includes(key))!.querySelector("input")!;
async function press(key: string) { await act(async () => { button(key)!.click(); }); await act(async () => {}); }
async function mount() { openUninstallDialog(); await act(async () => root.render(h(UninstallDialog))); await act(async () => {}); }
beforeEach(() => {
  env.platform = "win32";
  env.preview.mockReset().mockResolvedValue(preview());
  env.execute.mockReset().mockResolvedValue({ status: "scheduled", receiptPath: "/home/u/.local/state/cutex-uninstall/r.json" } satisfies UninstallResult);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); closeUninstallDialog(); });

describe("uninstall dialog", () => {
  const path = "D:\\Shared data\\实际目录";
  const retainedData = { path, reason: "outsideRemovalScope", detail: "Wait for the receipt and verify the path." };
  const protectedIssue = { code: "protectedPathOverlap", area: "backend", blocking: false, detail: "Linked data is protected.", path } as const;
  function protectedPreview(issue: UninstallIssue, notice?: UninstallPreview["retainedData"]) {
    const paths = preview().paths.filter(row => row.kind !== "backendData");
    paths.push({ kind: "backendData", path, disposition: "keep", bytes: null });
    return preview({ issues: [issue], paths, retainedData: notice });
  }

  it("shows the retained path once beside its explanation, again at confirmation and on scheduling", async () => {
    env.preview.mockResolvedValue(protectedPreview(protectedIssue, retainedData));
    env.execute.mockResolvedValue({ status: "scheduled", receiptPath: "/fixture/receipt.json", retainedData } satisfies UninstallResult);
    await mount();
    const row = host.querySelector('[data-uninstall-issue="protectedPathOverlap"]')!;
    expect(row.textContent).toContain(protectedIssue.detail);
    expect(row.textContent).toContain(path);
    expect(row.textContent).toContain(retainedData.detail);
    expect(host.textContent!.split(path)).toHaveLength(2);
    expect(host.textContent).not.toContain("uninstall.data.backendHint");
    expect(env.execute).not.toHaveBeenCalled();
    await press("uninstall.next");
    expect(host.querySelector("[data-uninstall-confirm]")?.textContent).toContain(path);
    await press("uninstall.confirm");
    expect(env.execute).toHaveBeenCalledWith({ previewId: "p1", removeBackend: true, removeDesktopData: false, removeBackendData: false });
    expect(host.querySelector("[data-uninstall-retained]")?.textContent).toContain(retainedData.detail);
    expect(host.querySelector("[data-uninstall-receipt]")?.textContent).toBe("/fixture/receipt.json");
  });

  it.each(["detail", "path", "both"])("reads the protected path from %s without a retainedData notice", async source => {
    env.preview.mockResolvedValue(protectedPreview({
      ...protectedIssue, path: source === "detail" ? undefined : path, detail: source === "path" ? protectedIssue.detail : path,
    }));
    await mount();
    expect(host.querySelector("[data-uninstall-issue]")?.textContent).toContain(path);
    expect(host.textContent!.split(path)).toHaveLength(2);
    expect(host.querySelector("[data-uninstall-retained]")).toBeNull();
  });

  it("shows a standalone retention notice without inventing a blocking issue or repeating the kept row", async () => {
    const data = protectedPreview(protectedIssue, retainedData);
    env.preview.mockResolvedValue({ ...data, issues: [] });
    await mount();
    expect(host.querySelector("[data-uninstall-retained]")?.textContent).toContain("uninstall.retainedData");
    expect(host.textContent!.split(path)).toHaveLength(2);
    expect(host.querySelector("[data-uninstall-issue]")).toBeNull();
    expect(button("uninstall.next")!.disabled).toBe(false);
  });

  it.each(["blocked", "failed"] as const)("shows apply-only retention guidance on %s", async status => {
    env.execute.mockResolvedValue({ status, issues: [{ ...protectedIssue, blocking: true }], retainedData } satisfies UninstallResult);
    await mount();
    await press("uninstall.next");
    await press("uninstall.confirm");
    expect(host.querySelector("[data-uninstall-retained]")?.textContent).toContain(retainedData.detail);
    expect(host.textContent!.split(path)).toHaveLength(2);
    expect(host.textContent).toContain(protectedIssue.detail);
  });

  it("shows what stops, what is deleted with sizes, the data unticked and what is kept", async () => {
    await mount();
    const text = host.textContent!;
    expect(text).toContain("cutex.service");
    expect(text).toContain("/opt/cutex");
    expect(box("uninstall.data.desktop").checked).toBe(false);
    expect(box("uninstall.data.backend").checked).toBe(false);
    expect(text).toContain("uninstall.keep.remote");
    expect(text).toContain("/home/u/src/app");
    expect(env.execute).not.toHaveBeenCalled();
  });
  it("one confirmation, then sends the selection and shows the receipt", async () => {
    await mount();
    await press("uninstall.next");
    expect(host.querySelector("[data-uninstall-confirm]")).not.toBeNull();
    expect(host.querySelector("[data-uninstall-data-warning]")).toBeNull();
    expect(env.execute).not.toHaveBeenCalled();
    await press("uninstall.confirm");
    expect(env.execute).toHaveBeenCalledWith({ previewId: "p1", removeBackend: true, removeDesktopData: false, removeBackendData: false });
    expect(host.querySelector("[data-uninstall-result=scheduled]")!.textContent).toContain("uninstall.result.exiting");
    expect(host.querySelector("[data-uninstall-receipt]")!.textContent).toBe("/home/u/.local/state/cutex-uninstall/r.json");
  });
  it("ticked personal data gets its own warning and button", async () => {
    await mount();
    await act(async () => { box("uninstall.data.backend").click(); });
    await press("uninstall.next");
    expect(host.querySelector("[data-uninstall-data-warning]")!.textContent).toContain("uninstall.data.backendName");
    await press("uninstall.confirmWithData");
    expect(env.execute).toHaveBeenCalledWith({ previewId: "p1", removeBackend: true, removeDesktopData: false, removeBackendData: true });
  });
  it("explains competing roots and only sends a desktop-only selection", async () => {
    const issue = { code: "backendUnavailable", area: "backend", blocking: false } as const;
    expect(issueWords(t, issue)).toBe("uninstall.issue.backendUnavailable");
    env.preview.mockResolvedValue(preview({ issues: [{ ...issue, reason: "backendRootConflict", detail: "generic fallback" }] }));
    await mount();
    expect(host.querySelector('[data-uninstall-issue="backendUnavailable"]')?.textContent).toContain("uninstall.issue.backendRootConflict");
    expect(host.textContent).not.toContain("generic fallback");
    expect(host.textContent).not.toContain("uninstall.scope.backendMissing");
    expect(box("uninstall.scope.all").disabled).toBe(true);
    expect(box("uninstall.scope.desktop").checked).toBe(true);
    expect(box("uninstall.data.backend").disabled).toBe(true);
    expect(env.execute).not.toHaveBeenCalled();
    await press("uninstall.next");
    await press("uninstall.confirm");
    expect(env.execute).toHaveBeenCalledWith({ previewId: "p1", removeBackend: false, removeDesktopData: false, removeBackendData: false });
  });
  it("a blocking backend issue disables 卸载… with the reason and offers 只卸载桌面", async () => {
    env.preview.mockResolvedValue(preview({ issues: [{ code: "serviceBusy", area: "backend", blocking: true }] }));
    await mount();
    expect(button("uninstall.next")!.disabled).toBe(true);
    expect(button("uninstall.next")!.parentElement!.getAttribute("data-tip")).toBe("uninstall.blockedReason(uninstall.issue.serviceBusy)");
    await press("uninstall.desktopOnlyAction");
    expect(button("uninstall.next")!.disabled).toBe(false);
    expect(box("uninstall.data.backend").disabled).toBe(true);
  });
  it("a failed desktop cleaner after the backend was scheduled shows both receipts, each named", async () => {
    env.execute.mockResolvedValue({ status: "failed", issues: [{ code: "cleanupLaunchFailed", area: "desktop", blocking: true }], receiptPath: "/s/desktop.json", backendReceiptPath: "/s/backend.json" } as UninstallResult);
    await mount();
    await press("uninstall.next");
    await press("uninstall.confirm");
    expect(host.querySelector("[data-uninstall-backend-continues]")!.textContent).toBe("uninstall.result.backendContinues");
    const rows = [...host.querySelectorAll("[data-uninstall-receipt]")].map((el) => [el.previousElementSibling!.textContent, el.textContent]);
    expect(rows).toEqual([["uninstall.result.backendReceipt", "/s/backend.json"], ["uninstall.result.desktopReceipt", "/s/desktop.json"]]);
    expect([...host.querySelectorAll("[data-uninstall-receipt]")].every((el) => el.nextElementSibling?.textContent === "uninstall.result.copy")).toBe(true);
  });
  it("a refused execute shows the code's words, an unknown code as is, and checks again", async () => {
    env.execute.mockResolvedValue({ status: "failed", issues: [{ code: "cleanup_quota_exceeded", area: "desktop", blocking: true }] });
    await mount();
    await press("uninstall.next");
    await press("uninstall.confirm");
    expect(host.textContent).toContain("uninstall.issue.other(cleanup_quota_exceeded)");
    expect(issueWords((k) => k, { code: "backendCleanupPending" as UninstallIssue["code"], area: "desktop", blocking: true })).toBe("uninstall.issue.backendCleanupPending");
    expect(issueWords((k) => k, { code: "backendCleanupFailed" as UninstallIssue["code"], area: "desktop", blocking: true })).toBe("uninstall.issue.backendCleanupFailed");
    await press("uninstall.recheck");
    expect(env.preview).toHaveBeenCalledTimes(2);
  });
});
