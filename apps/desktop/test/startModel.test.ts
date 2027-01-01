// @vitest-environment jsdom
// 开始使用 (onboarding v3, owner 2026-11-26): which step is open (modules/start/model) and the per-device state of
// 接下来可以试试 and the sample project (modules/start/state).
import { APP_NAME } from "../src/shared/brand";
import { beforeEach, describe, expect, it } from "vitest";
import type { DaemonState, ProfileItem } from "../src/shared/ipc";
import { canSend, checklist, chosenProfile, firstAgentName, hostStage, modelProblem, profileSettled, profileStage, rawErrorCode, startModelOf, startStep, teamProjectOf } from "../src/renderer/src/modules/start/model";
import { noteFirstReply, noteAppLaunch } from "../src/renderer/src/modules/start/state";
import { dismissRuntimeCard, dismissTryNext, getStartState, markTryNextDone, reopenRuntimeCard, noteFirstAgent, reloadStartState, rememberSample, reopenTryNext, setTryNextCollapsed, START_KEY, tryNextFor } from "../src/renderer/src/modules/start/state";

const profile = (name: string, over: Partial<ProfileItem> = {}): ProfileItem => ({ id: name, name, isDefault: false, cliKind: "codex", authKind: "apiKey", authPresent: true, ...over }) as ProfileItem;
const daemon = (d: object) => d as DaemonState;

describe("hostStage", () => {
  it("no host first, then the daemon's state; a local setup problem keeps its kind", () => {
    expect(hostStage(daemon({ kind: "connected" }), true)).toBe("noHost");
    expect(hostStage(daemon({ kind: "connected" }), false)).toBe("connected");
    expect(hostStage(daemon({ kind: "connecting" }), false)).toBe("connecting");
    expect(hostStage(daemon({ kind: "unreachable", setup: "notInstalled" }), false)).toBe("notInstalled");
    expect(hostStage(daemon({ kind: "unreachable", setup: "notRunning" }), false)).toBe("notRunning");
    expect(hostStage(daemon({ kind: "unreachable" }), false)).toBe("unreachable");
    expect(hostStage(daemon({ kind: "error", status: 401 }), false)).toBe("unauthorized");
    expect(hostStage(daemon({ kind: "error", status: 500 }), false)).toBe("unreachable");
  });
});

describe("profileStage / chosenProfile", () => {
  it("unknown until read; none; ready ones default first, a missing login or key apart", () => {
    expect(profileStage(null)).toEqual({ kind: "unknown" });
    expect(profileStage({ defaultProfile: null, profiles: [] })).toEqual({ kind: "none" });
    const stage = profileStage({
      defaultProfile: "b",
      profiles: [profile("a"), profile("b"), profile("gpt", { authKind: "chatgpt", authPresent: false }), profile("key", { authPresent: false })],
    });
    expect(stage.kind).toBe("some");
    if (stage.kind !== "some") return;
    expect(stage.ready.map((p) => p.name)).toEqual(["b", "a"]);
    expect(stage.unready.map((u) => `${u.profile.name}:${u.needs}`)).toEqual(["gpt:login", "key:key"]);
    expect(chosenProfile(stage, "a")?.name).toBe("a");
    expect(chosenProfile(stage, "gpt")?.name).toBe("b"); // picked but cannot run → the first that can
    expect(chosenProfile(stage, null)?.name).toBe("b");
    expect(chosenProfile({ kind: "none" }, "a")).toBeNull();
  });
});

describe("startStep", () => {
  const one = profileStage({ defaultProfile: null, profiles: [profile("a")] });
  const two = profileStage({ defaultProfile: null, profiles: [profile("a"), profile("b")] });
  const unready = profileStage({ defaultProfile: null, profiles: [profile("k", { authPresent: false })] });

  it("host until connected, Profile until one can run and is chosen, then the message", () => {
    expect(startStep("notInstalled", one, true)).toBe("host");
    expect(startStep("connecting", one, true)).toBe("host");
    expect(startStep("connected", { kind: "unknown" }, true)).toBe("profile");
    expect(startStep("connected", { kind: "none" }, true)).toBe("profile");
    expect(startStep("connected", unready, true)).toBe("profile");
    expect(startStep("connected", two, false)).toBe("profile");
    expect(startStep("connected", two, true)).toBe("message");
  });

  it("someone already connected with exactly one Profile that runs goes straight to sending", () => {
    expect(profileSettled(one)).toBe(true);
    expect(profileSettled(two)).toBe(false);
    expect(profileSettled(profileStage({ defaultProfile: null, profiles: [profile("a"), profile("k", { authPresent: false })] }))).toBe(false);
    expect(startStep("connected", one, profileSettled(one))).toBe("message");
  });
});

describe("firstAgentName / canSend", () => {
  it("suggests numbered names for new agents while retaining existing and custom names", () => {
    const profiles = profileStage({ defaultProfile: "custom", profiles: [profile("custom")] });
    expect(APP_NAME).toBe("TethysUNE");
    expect(firstAgentName(profiles, null)).toBe(`${APP_NAME}-1`);
    const legacy = { active: [{ displayName: "Cutex-1" }, { displayName: "Daili" }] };
    expect(firstAgentName(profiles, legacy)).toBe(`${APP_NAME}-1`);
    expect(legacy.active.map(a => a.displayName)).toEqual(["Cutex-1", "Daili"]);
    expect(firstAgentName(profiles, { active: [{ displayName: "custom" }, { displayName: `${APP_NAME}-1` }] })).toBe(`${APP_NAME}-2`);
  });

  it("skips ready and unready accounts, formal and display names, archived agents and host rows", () => {
    const profiles = profileStage({ defaultProfile: null, profiles: [profile(` ${APP_NAME}-1 `), profile(`${APP_NAME.toUpperCase()}-2`, { authPresent: false })] });
    const sidebar = {
      active: [{ displayName: `${APP_NAME.toLowerCase()}-1`, formalAgentName: `${APP_NAME}-3` }, { displayName: `${APP_NAME.toUpperCase()}-4` }],
      retired: [{ displayName: `${APP_NAME}-5` }],
      hostRows: { other: { name: `${APP_NAME}-6` } },
    };
    expect(firstAgentName(profiles, sidebar)).toBe(`${APP_NAME}-7`);
    expect(firstAgentName(profiles, sidebar, [`${APP_NAME}-7`])).toBe(`${APP_NAME}-8`);
  });

  it("needs text, and a folder unless the host offers a scratch workspace", () => {
    expect(canSend("  ", "/w", true)).toBe("text");
    expect(canSend("hi", " ", false)).toBe("folder");
    expect(canSend("hi", "", true)).toBe("ok");
    expect(canSend("hi", "/w", false)).toBe("ok");
  });
});

describe("接下来可以试试 state", () => {
  beforeEach(() => {
    localStorage.clear();
    reloadStartState();
  });

  it("limits the suggestion to the first agent and never restores it from Help", () => {
    expect(tryNextFor(getStartState(), "local", "s1")).toBe(false);
    noteFirstAgent({ hostId: "local", sessionId: "s1" });
    noteFirstReply("other", "s1");
    expect(tryNextFor(getStartState(), "local", "s1")).toBe(false);
    noteFirstReply("local", "s1");
    expect(tryNextFor(getStartState(), "local", "s1")).toBe(true);
    expect(tryNextFor(getStartState(), "local", "s2")).toBe(false);
    expect(tryNextFor(getStartState(), "remote", "s1")).toBe(false);
    setTryNextCollapsed(true);
    expect(getStartState().collapsed).toBe(true);
    expect(tryNextFor(getStartState(), "local", "s1")).toBe(true); // Help collapse state is independent
    dismissTryNext();
    expect(tryNextFor(getStartState(), "local", "s1")).toBe(false);
    reopenTryNext();
    expect(getStartState()).toMatchObject({ dismissed: true, collapsed: false });
    expect(tryNextFor(getStartState(), "local", "s1")).toBe(false);
  });

  it("the runtime card closes with 我知道了 and comes back from 帮助, across a reload", () => {
    expect(getStartState().runtimeCardSeen).toBe(false);
    dismissRuntimeCard();
    reloadStartState();
    expect(getStartState().runtimeCardSeen).toBe(true);
    reopenRuntimeCard();
    reloadStartState();
    expect(getStartState().runtimeCardSeen).toBe(false);
  });

  it("keeps done items once, the sample agent per host, and survives a reload; junk in storage is ignored", () => {
    noteFirstAgent({ hostId: "local", sessionId: "s1" });
    markTryNextDone("delegate");
    markTryNextDone("delegate");
    rememberSample("local", "guide-1");
    reloadStartState();
    expect(getStartState()).toMatchObject({ agent: { hostId: "local", sessionId: "s1" }, done: ["delegate"], sample: { local: "guide-1" } });
    localStorage.setItem(START_KEY, JSON.stringify({ agent: { hostId: 1 }, done: ["delegate", "nope"], sample: { a: 2, b: "x" }, collapsed: "yes" }));
    reloadStartState();
    expect(getStartState()).toEqual({ agent: null, collapsed: false, dismissed: false, done: ["delegate"], sample: { b: "x" }, fresh: false, folderAgent: null, replied: false, launches: 0, folderDismissed: false, projectDismissed: false, runtimeCardSeen: false });
    localStorage.setItem(START_KEY, "{");
    reloadStartState();
    expect(getStartState().agent).toBeNull();
  });
});

describe("开始使用 checklist (owner 2026-12-09)", () => {
  it("startModelOf: the default variant's model, else a single variant's, else the Profile's; none = null", () => {
    expect(startModelOf(profile("a", { model: "p-model" }))).toBe("p-model");
    expect(startModelOf(profile("a", { model: "  " }))).toBeNull();
    expect(startModelOf(profile("a", { model: null }))).toBeNull();
    const variants = [{ id: "codex", defaults: { model: "v1" } }, { id: "dsh", defaults: { model: null } }] as never;
    expect(startModelOf(profile("a", { model: "p", runtimeVariants: variants, defaultVariant: "codex" }))).toBe("v1");
    expect(startModelOf(profile("a", { model: "p", runtimeVariants: variants, defaultVariant: "dsh" }))).toBe("p");
    expect(startModelOf(profile("a", { model: null, runtimeVariants: [{ id: "codex", defaults: { model: "only" } }] as never }))).toBe("only");
  });

  it("modelProblem: profile_model_unset and the older unsupported_profile wording; other refusals are not about the model", () => {
    expect(modelProblem(new Error("profile_model_unset: profile 'a' has no model"))).toBe("unset");
    expect(modelProblem(new Error("Error invoking remote method 'cutex:createAgent': Error: profile_model_unset: x"))).toBe("unset");
    expect(modelProblem(new Error("unsupported_profile: effective selected model missing"))).toBe("unset");
    expect(modelProblem("unsupported_profile: modelUnavailable: gpt-9 is not offered")).toBe("unavailable");
    expect(modelProblem(new Error("unsupported_profile: Claude subscription profiles are not supported by this creator"))).toBeNull();
    expect(modelProblem(new Error("cwd_not_found: D:/x"))).toBeNull();
    expect(modelProblem(new Error("network down"))).toBeNull();
  });

  it("rawErrorCode: keeps codes but drops uncoded details", () => {
    expect(rawErrorCode(new Error("Error invoking remote method 'x': Error: profile_model_unset: y"))).toBe("profile_model_unset");
    expect(rawErrorCode(new Error("socket hang up"))).toBeNull();
  });

  it("checklist counts the host's real state; teamProjectOf needs an active project with a Director", () => {
    expect(checklist({ connected: false, profileReady: true, agents: 3, team: "x" })).toMatchObject({ count: 0, total: 4, next: "host" });
    expect(checklist({ connected: true, profileReady: true, agents: 0, team: null })).toMatchObject({ count: 2, next: "agent" });
    expect(checklist({ connected: true, profileReady: true, agents: 1, team: "Site" })).toMatchObject({ count: 4, next: null });
    expect(teamProjectOf(null)).toBeNull();
    expect(teamProjectOf([{ project_id: "a", director_cutex_session_id: null }, { project_id: "b", director_cutex_session_id: "d", lifecycle: "archived" }])).toBeNull();
    expect(teamProjectOf([{ project_id: "c", director_cutex_session_id: "d", presentation: { display_name: "Site" } }])).toBe("Site");
    expect(teamProjectOf([{ project_id: "c", director_cutex_session_id: "d", lifecycle: "active" }])).toBe("c");
  });

  it("expires the sidebar on subsequent launches and remembers dismissal and the third launch", () => {
    localStorage.clear();
    reloadStartState();
    noteAppLaunch();
    noteFirstAgent({ hostId: "local", sessionId: "s1" });
    noteFirstReply("local", "s1");
    expect(getStartState().collapsed).toBe(false);
    reloadStartState();
    noteAppLaunch();
    expect(getStartState()).toMatchObject({ launches: 2, dismissed: true });
    expect(tryNextFor(getStartState(), "local", "s1")).toBe(false);
    dismissTryNext();
    reloadStartState();
    noteAppLaunch();
    noteAppLaunch();
    expect(getStartState()).toMatchObject({ launches: 3, dismissed: true });
  });
});
