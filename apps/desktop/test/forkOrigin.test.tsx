// @vitest-environment jsdom
// 分叉自 X and 取消分叉提醒 (owner 2026-12-17; cutex r338 session-fork-reminder, components/ForkOrigin, lib/forkReminder):
// only what the host says, to the owner's connection (nothing kept on this device; a host before r338: nothing drawn).
// The source by name and avatar (a click opens it), an archived / hidden source by its id only; the owner dismisses
// without a confirmation (a toast with 撤销), sees 「已取消分叉提醒」 and can turn it back on; each write has its own
// action id. A host reset or an access change drops what was read; a read / chat device token cannot write; a write's
// refusal stays with its own agent and an undo's refusal is said in a toast naming that agent.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Access = { isOwner: boolean; pending: boolean; userId: string | null; name: string | null; grant: null; scope?: "read" | "chat" | "full"; token?: null };
// The root credential: the host reports its device scope as full (token null).
const OWNER: Access = { isOwner: true, pending: false, userId: "owner", name: null, grant: null, token: null };

const fx = vi.hoisted(() => ({
  features: new Set<string>(),
  active: [] as { cutexSessionId: string; displayName: string }[],
  access: {} as Record<string, unknown>,
  known: true,
  accessListeners: [] as (() => void)[],
  views: {} as Record<string, unknown>,
  /** Replies held back by the test: resolved by hand (a late answer). */
  hold: null as null | { resolve: (v: unknown) => void }[],
  putReply: null as null | ((sessionId: string, body: { actionId: string; reminderDismissed: boolean }) => Promise<unknown>),
  puts: [] as { sessionId: string; body: { actionId: string; reminderDismissed: boolean } }[],
  gets: [] as string[],
  opened: [] as unknown[],
  toasts: [] as { text: string; undo?: () => void }[],
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k}${JSON.stringify(v)}` : k), locale: "en" }),
  translate: (k: string, v?: Record<string, unknown>) => (v ? `${k}${JSON.stringify(v)}` : k),
}));
vi.mock("../src/renderer/src/store", async (original) => ({ ...(await original<object>()), featuresOf: () => fx.features, sidebarOf: () => ({ active: fx.active }) }));
vi.mock("../src/renderer/src/lib/hostAccess", async (original) => ({
  ...(await original<object>()),
  useHostAccess: (hostId: string) => ({ ...(fx.access[hostId] as object), known: fx.known }),
  hostAccessNow: (hostId: string) => fx.access[hostId] ?? { isOwner: true, pending: false, userId: "owner", name: null, grant: null },
  hostAccessRead: (hostId: string) => fx.access[hostId] ?? null,
  hostAccessStore: { get: () => fx.access, subscribe: (l: () => void) => (fx.accessListeners.push(l), () => {}) },
}));
vi.mock("../src/renderer/src/lib/agentAvatar", async (original) => ({ ...(await original<object>()), useAgentAvatar: () => null }));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: (text: string, undo?: () => void) => void fx.toasts.push({ text, undo }) }));
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  openHostAgent: (...a: unknown[]) => (fx.opened.push(a), Promise.resolve()),
  hostApi: () => ({
    forkReminder: async (sessionId: string) => {
      fx.gets.push(sessionId);
      if (fx.hold) return new Promise((resolve) => fx.hold!.push({ resolve }));
      return fx.views[sessionId];
    },
    setForkReminder: async (sessionId: string, body: { actionId: string; reminderDismissed: boolean }) => {
      fx.puts.push({ sessionId, body });
      if (fx.putReply) return fx.putReply(sessionId, body);
      return { reminderDismissed: body.reminderDismissed, updatedAt: "2026-12-17T01:00:00Z", updatedBy: "owner" };
    },
  }),
}));

const { ForkOrigin } = await import("../src/renderer/src/components/ForkOrigin");
const fr = await import("../src/renderer/src/lib/forkReminder");
const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
const { SESSION_FORK_REMINDER_FEATURE, asForkReminderView } = await import("../src/shared/forkReminder");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { forkOriginShown, useForkReminders, ForkReminderReceiptError } = fr;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = "cutex.0b8c3a2e-1d4f-4e5a-9b6c-7d8e9f0a1b2c";
const fork = (over: Record<string, unknown> = {}) => ({ isFork: true, sourceSessionId: SRC, sourceName: "Eva", reminderDismissed: false, updatedAt: null, updatedBy: null, ...over });

let root: Root;
let node: HTMLDivElement;
const $ = (sel: string) => node.querySelector<HTMLElement>(sel);
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const show = async (sessionId = "mika") => {
  act(() => root.render(h(ForkOrigin, { hostId: "local", sessionId })));
  await settle();
};
const setAccess = async (next: Access) => {
  fx.access = { local: next };
  await act(async () => fx.accessListeners.forEach((l) => l()));
  await settle();
};
const failWith = (message: string) => async () => { throw new Error(message); };

beforeEach(() => {
  localStorage.clear();
  // Like the real store: a change of the access map is announced.
  fx.access = { local: OWNER };
  fx.accessListeners.forEach((l) => l());
  useForkReminders.setState({ byKey: {}, busy: {}, error: {}, gen: {} });
  fx.features = new Set([SESSION_FORK_REMINDER_FEATURE]);
  fx.active = [{ cutexSessionId: SRC, displayName: "Eva" }, { cutexSessionId: "mika", displayName: "Mika" }, { cutexSessionId: "lead", displayName: "Lead" }];
  fx.known = true;
  fx.views = { mika: fork(), lead: fork() };
  fx.hold = null;
  fx.putReply = null;
  fx.puts = [];
  fx.gets = [];
  fx.opened = [];
  fx.toasts = [];
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(() => {
  act(() => root.unmount());
  node.remove();
});

describe("what the page shows: only the host's answer", () => {
  it("the view: a fork with its source; not a fork: nothing; unsupported or not ready: nothing (no local fallback)", () => {
    const ready = (v: unknown) => ({ state: "ready" as const, view: asForkReminderView(v)! });
    expect(forkOriginShown(true, ready(fork()))).toEqual({ source: SRC, dismissed: false });
    expect(forkOriginShown(true, ready(fork({ sourceSessionId: null })))).toEqual({ source: null, dismissed: false });
    expect(forkOriginShown(true, ready({ ...fork(), isFork: false, sourceSessionId: null }))).toBeNull();
    expect(forkOriginShown(true, { state: "loading" })).toBeNull();
    expect(forkOriginShown(false, ready(fork()))).toBeNull();
    expect(forkOriginShown(false, null)).toBeNull();
    expect(asForkReminderView({ isFork: "yes" })).toBeNull();
    expect(asForkReminderView({ isFork: true })).toBeNull();
    expect(asForkReminderView(fork({ remainingCount: -1 }))).toBeNull();
  });

  it("nothing about forks is kept on this device", () => {
    expect(Object.keys(fr).filter((k) => /local|record/i.test(k))).toEqual([]);
  });

  it("a visible source: its name, a click opens it", async () => {
    await show();
    expect($("[data-fork-origin]")?.getAttribute("data-fork-origin")).toBe(SRC);
    expect($("[data-fork-origin-agent]")?.textContent).toContain("Eva");
    act(() => $("[data-fork-origin-agent]")!.click());
    expect(fx.opened).toEqual([["local", SRC]]);
  });

  it("an archived or hidden source: its id only, no link; no source kept: says so", async () => {
    fx.active = [];
    await show();
    expect($("[data-fork-origin-agent]")).toBeNull();
    expect($("[data-fork-origin-id]")?.textContent).toBe(`${SRC.slice(0, 14)}…`);
    fx.views.lead = fork({ sourceSessionId: null });
    await show("lead");
    expect($("[data-fork-origin-unknown]")?.textContent).toBe("forkOrigin.unknownSource");
  });

  it("not a fork: nothing drawn (no empty frame)", async () => {
    fx.views.mika = { isFork: false, sourceSessionId: null, sourceName: null, reminderDismissed: false, updatedAt: null, updatedBy: null };
    await show();
    expect(node.innerHTML).toBe("");
  });

  it("a host before r338: nothing at all, and the host is not asked", async () => {
    fx.features = new Set();
    await show();
    expect(node.innerHTML).toBe("");
    expect(fx.gets).toEqual([]);
  });
});

describe("another user or a reset: nothing cached is shown", () => {
  it("another user's connection, or access not read yet: nothing shown and nothing asked", async () => {
    fx.access = { local: { ...OWNER, isOwner: false, userId: "guest" } };
    await show();
    expect(node.innerHTML).toBe("");
    fx.access = { local: OWNER };
    fx.known = false;
    await show("lead");
    expect(node.innerHTML).toBe("");
    expect(fx.gets).toEqual([]);
  });

  it("the owner's view is dropped once the connection becomes another user's (the id and state disappear)", async () => {
    await show();
    expect($("[data-fork-origin]")).not.toBeNull();
    await setAccess({ ...OWNER, isOwner: false, userId: "guest" });
    expect(node.innerHTML).toBe("");
    expect(useForkReminders.getState().byKey).toEqual({});
    expect(fx.gets).toEqual(["mika"]);
  });

  it("a host reset drops the view and the page reads it again", async () => {
    await show();
    act(() => fireHostReset("local"));
    expect(useForkReminders.getState().byKey).toEqual({ "local\nmika": { state: "loading" } });
    await settle();
    expect(fx.gets).toEqual(["mika", "mika"]);
    expect($("[data-fork-origin]")).not.toBeNull();
  });

  it("an answer still on its way when access changes is dropped", async () => {
    fx.hold = [];
    await show();
    const late = fx.hold[0]!;
    await setAccess({ ...OWNER, isOwner: false, userId: "guest" });
    await act(async () => late.resolve(fork()));
    await settle();
    expect(useForkReminders.getState().byKey).toEqual({});
    expect(node.innerHTML).toBe("");
  });
});

describe("取消分叉提醒", () => {
  it("reads the remaining count at dismissal, not the three notices seen on opening", async () => {
    fx.features.add("session-fork-options");
    fx.views.mika = fork({ remainingCount: 3, limitedReminderSupported: true });
    await show();
    expect($("[data-fork-reminder-remaining]")?.textContent).toContain('"n":3');
    fx.views.mika = fork({ remainingCount: 1, limitedReminderSupported: true });
    fx.putReply = async () => ({ reminderDismissed: true, remainingCount: null, limitedReminderSupported: true });
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    fx.views.mika = fork({ reminderDismissed: true, remainingCount: null, limitedReminderSupported: true });
    fx.putReply = async () => ({ reminderDismissed: false, remainingCount: 1 });
    await act(async () => fx.toasts[0]!.undo!());
    await settle();
    expect(fx.puts[1]?.body).toEqual({ actionId: expect.any(String), reminderPolicy: { mode: "firstN", limit: 1 } });
    expect($("[data-fork-reminder-remaining]")?.textContent).toContain('"n":1');
  });

  it.each([0, null])("refreshes an exhausted or cancelled reminder (%s) without reviving it", async remainingCount => {
    fx.features.add("session-fork-options");
    fx.views.mika = fork({ remainingCount: 1, limitedReminderSupported: true });
    await show();
    fx.views.mika = fork({ remainingCount, reminderDismissed: true, limitedReminderSupported: true });
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    expect(fx.puts).toHaveLength(0);
    expect(fx.toasts).toHaveLength(0);
    expect($("[data-fork-reminder-dismissed]")?.textContent).toContain(remainingCount === 0 ? "conversation.fork.complete" : "forkOrigin.dismissed");
  });

  it("locks the read and stops on read failure, then allows a retry", async () => {
    fx.features.add("session-fork-options");
    await show();
    fx.hold = [];
    await act(async () => {
      $("[data-fork-reminder-dismiss]")!.click();
      $("[data-fork-reminder-dismiss]")!.click();
    });
    expect(fx.hold).toHaveLength(1);
    expect(fr.forkReminderBusy(useForkReminders.getState(), "local", "mika")).toBe(true);
    await act(async () => fx.hold![0]!.resolve(Promise.reject(new Error("read failed"))));
    expect(fx.puts).toHaveLength(0);
    expect(fx.toasts).toHaveLength(0);
    expect($("[data-fork-reminder-error]")?.textContent).toContain("read failed");
    fx.hold = null;
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    expect(fx.puts).toHaveLength(1);
  });

  it("does not dismiss on a new host connection after a pending count read", async () => {
    fx.features.add("session-fork-options");
    await show();
    fx.hold = [];
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    const oldRead = fx.hold[0]!;
    fx.hold = null;
    await act(async () => fireHostReset("local"));
    await act(async () => oldRead.resolve(fork({ remainingCount: 1, limitedReminderSupported: true })));
    expect(fx.puts).toHaveLength(0);
    expect(fx.toasts).toHaveLength(0);
    expect(fr.forkReminderBusy(useForkReminders.getState(), "local", "mika")).toBe(false);
  });

  it.each(["read", "receipt", "undo"])("does not restore unsupported limits after capability loss at %s", async step => {
    fx.features.add("session-fork-options");
    fx.views.mika = fork({ remainingCount: 1, limitedReminderSupported: step !== "read" });
    await show();
    fx.putReply = async () => ({ reminderDismissed: true, remainingCount: null, limitedReminderSupported: step === "undo" });
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    if (step === "undo") {
      fx.views.mika = fork({ reminderDismissed: true, limitedReminderSupported: false });
      await act(async () => fx.toasts[0]!.undo!());
    }
    expect(fx.toasts.at(-1)).toEqual({ text: "conversation.fork.dismissedNoUndo", undo: undefined });
    expect(fx.puts).toHaveLength(1);
  });

  it("keeps legacy boolean undo even when a host without the feature sends a count", async () => {
    fx.views.mika = fork({ remainingCount: 2 });
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await act(async () => fx.toasts[0]!.undo!());
    expect(fx.gets).toEqual(["mika"]);
    expect(fx.puts[1]?.body).toEqual({ actionId: expect.any(String), reminderDismissed: false });
  });

  it("labels the restore action after the last notice", async () => {
    fx.features.add("session-fork-options");
    fx.views.mika = { ...fork({ reminderDismissed: true }), remainingCount: 0 };
    await show();
    expect($("[data-fork-reminder-dismissed]")?.textContent).toContain("conversation.fork.complete");
    expect($("[data-fork-reminder-restore]")?.textContent).toBe("conversation.fork.restore");
  });

  it("no confirmation: dismissed at once, a toast with 撤销, 「已取消」 with 重新开启; undo turns it back on", async () => {
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    expect(fx.puts.map((p) => p.body.reminderDismissed)).toEqual([true]);
    expect($("[data-fork-reminder-dismissed]")?.textContent).toContain("forkOrigin.dismissed");
    expect(fx.toasts.map((x) => x.text)).toEqual(["forkOrigin.dismissedToast"]);
    await act(async () => fx.toasts[0]!.undo!());
    await settle();
    expect(fx.puts.map((p) => p.body.reminderDismissed)).toEqual([true, false]);
    expect($("[data-fork-reminder-dismiss]")).not.toBeNull();
    // Each write has its own action id (the same id would replay the first receipt).
    expect(new Set(fx.puts.map((p) => p.body.actionId)).size).toBe(2);
  });

  it("重新开启 from the dismissed state", async () => {
    fx.views.mika = fork({ reminderDismissed: true });
    await show();
    await act(async () => $("[data-fork-reminder-restore]")!.click());
    await settle();
    expect(fx.puts.map((p) => [p.sessionId, p.body.reminderDismissed])).toEqual([["mika", false]]);
    expect($("[data-fork-reminder-dismiss]")).not.toBeNull();
  });

  it("disabled actions look disabled (no accent, no hover)", async () => {
    await show();
    const cls = $("[data-fork-reminder-dismiss]")!.className;
    expect(cls).toContain("aria-disabled:text-subtle");
    expect(cls).toContain("aria-disabled:hover:bg-transparent");
    expect(cls).toContain("aria-disabled:cursor-not-allowed");
  });

  for (const scope of ["read", "chat"] as const) {
    it(`the owner on a ${scope}-only device token: greyed with the reason, no PUT`, async () => {
      fx.access = { local: { ...OWNER, scope } };
      await show();
      const button = $("[data-fork-reminder-dismiss]")!;
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.outerHTML).toContain("forkOrigin.fullScope");
      await act(async () => button.click());
      await settle();
      expect(fx.puts).toEqual([]);
    });
  }

  it("the owner whose device scope the host does not report: unknown, greyed with why, no PUT", async () => {
    fx.access = { local: { isOwner: true, pending: false, userId: "owner", name: null, grant: null } };
    await show();
    const button = $("[data-fork-reminder-dismiss]")!;
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.outerHTML).toContain("forkOrigin.accessUnknown");
    await act(async () => button.click());
    await settle();
    expect(fx.puts).toEqual([]);
  });

  it("the owner with full scope can write", async () => {
    fx.access = { local: { ...OWNER, scope: "full" } };
    await show();
    expect($("[data-fork-reminder-dismiss]")!.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("the toast's 撤销 checks access again: after the device drops to read-only it sends nothing and says why, naming the agent", async () => {
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    fx.access = { local: { ...OWNER, scope: "read" } };
    await act(async () => fx.toasts[0]!.undo!());
    await settle();
    expect(fx.puts.map((p) => p.body.reminderDismissed)).toEqual([true]);
    expect(fx.toasts[1]!.text).toBe(`forkOrigin.undoFailed${JSON.stringify({ name: "Mika", reason: "forkOrigin.fullScope" })}`);
  });
});

describe("refusals stay with their agent", () => {
  it("an undo refused after moving to another agent: a toast naming the first agent; the other page shows no error", async () => {
    await show("mika");
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    await show("lead");
    fx.putReply = failWith("busy host");
    await act(async () => fx.toasts[0]!.undo!());
    await settle();
    expect(fx.toasts[1]!.text).toBe(`forkOrigin.undoFailed${JSON.stringify({ name: "Mika", reason: "busy host" })}`);
    expect($("[data-fork-reminder-error]")).toBeNull();
    await show("mika");
    expect($("[data-fork-reminder-error]")?.textContent).toContain("busy host");
  });

  it("a page's own refusal shows on that page only", async () => {
    fx.putReply = failWith("nope");
    await show("mika");
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    expect($("[data-fork-reminder-error]")?.textContent).toContain("nope");
    await show("lead");
    expect($("[data-fork-reminder-error]")).toBeNull();
  });

  it("an answer that is not a receipt: an error and the view is read again", async () => {
    await show();
    fx.putReply = async () => ({ ok: true });
    await expect(fr.setForkReminderDismissed("local", "mika", true)).rejects.toBeInstanceOf(ForkReminderReceiptError);
    await settle();
    expect(fx.gets).toEqual(["mika", "mika"]);
    expect(fr.forkReminderError(useForkReminders.getState(), "local", "mika")).toBe("no receipt");
  });
});

// Review of 549303306: a write or an undo belongs to the connection it started on (the host's generation, bumped on
// a reset or an access change); a read started before a write cannot cover that write's receipt.
describe("order: old operations and answers do nothing", () => {
  type Put = { actionId: string; reminderDismissed: boolean };
  const heldPuts: { body: Put; resolve: (v: unknown) => void }[] = [];
  const holdPuts = () => {
    heldPuts.length = 0;
    fx.putReply = (_s, body) => new Promise((resolve) => heldPuts.push({ body, resolve }));
  };
  const receipt = (body: Put) => ({ reminderDismissed: body.reminderDismissed, updatedAt: "2026-12-17T02:00:00Z", updatedBy: "owner" });
  const resetHost = async () => {
    fx.access = {};
    await act(async () => { fx.accessListeners.forEach((l) => l()); fireHostReset("local"); });
    await settle();
  };

  it("the toast's 撤销 after a host reset (access not read again yet): no PUT, the toast says the connection changed without naming the agent", async () => {
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    await resetHost();
    await act(async () => fx.toasts[0]!.undo!());
    await settle();
    expect(fx.puts.map((p) => p.body.reminderDismissed)).toEqual([true]);
    expect(fx.toasts[1]!.text).toBe("forkOrigin.undoStale");
  });

  it("a write answered after the connection became another user's: no state, no toast with 撤销", async () => {
    holdPuts();
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await setAccess({ ...OWNER, isOwner: false, userId: "guest" });
    await act(async () => heldPuts[0]!.resolve(receipt(heldPuts[0]!.body)));
    await settle();
    expect(fx.toasts).toEqual([]);
    expect(useForkReminders.getState().byKey).toEqual({});
    expect($("[data-fork-reminder-dismissed]")).toBeNull();
  });

  it("an empty receipt answered after the access changed: the host is not asked again", async () => {
    holdPuts();
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await setAccess({ ...OWNER, isOwner: false, userId: "guest" });
    await act(async () => heldPuts[0]!.resolve(null));
    await settle();
    expect(fx.gets).toEqual(["mika"]);
    expect(fr.forkReminderError(useForkReminders.getState(), "local", "mika")).toBeNull();
  });

  it("independent review: a sent undo that outlives its owner never notifies the next user", async () => {
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    holdPuts();
    await act(async () => fx.toasts[0]!.undo!());
    expect(fx.puts.map((p) => p.body.reminderDismissed)).toEqual([true, false]);
    fx.active = [];
    await resetHost();
    await setAccess({ ...OWNER, isOwner: false, userId: "guest" });
    await act(async () => heldPuts[0]!.resolve(receipt(heldPuts[0]!.body)));
    await settle();
    expect(node.innerHTML).toBe("");
    expect(fx.toasts.slice(1).map((v) => v.text)).toEqual([]);
  });

  it("a sent undo refused after the connection changed: dropped without a word", async () => {
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    holdPuts();
    await act(async () => fx.toasts[0]!.undo!());
    await setAccess({ ...OWNER, isOwner: false, userId: "guest" });
    await act(async () => heldPuts[0]!.resolve(Promise.reject(new Error("forbidden"))));
    await settle();
    expect(fx.toasts.slice(1)).toEqual([]);
  });

  it("an old write answering after a reset leaves the new write on the same agent busy", async () => {
    holdPuts();
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await resetHost();
    await setAccess(OWNER);
    await show();
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    expect(heldPuts).toHaveLength(2);
    await act(async () => heldPuts[0]!.resolve(receipt(heldPuts[0]!.body)));
    await settle();
    expect(fr.forkReminderBusy(useForkReminders.getState(), "local", "mika")).toBe(true);
    expect(fx.toasts).toEqual([]);
  });

  it("a read sent before a confirmed write does not turn the write back", async () => {
    await show();
    act(() => root.render(h("div")));
    fx.hold = [];
    await show();
    expect($("[data-fork-reminder-dismiss]")).not.toBeNull();
    const oldRead = fx.hold[0]!;
    fx.hold = null;
    await act(async () => $("[data-fork-reminder-dismiss]")!.click());
    await settle();
    expect($("[data-fork-reminder-restore]")).not.toBeNull();
    await act(async () => oldRead.resolve(fork({ reminderDismissed: false })));
    await settle();
    expect($("[data-fork-reminder-restore]")).not.toBeNull();
    expect($("[data-fork-reminder-dismiss]")).toBeNull();
  });
});

describe("the explanation", () => {
  it("follows the identity-notice contract: not every turn, not from the next turn", () => {
    for (const text of [zhCN["forkOrigin.info"], en["forkOrigin.info"]]) {
      expect(text).not.toMatch(/每一?轮|下一轮|every turn|each turn|next turn/i);
    }
    expect(zhCN["forkOrigin.info"]).toContain("身份通知");
    expect(en["forkOrigin.info"]).toContain("identity notice");
    expect("forkOrigin.infoDismissed" in zhCN).toBe(false);
  });
});
