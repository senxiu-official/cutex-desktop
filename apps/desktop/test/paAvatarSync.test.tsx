// @vitest-environment jsdom
// 「把 PA 头像同步到各个地方」 (owner 2026-11-29): a personal assistant's avatar is its agent session's `avatar`
// (头像… = 编辑信息). One source, lib/agentAvatar, resolves it by session id over every host the app has read, live and
// archived; components/Avatar falls back to it when a caller passes only a `seed` (pickers, mentions, menus, pins);
// 需要你 draws the assistant's face instead of the generic icon. A change shows at once (no restart).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";

vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));
vi.mock("../src/renderer/src/lib/directorAvatars", () => ({ useDirectorAvatarUrl: () => null }));
vi.mock("../src/renderer/src/lib/avatarStylePreview", () => ({ useStyleAssignmentPreview: () => null }));
vi.mock("../src/renderer/src/lib/portraitPacks", () => ({ usePortraitPacks: () => ({ index: null }), portraitRefOf: () => null, portraitFor: () => null, usePortraitImage: () => null }));
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  return { useApp: create(() => ({ sidebar: null, byHost: {}, hosts: { active: "local" }, pinned: new Set<string>() })), featuresOf: () => new Set(), pinnedOn: () => new Set() };
});

import { useApp } from "../src/renderer/src/store";
import { Avatar } from "../src/renderer/src/components/Avatar";
import { AssistantFace } from "../src/renderer/src/components/AssistantFace";
import { agentAvatarOf, useAgentAvatar } from "../src/renderer/src/lib/agentAvatar";
import { assistantNeedItems } from "../src/renderer/src/lib/assistantNeeds";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const session = (id: string, name: string, avatar: SessionResource["avatar"] = null): SessionResource =>
  ({ cutexSessionId: id, displayName: name, profile: "omega", configuredProfile: "omega", launchedProfile: "omega", runtime: { backend: "codex", status: "online" },
    runtimeDefaults: null, native: { threadId: null, schema: null }, avatar, createdAt: "2026-11-01T00:00:00Z" }) as SessionResource;
const snap = (active: SessionResource[], retired: SessionResource[] = []) => ({ active, retired, projects: null, hostRows: {} });
const FOX = { kind: "emoji", value: "🦊" } as const;
const CAT = { kind: "emoji", value: "🐱" } as const;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  // The PA's agent lives on another host (remote); the focus host has an ordinary agent and an archived PA.
  useApp.setState({ sidebar: snap([session("agent-a", "Alden")], [session("pa-old", "Kai old", CAT)]), byHost: { remote: { sidebar: snap([session("pa-kai", "Kai", FOX)]) } }, hosts: { active: "local" }, pinned: new Set() } as never);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = async (el: ReturnType<typeof h>) => act(async () => root.render(el));
const face = () => host.querySelector<HTMLElement>("[data-avatar]");
/** The face as text: the emoji's character, or the name of its bundled picture. */
const shown = () => { const f = face()!; return (f.textContent ?? "") + [...f.querySelectorAll("img")].map((i) => i.alt).join(" "); };
const FOX_SHOWN = /🦊|fox/i, CAT_SHOWN = /🐱|cat/i;

describe("lib/agentAvatar: one source", () => {
  it("finds an agent on any host, live or archived; undefined when unknown, null when it has none", () => {
    const s = useApp.getState() as never;
    expect(agentAvatarOf(s, "pa-kai")).toEqual(FOX);
    expect(agentAvatarOf(s, "pa-old")).toEqual(CAT);
    expect(agentAvatarOf(s, "agent-a")).toBeNull();
    expect(agentAvatarOf(s, "nobody")).toBeUndefined();
    expect(agentAvatarOf(s, null)).toBeUndefined();
  });
  it("the focus host wins on equal ids", () => {
    useApp.setState({ sidebar: snap([session("same", "S", CAT)]), byHost: { remote: { sidebar: snap([session("same", "S", FOX)]) } } } as never);
    expect(agentAvatarOf(useApp.getState() as never, "same")).toEqual(CAT);
  });
  it("the hook follows a change at once, and ignores refreshes that keep the avatar", async () => {
    let renders = 0;
    const Probe = () => { renders++; const a = useAgentAvatar("pa-kai"); return h("i", { "data-v": a ? a.value : String(a) }); };
    await render(h(Probe));
    expect(host.querySelector("i")!.dataset.v).toBe("🦊");
    const before = renders;
    // A refresh with new objects but the same avatar: no re-render.
    await act(async () => useApp.setState({ byHost: { remote: { sidebar: snap([session("pa-kai", "Kai", { ...FOX })]) } } } as never));
    expect(renders).toBe(before);
    // 头像… changed it: the new face, no restart.
    await act(async () => useApp.setState({ byHost: { remote: { sidebar: snap([session("pa-kai", "Kai", CAT)]) } } } as never));
    expect(host.querySelector("i")!.dataset.v).toBe("🐱");
  });
});

describe("Avatar with only a seed (pickers, mentions, menus, pins)", () => {
  it("draws the agent's own avatar from the store, and follows its change", async () => {
    await render(h(Avatar, { name: "Kai", seed: "pa-kai", size: 20 }));
    expect(face()!.dataset.avatar).toBe("emoji");
    expect(shown()).toMatch(FOX_SHOWN);
    await act(async () => useApp.setState({ byHost: { remote: { sidebar: snap([session("pa-kai", "Kai", CAT)]) } } } as never));
    expect(shown()).toMatch(CAT_SHOWN);
  });
  it("an explicit avatar from the caller still wins (null = none)", async () => {
    await render(h(Avatar, { name: "Kai", seed: "pa-kai", avatar: CAT, size: 20 }));
    expect(shown()).toMatch(CAT_SHOWN);
    await render(h(Avatar, { name: "Kai", seed: "pa-kai", avatar: null, size: 20 }));
    expect(shown()).not.toMatch(FOX_SHOWN);
  });
});

describe("需要你: the assistant's face", () => {
  it("assistant items carry the PA's session id", () => {
    const byHost = { remote: { loadedAt: 1, assistants: [{ id: "a1", sessionId: "pa-kai", config: { name: "Kai" } }], requests: { a1: [{ id: "r1", state: "awaitingOwner" }] } } };
    const [item] = assistantNeedItems(byHost as never, ["remote"], {} as never);
    expect(item!.assistant).toEqual({ assistantId: "a1", sessionId: "pa-kai" });
  });
  it("draws its avatar (the same one), the icon only while its agent is unknown", async () => {
    await render(h(AssistantFace, { name: "Kai", sessionId: "pa-kai", size: 28 }));
    expect(host.querySelector("[data-need-assistant]")!.getAttribute("data-need-assistant")).toBe("avatar");
    expect(shown()).toMatch(FOX_SHOWN);
    await render(h(AssistantFace, { name: "Kai", sessionId: "pa-unknown", size: 28 }));
    expect(host.querySelector("[data-need-assistant]")!.getAttribute("data-need-assistant")).toBe("");
    expect(host.querySelector("[data-agent-icon]")).not.toBeNull();
  });
});
