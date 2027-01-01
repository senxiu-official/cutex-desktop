// @vitest-environment jsdom
// A publish past the artifact store's limit (owner 2026-12-23; astra-review P1): cutex answers `507
// artifact_quota_exceeded` (Insufficient Storage). The main process returns it as a refusal — not a thrown error, which
// would lose the code over IPC — so the publish form says 成果库已满 in this language (no internal setting name) with
// 调整成果库上限 for the form's host. Other 5xx still throw. The real error class and body shape go through the real
// DaemonService; its answer drives the real form.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ request: vi.fn(), opened: [] as unknown[][], publish: null as null | ((req: unknown) => Promise<unknown>) }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {}, app: { getPath: () => "", isPackaged: false } }));
vi.mock("@cutex-desktop/cutex-client", async (original) => ({
  ...(await original<typeof import("@cutex-desktop/cutex-client")>()),
  CutexClient: class {
    constructor(public endpoint: unknown, public options: unknown) {}
    dispose = vi.fn();
    host = vi.fn(async () => ({ hostId: "h" }));
    sessions = vi.fn(async () => ({ sessions: [], management: null }));
    projects = vi.fn(async () => ({ projects: [] }));
    project = vi.fn();
    hostSessions = vi.fn(async () => ({ data: [], nextCursor: null }));
    capabilities = vi.fn(async () => ({ featureList: [], userAccess: { isOwner: true } }));
    cutex = vi.fn();
    operatorAction = vi.fn();
    request = f.request;
  },
  EventFeed: class { constructor(public client: unknown, public handlers: unknown, public options: unknown) {} start = vi.fn(); stop = vi.fn(); reconnectNow = vi.fn(); },
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => {
  const actual = await original<typeof import("../src/renderer/src/i18n")>();
  return { ...actual, useI18n: () => ({ t: actual.translate, locale: "en" }) };
});
vi.mock("../src/renderer/src/modules/app", async (original) => {
  const actual = await original<typeof import("../src/renderer/src/modules/app")>();
  return { ...actual, services: { ...actual.services, daemonFor: () => ({ artifactStorePublish: (req: unknown) => f.publish!(req) }), ui: { ...actual.services.ui, notice: vi.fn() } } };
});
vi.mock("../src/renderer/src/lib/storageLinks", async (original) => ({
  ...(await original<typeof import("../src/renderer/src/lib/storageLinks")>()),
  openStorageAt: (...args: unknown[]) => f.opened.push(args),
}));

import { CutexApiError } from "@cutex-desktop/cutex-client";
import { DaemonService } from "../src/main/daemon";
import { artifactPublishRefusalOf } from "../src/main/daemonResponses";
import { PublishForm } from "../src/renderer/src/modules/artifacts/Library";
import { translate } from "../src/renderer/src/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// cutex management API error body (src/management/v2/artifact_store.rs: 507 artifact_quota_exceeded).
const FULL = () => CutexApiError.fromBody(507, { error: { code: "artifact_quota_exceeded", message: "artifact store quota exceeded (10.6 of 10.0 GiB)", retryable: false } });
const settle = async () => { for (let n = 0; n < 20; n++) await Promise.resolve(); };

let service: DaemonService;
beforeEach(async () => {
  f.request.mockReset();
  f.opened.length = 0;
  service = new DaemonService(() => {});
  service.useEndpoint({ baseUrl: "http://test.invalid", token: "token" }, { remote: true });
  await settle();
});
afterEach(() => service.stop());

describe("main: a full store is a refusal, other server errors still throw", () => {
  it("507 artifact_quota_exceeded → { ok: false, error: { code } }", async () => {
    f.request.mockRejectedValue(FULL());
    const r = await service.artifactStorePublish({ requestId: "r1", project: "p", path: "report.md" });
    expect(r).toEqual({ ok: false, error: { code: "artifact_quota_exceeded", message: "artifact store quota exceeded (10.6 of 10.0 GiB)" } });
  });

  it("a 4xx refusal is unchanged; 503 and a 507 with another code throw", async () => {
    f.request.mockRejectedValueOnce(CutexApiError.fromBody(409, { error: { code: "artifact_name_conflict", message: "taken" } }));
    expect(await service.artifactStorePublish({ requestId: "r2", project: "p", path: "a.md" })).toMatchObject({ ok: false, error: { code: "artifact_name_conflict" } });
    f.request.mockRejectedValueOnce(CutexApiError.fromBody(503, { error: { code: "service_unavailable", message: "busy" } }));
    await expect(service.artifactStorePublish({ requestId: "r3", project: "p", path: "a.md" })).rejects.toThrow(/service_unavailable/);
    expect(artifactPublishRefusalOf(CutexApiError.fromBody(507, { error: { code: "disk_full", message: "x" } }))).toBeNull();
  });
});

describe("form: the main process's answer to a full store", () => {
  it("says 成果库已满 in this language and offers 调整成果库上限 for the form's host", async () => {
    f.request.mockRejectedValue(FULL());
    f.publish = (req) => service.artifactStorePublish(req as never);
    const div = document.createElement("div");
    document.body.append(div);
    const root = createRoot(div);
    await act(async () => root.render(h(PublishForm, { hostId: "remote", scope: { kind: "project", id: "p" }, open: vi.fn() as never, onDone: vi.fn(), audience: false })));
    const input = div.querySelector<HTMLInputElement>("input")!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { set.call(input, "reports/weekly.md"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => { div.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await act(async () => { await settle(); });
    expect(div.textContent).toContain(translate("artifacts.err.artifact_quota_exceeded"));
    expect(div.textContent).not.toMatch(/quotaBytes|artifact_quota_exceeded/);
    const adjust = div.querySelector<HTMLButtonElement>("[data-artifact-quota-adjust]")!;
    expect(adjust.textContent).toBe(translate("artifactsQuota.adjust"));
    await act(async () => adjust.click());
    expect(f.opened).toEqual([["storage-artifacts", "remote"]]);
    act(() => root.unmount());
    div.remove();
  });
});
