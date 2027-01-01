// @vitest-environment jsdom
// 主人启动锁 (cutex runtime-owner-start-lock, owner 2026-12-19): the contract, when the 编辑信息 switch is offered, and
// the words (a refused write; cutex's owner_start_locked; a scheduled run's ownerStartLocked). The switch and its
// writes: test/ownerStartLockWrite.test.tsx.
import { describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string) => key, useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key), locale: "zh-CN" }) }));
import { OWNER_START_LOCK_FEATURE, OWNER_START_LOCK_METHOD, checkOwnerStartLockParams, ownerStartLockOf, startLockSwitchOf } from "../src/shared/ownerStartLock";
import { SESSION_ACTION_METHODS } from "../src/shared/ipc";
import { RESTRICTED_FEATURE } from "../src/shared/users";
import { startLockErrorText } from "../src/renderer/src/lib/ownerStartLock";
import { toolErrorWords } from "../src/renderer/src/lib/toolErrorWords";
import { recurringCause } from "../src/shared/personalAssistants";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { enAU } from "../src/renderer/src/i18n/en-AU";
import { zhCN as agentConfigZh } from "../src/renderer/src/modules/agent-config/i18n";
import { en as agentConfigEn } from "../src/renderer/src/modules/agent-config/i18n.en";
import { zhCN as paZh } from "../src/renderer/src/modules/personal-assistants/i18n";
import { en as paEn } from "../src/renderer/src/modules/personal-assistants/i18n.en";

const t = (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key);

describe("主人启动锁 contract", () => {
  it("is an allowed session action whose params are exactly { enabled: boolean }", () => {
    expect((SESSION_ACTION_METHODS as readonly string[]).includes(OWNER_START_LOCK_METHOD)).toBe(true);
    expect(() => checkOwnerStartLockParams({ enabled: true })).not.toThrow();
    expect(() => checkOwnerStartLockParams({ enabled: false })).not.toThrow();
    expect(() => checkOwnerStartLockParams({ enabled: "yes" })).toThrow();
    expect(() => checkOwnerStartLockParams({ enabled: true, expectedRevision: 3 })).toThrow();
    expect(() => checkOwnerStartLockParams({})).toThrow();
  });

  it("reads the session's flag; absent means off", () => {
    expect(ownerStartLockOf({ ownerStartLocked: true })).toBe(true);
    expect(ownerStartLockOf({ ownerStartLocked: false })).toBe(false);
    expect(ownerStartLockOf({})).toBe(false);
  });

  it("the switch: only with the capability, for the owner, on an agent that is not archived", () => {
    const session = { cutexSessionId: "eva", lifecycle: "active", displayName: "Eva" } as const;
    expect(startLockSwitchOf(new Set([OWNER_START_LOCK_FEATURE]), session, "local")).toEqual({ host: "local", sessionId: "eva", name: "Eva" });
    expect(startLockSwitchOf(new Set(), session, "local")).toBeNull();
    expect(startLockSwitchOf(new Set([OWNER_START_LOCK_FEATURE, RESTRICTED_FEATURE]), session, "local")).toBeNull();
    expect(startLockSwitchOf(new Set([OWNER_START_LOCK_FEATURE]), { ...session, lifecycle: "retired" }, "local")).toBeNull();
  });
});

describe("refusal words", () => {
  it("a failed write: known code in words, an unknown code shown as it is, a dropped connection plainly", () => {
    expect(startLockErrorText(t as never, new Error("cutex_method_denied: only the owner with full access can change this startup setting"))).toBe("agent-config.startLock.error.denied");
    expect(startLockErrorText(t as never, new Error("Error invoking remote method 'cutex:sessionAction': Error: start_lock_store_busy: settling"))).toBe(`unknownCode.with:${JSON.stringify({ words: "agent-config.startLock.error.other", code: "start_lock_store_busy" })}`);
    expect(startLockErrorText(t as never, new Error("connect ECONNREFUSED 127.0.0.1:24270"))).toBe("agent-config.startLock.error.unreachable");
    expect(startLockErrorText(t as never, new Error("something odd"))).toContain("something odd");
  });

  it("cutex's owner_start_locked and the scheduled cause ownerStartLocked have words in Chinese and English", () => {
    expect(toolErrorWords("owner_start_locked", null)).toEqual({ key: "toolError.owner_start_locked" });
    expect(recurringCause("runtimeOnline:ownerStartLocked")).toBe("ownerStartLocked");
    for (const catalog of [zhCN, en, enAU] as Record<string, string>[]) {
      expect(catalog["toolError.owner_start_locked"]).toBeTruthy();
      expect(catalog["stopIdle.locked"]).toBeTruthy();
    }
    expect(zhCN["toolError.owner_start_locked" as keyof typeof zhCN]).toBe("已上锁，只有{{owner}}可以启动");
    expect((zhCN as Record<string, string>)["stopIdle.reason.ownerStartOnly"]).toContain("旧版后端");
    expect((en as Record<string, string>)["stopIdle.reason.ownerStartOnly"]).toContain("older backend");
    for (const catalog of [paZh, paEn] as Record<string, string>[]) {
      expect(catalog["personal-assistants.recurringFailed.cause.ownerStartLocked"]).toBeTruthy();
      expect(catalog["personal-assistants.error.ownerStartLocked"]).toBeTruthy();
    }
    for (const catalog of [agentConfigZh, agentConfigEn] as Record<string, string>[]) {
      for (const key of ["label", "hint", "error.denied", "error.unreachable", "error.other", "error.unconfirmed", "failedFor"]) expect(catalog[`agent-config.startLock.${key}`], key).toBeTruthy();
    }
  });
});
