// @vitest-environment jsdom
// 新建项目 with a new Director on the same page (owner 2026-12-09 decision 3; onboarding adaptation A, 2026-12-18):
// the defaults from 开始使用, the accounts a Director can run on, the model sent, and the create → assign → start order.
import { describe, expect, it } from "vitest";
import type { ProfileItem } from "../src/shared/ipc";
import { DIRECTOR_NEW, DIRECTOR_NONE, directorAccounts, directorModel, directorName, initialDirector, pickedAccount, runDirectorSteps, type DirectorIo } from "../src/renderer/src/modules/projects/newDirector";
import { NO_PROGRESS, NewAgentStepError, type NewAgentProgress } from "../src/renderer/src/lib/newAgentSteps";

const profile = (name: string, over: Partial<ProfileItem> = {}): ProfileItem => ({ id: name, name, isDefault: false, cliKind: "codex", authKind: "apiKey", authPresent: true, ...over }) as ProfileItem;

describe("the Director the form starts with", () => {
  it("starts a new Director at every entry point when the host supports it", () => {
    expect(initialDirector(true)).toBe(DIRECTOR_NEW);
    // An older host needs an existing agent: the form keeps asking for one.
    expect(initialDirector(false)).toBe(DIRECTOR_NONE);
  });
});

const NONE: ReadonlySet<string> = new Set();

describe("accounts a new Director can run on", () => {
  const list = {
    defaultProfile: "deep",
    profiles: [
      profile("gpt", { authKind: "chatgpt", authPresent: false }),
      profile("nokey", { authPresent: false }),
      profile("claude", { cliKind: "claude", authKind: "claude" } as Partial<ProfileItem>),
      profile("deep"),
    ],
  };

  it("ready ones first (the default leads); the rest are listed with why", () => {
    const accounts = directorAccounts(list, false, NONE)!;
    expect(accounts.ready.map((p) => p.name)).toEqual(["deep"]);
    expect(accounts.blocked.map((b) => [b.profile.name, b.why])).toEqual([["gpt", "login"], ["nokey", "key"], ["claude", "claude"]]);
    // A host that creates Claude agents offers the Claude account.
    expect(directorAccounts(list, true, NONE)!.ready.map((p) => p.name)).toContain("claude");
  });

  it("an ACP account (DSH, Kimi …) whose runtime the host lacks is listed with why and never picked, even as the default", () => {
    const acp = { defaultProfile: "dsh", profiles: [profile("dsh", { cliKind: "dsh" } as Partial<ProfileItem>), profile("kimi", { cliKind: "kimi" } as Partial<ProfileItem>), profile("deep")] };
    const without = directorAccounts(acp, true, NONE)!;
    expect(without.ready.map((p) => p.name)).toEqual(["deep"]);
    expect(without.blocked.map((b) => [b.profile.name, b.why])).toEqual([["dsh", "runtime"], ["kimi", "runtime"]]);
    expect(pickedAccount(without, null)?.name).toBe("deep");
    expect(pickedAccount(without, "dsh")?.name).toBe("deep");
    // Installed (the host reports the runtime): offered, the default first.
    const withDsh = directorAccounts(acp, true, new Set(["dsh-runtime"]))!;
    expect(withDsh.ready.map((p) => p.name)).toEqual(["dsh", "deep"]);
    expect(pickedAccount(withDsh, null)?.name).toBe("dsh");
  });

  it("not read yet = null; the picked account while it can run, else the first ready", () => {
    expect(directorAccounts(null, true, NONE)).toBeNull();
    const accounts = directorAccounts(list, true, NONE)!;
    expect(pickedAccount(accounts, "claude")?.name).toBe("claude");
    expect(pickedAccount(accounts, "nokey")?.name).toBe(accounts.ready[0]!.name);
    expect(pickedAccount(accounts, null)?.name).toBe(accounts.ready[0]!.name);
    expect(pickedAccount(directorAccounts({ defaultProfile: null, profiles: [] }, true, NONE), null)).toBeNull();
  });
});

describe("the model in the create request", () => {
  it("the account's own model is not sent; another pick is; an account without one must get one", () => {
    const own = profile("a", { model: "m1" });
    expect(directorModel(own, "")).toEqual({ send: null, needsModel: false });
    expect(directorModel(own, "m1")).toEqual({ send: null, needsModel: false });
    expect(directorModel(own, " m2 ")).toEqual({ send: "m2", needsModel: false });
    const bare = profile("b", { model: null });
    expect(directorModel(bare, "")).toEqual({ send: null, needsModel: true });
    expect(directorModel(bare, "m3")).toEqual({ send: "m3", needsModel: false });
    expect(directorModel(null, "")).toEqual({ send: null, needsModel: false });
  });

  it("the name: the typed one, else the suggestion", () => {
    expect(directorName("  Ada ", "Docs 主管")).toBe("Ada");
    expect(directorName("", "Docs 主管")).toBe("Docs 主管");
  });
});

describe("the Director sequence after the project exists", () => {
  function io(fail?: "create" | "assign" | "online" | "submit") {
    const calls: string[] = [];
    const fake: DirectorIo = {
      createAgent: async (r) => {
        calls.push(`create:${r.projectId}:${r.profile}:${r.start}:${r.launch?.model ?? "-"}`);
        if (fail === "create") throw new Error("nope");
        return { cutexSessionId: "dir-1" };
      },
      sidebar: async () => ({ projects: { projects: [{ project_id: "docs", authority_epoch: 3, project_revision: 9 }] } }),
      refreshStore: async () => { calls.push("refresh"); },
      projectMutation: async (project, expected, mutation) => {
        calls.push(`assign:${project}:${expected.authorityEpoch}/${expected.projectRevision}:${mutation.cutex_session_id}`);
        if (fail === "assign") throw new Error("conflict");
      },
      online: async (agent) => {
        calls.push(`online:${agent}`);
        if (fail === "online") throw new Error("busy");
      },
      submit: async (agent, text) => {
        calls.push(`submit:${agent}:${text}`);
        if (fail === "submit") throw new Error("offline");
      },
    };
    return { fake, calls };
  }

  it("created stopped, made Director with the fresh revision, then started (the Director tools come with the start)", async () => {
    const { fake, calls } = io();
    let progress: NewAgentProgress = NO_PROGRESS;
    const id = await runDirectorSteps(fake, { projectId: "docs", name: "Docs 主管", profile: "deep", model: "m2" }, progress, (p) => (progress = p));
    expect(id).toBe("dir-1");
    expect(calls).toEqual(["create:docs:deep:false:m2", "refresh", "assign:docs:3/9:dir-1", "refresh", "online:dir-1"]);
    expect(progress).toMatchObject({ agent: "dir-1", directorAssigned: true, started: true });
  });

  it("a failed step says which; a retry resumes there and never creates a second agent", async () => {
    const first = io("assign");
    let progress: NewAgentProgress = NO_PROGRESS;
    const error = await runDirectorSteps(first.fake, { projectId: "docs", name: "D", profile: "deep", model: null }, progress, (p) => (progress = p)).catch((e) => e);
    expect(error).toBeInstanceOf(NewAgentStepError);
    expect((error as NewAgentStepError).step).toBe("director");
    expect(progress.agent).toBe("dir-1");
    const second = io();
    await runDirectorSteps(second.fake, { projectId: "docs", name: "D", profile: "deep", model: null }, progress, (p) => (progress = p));
    expect(second.calls.some((c) => c.startsWith("create"))).toBe(false);
    expect(second.calls).toContain("assign:docs:3/9:dir-1");
    expect(second.calls.at(-1)).toBe("online:dir-1");
  });

  it("the account's own model sends no launch override", async () => {
    const { fake, calls } = io();
    await runDirectorSteps(fake, { projectId: "docs", name: "D", profile: "deep", model: null }, NO_PROGRESS, () => {});
    expect(calls[0]).toBe("create:docs:deep:false:-");
  });

  // 第一项任务 (owner 2026-12-09 P0-1, desktop version): the Director's first message once it runs.
  it("the first task goes to the started Director; blank sends nothing; a failed send is retried alone", async () => {
    const { fake, calls } = io();
    await runDirectorSteps(fake, { projectId: "docs", name: "D", profile: "deep", model: null, task: "  Read the folder  " }, NO_PROGRESS, () => {});
    expect(calls.slice(-2)).toEqual(["online:dir-1", "submit:dir-1:Read the folder"]);
    const blank = io();
    await runDirectorSteps(blank.fake, { projectId: "docs", name: "D", profile: "deep", model: null, task: "   " }, NO_PROGRESS, () => {});
    expect(blank.calls.some((c) => c.startsWith("submit"))).toBe(false);
    const failing = io("submit");
    let progress: NewAgentProgress = NO_PROGRESS;
    const error = await runDirectorSteps(failing.fake, { projectId: "docs", name: "D", profile: "deep", model: null, task: "Hi" }, progress, (p) => (progress = p)).catch((e) => e);
    expect((error as NewAgentStepError).step).toBe("message");
    const again = io();
    await runDirectorSteps(again.fake, { projectId: "docs", name: "D", profile: "deep", model: null, task: "Hi" }, progress, (p) => (progress = p));
    expect(again.calls.filter((c) => !c.startsWith("refresh"))).toEqual(["submit:dir-1:Hi"]);
    expect(progress.messageSent).toBe(true);
  });
});
