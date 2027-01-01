// @vitest-environment jsdom
// Profile chips (components/ProfileMentionChip, lib/profileMentionLabel): the name and avatar from the conversation's
// host, a calm short fallback when unresolved (never a whole UUID), one list read per chip (no render loop).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProfileItem } from "../src/shared/ipc";
import { profileMentionText, profileMentionTokens } from "@cutex-desktop/cutex-client/mentions";
import { resetMentionProfileReadsForTest, shortProfileRef } from "../src/renderer/src/lib/profileMentionLabel";
import { forgetCatalogNames, noteCatalogNames, setProfileModelNames } from "../src/renderer/src/lib/modelDisplay";

const fx = vi.hoisted(() => ({ lists: new Map<string, { defaultProfile: null; profiles: ProfileItem[] } | null>(), load: vi.fn(), avatarHosts: [] as (string | undefined)[], snaps: new Map<string, { models: { models: { id: string; displayName?: string }[] } | null }>(), loadSnap: vi.fn() }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({
  cachedProfileList: (host?: string) => fx.lists.get(host ?? "focus") ?? null,
  loadProfileList: (host?: string) => fx.load(host),
  cachedProfile: (name: string, host?: string) => fx.snaps.get(`${host ?? "focus"}/${name}`) ?? null,
  loadProfileSnapshot: (item: { name: string }, host?: string) => fx.loadSnap(item, host),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => vars?.name ? `${key}:${vars.name}` : key }) }));
vi.mock("../src/renderer/src/components/ProfileAvatar", () => ({
  ProfileAvatar: ({ profile, host }: { profile: ProfileItem; host?: string }) => { fx.avatarHosts.push(host); return h("span", { "data-avatar": profile.id }); },
}));
import { ProfileMentionChip } from "../src/renderer/src/components/ProfileMentionChip";
import { MentionText } from "../src/renderer/src/components/MentionText";
vi.mock("../src/renderer/src/lib/mentionWire", () => ({ useMentionRichText: (_h: unknown, _s: unknown, text: string) => text }));
vi.mock("../src/renderer/src/components/AgentMentionChip", () => ({ AgentMentionChip: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UUID = "54138256-6444-4908-8106-c6e96d7f9ee0";
const ada = { id: UUID, name: "Ada", cliKind: "codex" } as ProfileItem;
const chip = (raw: string) => profileMentionTokens(raw)[0]!;
let root: Root, element: HTMLDivElement;
beforeEach(() => {
  element = document.createElement("div"); document.body.append(element); root = createRoot(element);
  fx.lists.clear(); fx.avatarHosts = []; resetMentionProfileReadsForTest(); fx.snaps.clear();
  fx.loadSnap.mockReset().mockResolvedValue({ models: null });
  fx.load.mockReset().mockImplementation(async (host?: string) => fx.lists.get(host ?? "focus") ?? null);
});
afterEach(() => { act(() => root.unmount()); element.remove(); });
const shown = () => element.querySelector("[data-profile-mention-chip]")!;

it("names the profile and shows its avatar from the conversation's host, also in the hover text", async () => {
  fx.lists.set("remote", { defaultProfile: null, profiles: [ada] });
  await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(UUID, "claude-opus-5-5")), hostId: "remote" })));
  expect(shown().textContent).toBe("Ada · claude-opus-5-5");
  expect(shown().getAttribute("title")).toBe("mention.profileChip:Ada · claude-opus-5-5");
  expect(shown().getAttribute("data-profile-mention-state")).toBe("resolved");
  expect(fx.avatarHosts).toContain("remote");
  // Already cached: no read at all.
  expect(fx.load).not.toHaveBeenCalled();
});

it("reads the host's list once when the profile is not cached, then shows the name", async () => {
  fx.load.mockImplementation(async (host?: string) => { fx.lists.set(host!, { defaultProfile: null, profiles: [ada] }); return fx.lists.get(host!); });
  await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(UUID)), hostId: "remote" })));
  expect(fx.load).toHaveBeenCalledTimes(1);
  expect(fx.load).toHaveBeenCalledWith("remote");
  expect(shown().textContent).toBe("Ada");
});

it("unresolved (deleted profile, host offline): a short form and 「unknown profile」, never the whole UUID; no loop", async () => {
  fx.load.mockRejectedValue(new Error("offline"));
  await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(UUID, "claude-opus-5-5")), hostId: "gone" })));
  expect(shown().textContent).toBe(`${shortProfileRef(UUID)} · claude-opus-5-5mention.unknownProfile`);
  expect(shown().textContent).not.toContain(UUID);
  expect(shown().getAttribute("title")).not.toContain(UUID);
  expect(shown().getAttribute("data-profile-mention-state")).toBe("unknown");
  await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(UUID, "claude-opus-5-5")), hostId: "gone" })));
  expect(fx.load).toHaveBeenCalledTimes(1);
});

it("a short name stays as written; a model-only reference has no profile part", async () => {
  expect(shortProfileRef(UUID)).toBe("54138256…");
  expect(shortProfileRef("Ada")).toBe("Ada");
  await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(null, "gpt-6-astra", "high")), hostId: "x" })));
  expect(shown().textContent).toBe("Astra 6 · high");
  expect(fx.load).not.toHaveBeenCalled();
});

it("a sent message shows the same chip, resolved on the message's host", async () => {
  fx.lists.set("remote", { defaultProfile: null, profiles: [ada] });
  await act(async () => root.render(h(MentionText, { text: `用 ${profileMentionText(UUID)} 开一个`, hostId: "remote", sessionId: "s" })));
  expect(element.textContent).toBe("用 Ada 开一个");
  expect(shown().getAttribute("data-profile-mention-state")).toBe("resolved");
});

// Owner 2026-11-24: the reference carries the name at insertion; the chip still names the profile by ID.
it("a renamed profile shows its current name, not the one written with the reference", async () => {
  fx.lists.set("remote", { defaultProfile: null, profiles: [{ ...ada, name: "Ada II" }] });
  await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(UUID, null, null, "Ada")), hostId: "remote" })));
  expect(shown().textContent).toBe("Ada II");
  expect(shown().getAttribute("data-profile-mention-state")).toBe("resolved");
});
it("a deleted profile falls back to the written name (not a short UUID); without one, the short UUID as before", async () => {
  fx.lists.set("remote", { defaultProfile: null, profiles: [] });
  await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(UUID, "claude-opus-5-5", null, "Ada")), hostId: "remote" })));
  expect(shown().textContent).toBe("Ada · claude-opus-5-5mention.unknownProfile");
  expect(shown().getAttribute("title")).toBe("mention.unknownProfile · Ada · claude-opus-5-5");
  expect(shown().textContent).not.toContain(UUID.slice(0, 8));
  await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(UUID)), hostId: "remote" })));
  expect(shown().textContent).toBe(`${shortProfileRef(UUID)}mention.unknownProfile`);
});

// Owner 2026-12-05 (「模型原始代码暴露？」: 「Amber · claude-opus-5-5」): the model reads as everywhere else.
it("shows the model's display name (the profile's own name first); the raw id only in the hover", async () => {
  fx.lists.set("remote", { defaultProfile: null, profiles: [ada] });
  setProfileModelNames([{ id: UUID, name: "Ada", modelDisplayNames: { "claude-opus-5-5": "Opus 5.5" } }]);
  try {
    const raw = profileMentionText(UUID, "claude-opus-5-5");
    await act(async () => root.render(h(ProfileMentionChip, { token: chip(raw), hostId: "remote" })));
    expect(shown().textContent).toBe("Ada · Opus 5.5");
    expect(shown().textContent).not.toContain("claude-opus-5-5");
    expect(shown().getAttribute("title")).toBe("mention.profileChip:Ada · mention.modelRaw:Opus 5.5");
    expect(shown().getAttribute("aria-label")).toBe(shown().getAttribute("title"));
    // The reference written and sent is unchanged.
    expect(raw).toContain('model: "claude-opus-5-5"');
  } finally { setProfileModelNames([]); }
});

it("a model-only reference reads with the catalog's name; an unknown id stays as it is", async () => {
  noteCatalogNames([{ id: "gpt-6-astra", displayName: "GPT-6 Astra" }]);
  try {
    await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(null, "gpt-6-astra", "high")), hostId: "x" })));
    expect(shown().textContent).toBe("GPT-6 Astra · high");
    await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(null, "brand-new-model")), hostId: "x" })));
    expect(shown().textContent).toBe("brand-new-model");
    expect(shown().getAttribute("title")).toBe("brand-new-model");
  } finally { forgetCatalogNames(); }
});

it("a model no list has named yet reads its profile's model list once (on the chip's host) and shows the catalog name", async () => {
  fx.lists.set("remote", { defaultProfile: null, profiles: [ada] });
  fx.loadSnap.mockImplementation(async (item: { name: string }, host?: string) => {
    const snap = { models: { models: [{ id: "claude-opus-5-5", displayName: "Opus 5.5" }] } };
    fx.snaps.set(`${host}/${item.name}`, snap);
    return snap;
  });
  await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(UUID, "claude-opus-5-5")), hostId: "remote" })));
  expect(fx.loadSnap).toHaveBeenCalledTimes(1);
  expect(fx.loadSnap.mock.calls[0]![1]).toBe("remote");
  expect(shown().textContent).toBe("Ada · Opus 5.5");
  expect(shown().getAttribute("title")).toBe("mention.profileChip:Ada · mention.modelRaw:Opus 5.5");
  // Cached now: another chip reads nothing.
  await act(async () => root.render(h("div", null, h(ProfileMentionChip, { token: chip(profileMentionText(UUID, "claude-opus-5-5")), hostId: "remote" }))));
  expect(fx.loadSnap).toHaveBeenCalledTimes(1);
});

it("uses the GPT fallback while preserving an explicit catalog name on the referenced host", async () => {
  const id = "gpt-6.3-astra";
  fx.lists.set("remote", { defaultProfile: null, profiles: [ada] });
  try {
    await act(async () => root.render(h(ProfileMentionChip, { token: chip(profileMentionText(null, id)) })));
    expect(shown().textContent).toBe("Astra 6.3");
    fx.loadSnap.mockImplementation(async () => {
      const snap = { models: { models: [{ id, displayName: "Studio" }] } };
      fx.snaps.set("remote/Ada", snap);
      return snap;
    });
    const raw = profileMentionText(UUID, id);
    await act(async () => root.render(h(ProfileMentionChip, { token: chip(raw), hostId: "remote" })));
    expect(fx.loadSnap).toHaveBeenCalledTimes(1);
    expect(shown().textContent).toBe("Ada · Studio");
    expect(raw).toContain(id);
  } finally { forgetCatalogNames(); }
});
