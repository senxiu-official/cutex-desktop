// @vitest-environment jsdom
// Review P1-7 083af0269 P2: when the account's model list cannot be read, 批量换模型 says so — the target picker and the
// 应用 reason — and offers a retry; it never concludes 「这个账号没有别的模型」 from a failed read. The real chooseSource
// with the request rejected, against the control where the read succeeds with only the current model.
import { createElement as h } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ profileModels: vi.fn(), listModels: vi.fn(async () => []), updateThreadSettings: vi.fn(async () => {}), sessionAction: vi.fn(async () => ({})) }));
const SOURCE = { key: "openai\ngpt-6.1", model: "gpt-6.1", profile: "openai", count: 1 };
vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/store", async (original) => ({
  ...(await original<object>()), hostApi: () => api, sidebarOf: () => null,
  useApp: Object.assign((select: (s: object) => unknown) => select({}), { getState: () => ({ noteSettingsResult: () => {} }) }),
}));
vi.mock("../src/renderer/src/lib/batchModel", async (original) => ({ ...(await original<object>()), scopeAgents: () => [], batchSources: () => [SOURCE] }));
vi.mock("../src/renderer/src/lib/ownerContext", () => ({ useOwnerWindow: () => window }));

const { chooseSource, openBatchModel, closeBatchModel } = await import("../src/renderer/src/lib/batchModel");
const { BatchModelDialog } = await import("../src/renderer/src/components/BatchModelDialog");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  vi.clearAllMocks();
  openBatchModel({ hostId: "local", label: "All" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(h(BatchModelDialog)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  closeBatchModel();
});

const apply = () => host.querySelector<HTMLButtonElement>("[data-testid=batch-model-apply]")!;
const targetText = () => host.querySelector("[data-testid=batch-model-target]")?.textContent ?? "";
const retry = () => host.querySelector<HTMLButtonElement>("[data-testid=batch-model-catalog-retry]");

describe("批量换模型: the model list could not be read", () => {
  it("says the read failed (picker, 应用 reason, line), offers a retry, and applies nothing", async () => {
    api.profileModels.mockRejectedValueOnce(new Error("timeout"));
    await act(async () => chooseSource(SOURCE, []));
    expect(apply().getAttribute("aria-disabled")).toBe("true");
    expect(apply().getAttribute("data-tip")).toBe("batchModel.catalogUnreadRetry");
    expect(apply().getAttribute("aria-description")).toBe("batchModel.catalogUnreadRetry");
    expect(targetText()).toContain("batchModel.catalogUnread");
    expect(targetText()).not.toContain("batchModel.noTargets");
    expect(host.querySelector("[data-batch-catalog-failed]")?.textContent).toContain("batchModel.catalogFailed");
    // The list body agrees (it said 「先选当前模型和新模型」 with the source already chosen).
    expect(host.querySelector("[data-batch-list-empty]")?.textContent).toBe("batchModel.catalogUnreadRetry");
    await act(async () => apply().click());
    expect(api.updateThreadSettings).not.toHaveBeenCalled();
    expect(api.sessionAction).not.toHaveBeenCalled();

    // Retry reads again (choosing the same source would not); this time the account really has only the current model.
    api.profileModels.mockResolvedValueOnce({ models: [{ id: "gpt-6.1", supportedReasoningEfforts: [] }] });
    await act(async () => retry()!.click());
    expect(api.profileModels).toHaveBeenCalledTimes(2);
    expect(retry()).toBeNull();
    expect(apply().getAttribute("data-tip")).toBe("batchModel.noTargets");
  });

  it("control: a read that succeeds with only the current model says there is no other model", async () => {
    api.profileModels.mockResolvedValueOnce({ models: [{ id: "gpt-6.1", supportedReasoningEfforts: [] }] });
    await act(async () => chooseSource(SOURCE, []));
    expect(apply().getAttribute("data-tip")).toBe("batchModel.noTargets");
    expect(targetText()).toContain("batchModel.noTargets");
    expect(host.querySelector("[data-batch-list-empty]")?.textContent).toBe("batchModel.pickFirst");
    expect(retry()).toBeNull();
  });
});

// Review 6f641f42f P3: a read that fails after the source was cleared, or after the dialog closed and opened again, shows
// no error and no 重试 (there is no source to read again).
describe("批量换模型: a late failure with no source chosen", () => {
  const deferred = () => {
    let reject!: (e: Error) => void;
    const promise = new Promise((_, r) => { reject = r; });
    return { promise, reject };
  };
  it.each([
    ["the source cleared", async () => { await act(async () => chooseSource(null, [])); }],
    ["the dialog closed and opened again", async () => { await act(async () => { closeBatchModel(); openBatchModel({ hostId: "local", label: "All" }); }); }],
  ])("%s", async (_case, leave) => {
    api.profileModels.mockRejectedValueOnce(new Error("timeout"));
    await act(async () => chooseSource(SOURCE, []));
    const late = deferred();
    api.profileModels.mockReturnValueOnce(late.promise);
    await act(async () => retry()!.click());
    await leave();
    await act(async () => { late.reject(new Error("late")); await Promise.resolve(); });
    expect(host.querySelector("[data-batch-catalog-failed]")).toBeNull();
    expect(retry()).toBeNull();
    expect(apply().getAttribute("data-tip")).not.toBe("batchModel.catalogUnreadRetry");
    expect(api.profileModels).toHaveBeenCalledTimes(2);
  });
});
