// @vitest-environment jsdom
// UI audit P1-8 (docs/ui/item-with-actions.md rule 4, button.md): a card whose host's data is an older copy (RFC §8.5)
// says 「主机未连接」 in its head and on 拒绝 / 批准 (ReasonButton) instead of greying the whole card without a word;
// the actions sit in the shared small size with the recommended one last.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { ApprovalRecord } from "../src/shared/ipc";

const fx = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../src/renderer/src/i18n", async () => {
  const { en } = await import("../src/renderer/src/modules/approvals/i18n.en");
  const deletionReason = "approvals.reason.personal_assistant_permanent_delete";
  const memoTitle = "approvals.title.paDelete.memo";
  const memoId = "approvals.field.memoId";
  return { useI18n: () => ({
    t: (key: string, params?: { target: string }) => {
      if (key === memoTitle) return en[memoTitle].replace("{target}", params?.target ?? "");
      if (key === deletionReason || key === memoId) return en[key];
      return key;
    },
    locale: "en",
  }) };
});
vi.mock("../src/renderer/src/store", () => ({ useApp: (sel: (s: unknown) => unknown) => sel({ openPage() {} }), featuresOf: () => new Set() }));
vi.mock("../src/renderer/src/lib/approvalDecision", () => ({ sendApprovalDecision: fx.send }));
vi.mock("../src/renderer/src/components/Parties", () => ({ ProjectRef: () => null, Who: ({ name }: { name: string | null }) => h("span", null, name) }));

let PendingCard: typeof import("../src/renderer/src/modules/approvals/PendingApprovalCard").PendingCard;
beforeAll(async () => { ({ PendingCard } = await import("../src/renderer/src/modules/approvals/PendingApprovalCard")); }, 60_000);

const record: ApprovalRecord = { approvalId: "ap-1", kind: "managed_service", reason: "test", details: null, requesterCutexSessionId: "agent", requesterName: "Kai", requestSha256: "x", createdAt: "2026-12-18T00:00:00Z", summary: "Run the docs server", state: "pending" } as ApprovalRecord;
const look = { id: "remote", label: "Remote", color: "#4a90d9", indicator: { status: "offline" } } as never;
let el: HTMLDivElement; let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fx.send.mockReset().mockResolvedValue({ ok: true });
  el = document.body.appendChild(document.createElement("div")); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); });
const render = (stale: boolean, approval = record) => act(async () => root.render(h(PendingCard, { record: approval, origin: { hostId: "remote", sidebar: null, look, mark: true, stale } })));
const decision = (name: string) => el.querySelector<HTMLButtonElement>(`[data-approval-decision=${name}]`)!;

it("a stale host: the head says so, the card is not faded, each action says why and does nothing", async () => {
  await render(true);
  const card = el.querySelector("[data-approval-card]")!;
  expect(card.className).not.toMatch(/opacity-/);
  expect(card.querySelector("[data-card-head] [data-card-stale]")!.textContent).toContain("approvals.stale");
  for (const name of ["deny", "approve"]) {
    expect(decision(name).getAttribute("data-disabled-reason")).toBe("approvals.staleReason");
    await act(async () => decision(name).click());
  }
  expect(fx.send).not.toHaveBeenCalled();
});

it("a connected host: no stale tag, 批准 is the small primary button after 拒绝, and it decides", async () => {
  await render(false);
  expect(el.querySelector("[data-card-stale]")).toBeNull();
  const buttons = [...decision("approve").parentElement!.querySelectorAll("button")];
  expect(buttons.indexOf(decision("approve"))).toBeGreaterThan(buttons.indexOf(decision("deny")));
  expect(decision("approve").className).toContain("h-6");
  expect(decision("approve").className).toContain("bg-accent");
  await act(async () => decision("approve").click());
  expect(fx.send).toHaveBeenCalledWith("remote", "ap-1", "approve", "", undefined);
});

it("permanent PA deletion uses the same host approval with a destructive label", async () => {
  const approval = {
    ...record,
    kind: "personal_assistant_permanent_delete",
    risk: "high" as const,
    details: { operation: "memo", targetId: "memo-1", expectedRevision: 3, assistantId: "pa-1", actionId: "internal-action-id" },
  };
  await render(false, approval);
  expect(decision("approve").textContent).toBe("approvals.approve.paDelete");
  expect(decision("approve").className).toContain("bg-danger-solid");
  expect(decision("approve").getAttribute("data-tip")).toBe("approvals.retryHint");
  expect(el.textContent).toContain("Approval allows the original assistant to permanently delete this item when it retries.");
  expect(el.textContent).not.toContain("internal-action-id");
  await act(async () => decision("approve").click());
  expect(fx.send).toHaveBeenCalledExactlyOnceWith("remote", "ap-1", "approve", "", undefined);
});

it("distinguishes same-title memo deletions by ID and keeps the legacy ID in the heading", async () => {
  const memo = { ...record, kind: "personal_assistant_permanent_delete", summary: "Permanently delete memo pin-a" };
  for (const id of ["pin-a", "pin-b"]) {
    await render(false, { ...memo, details: { operation: "memo", targetId: id, targetTitle: "Hand-off reminder" } });
    expect(el.querySelector("[data-approval-title]")?.textContent).toBe("Permanently delete memo Hand-off reminder");
    expect(el.querySelector("dl dt")?.textContent).toBe("Memo ID");
    expect(el.querySelector("dl dd")?.textContent).toBe(id);
  }
  await render(false, { ...memo, details: { operation: "memo", targetId: "pin-a" } });
  expect(el.querySelector("[data-approval-title]")?.textContent).toBe("Permanently delete memo pin-a");
  expect(el.querySelector("dl")).toBeNull();
});
