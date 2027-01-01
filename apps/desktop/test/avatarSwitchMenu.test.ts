// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionAvatar, SessionResource } from "@cutex-desktop/protocol";
import { agentInfoSetup, agentMenu, saveAgentInfo } from "../src/renderer/src/lib/menus";
import { themedEmoji } from "../src/renderer/src/lib/avatarThemes";
import { packOf, resetPortraitPacksForTest } from "../src/renderer/src/lib/portraitPacks";
import { parsePackManifest } from "../src/shared/portraitPacks";
import { useApp } from "../src/renderer/src/store";
import { setUiPref } from "../src/renderer/src/lib/prefs";
import { setAppAvatarStyle } from "../src/renderer/src/lib/avatarStyle";
import { menuSnapshot } from "./menuStructure";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, onEvent: () => () => {} }));

const sessionAction = vi.fn(async () => ({}));
const packEntries = ["claude", "kimi"].flatMap((model) => [1, 2].map((version) => ({
  theme: "beach", model, avatarPath: `avatars/beach/${model}-v${version}.webp`, previewPath: `previews/beach/${model}-v${version}.webp`,
})));
const pack = packOf("p", parsePackManifest({ schemaVersion: 1, entries: packEntries })!, "bundled", (path) => `/packs/p/${path}`);

function session(id: string, avatar: SessionAvatar | null = null, lifecycle = "active", claude = false): SessionResource {
  return { cutexSessionId: id, displayName: id, lifecycle, revision: 3, avatar, runtime: { status: "offline", activeTurnId: null, ...(claude ? { claudeRuntime: {} } : {}) } } as unknown as SessionResource;
}

function seed(sessions: SessionResource[], features = ["session-metadata"]) {
  useApp.setState({
    features: new Set(features),
    pinned: new Set(["pin"]),
    sidebar: {
      active: sessions, retired: [], hostRows: {},
      projects: { schema: "x", projects: [{ project_id: "p", director_cutex_session_id: "director" }] },
    } as never,
    sessionAction: sessionAction as never,
  });
}

const draft = (resource: SessionResource) => agentInfoSetup(resource, "local").options.avatarSwitch;

async function confirmSwitch(resource: SessionResource) {
  const setup = agentInfoSetup(resource, "local");
  const choice = setup.options.avatarSwitch;
  if (!choice) throw new Error("Expected an avatar choice");
  await saveAgentInfo(setup, { ...setup.initial, avatar: choice.avatar });
}

describe("编辑信息 holds the avatar choices", () => {
  beforeEach(() => {
    sessionAction.mockClear();
    setUiPref("agentAvatarDefault", "important");
    setAppAvatarStyle({ kind: "emoji", emojiThemes: null });
  });

  it("does not duplicate the picker or offer a quick switch over a picture", () => {
    const own = session("own", { kind: "icon", value: "desktop-picture:01234567-89ab-cdef-0123-456789abcdef" });
    seed([own], ["session-metadata", "session-avatar-mode"]);
    const menu = menuSnapshot(agentMenu(own, (key) => key, "local")).join(" ");
    expect(menu).toContain("menu.editInfo");
    expect(menu).not.toMatch(/menu\.(avatar|showAvatar|hideAvatar)|avatarStyle\./);
    expect(agentInfoSetup(own, "local").options).toMatchObject({ editAvatarMode: true, avatarSwitch: null });
    expect(sessionAction).not.toHaveBeenCalled();
  });

  it("only offers the shortcut for minor active agents in important-only mode on supporting hosts", () => {
    const plain = session("plain");
    const skipped = [session("director"), session("pin"), session("old", null, "retired")];
    seed([plain, ...skipped]);
    expect(skipped.map(draft)).toEqual([null, null, null]);
    for (const mode of ["letter", "emoji"] as const) {
      setUiPref("agentAvatarDefault", mode);
      expect(draft(plain)).toBeNull();
    }
    setUiPref("agentAvatarDefault", "important");
    seed([plain], []);
    expect(draft(plain)).toBeNull();
  });

  it("stages the theme emoji or a dot, then writes through the confirmed metadata update", async () => {
    const plain = session("plain");
    const fox = session("fox", { kind: "emoji", value: "🦊" });
    seed([plain, fox]);
    expect(draft(plain)?.direction).toBe("show");
    expect(draft(fox)?.direction).toBe("hide");
    expect(sessionAction).not.toHaveBeenCalled();
    await confirmSwitch(plain);
    expect(sessionAction).toHaveBeenLastCalledWith("plain", "cutex/session/metadata/update", { avatar: { kind: "emoji", value: themedEmoji("plain").glyph }, expectedRevision: 3 }, "local");
    await confirmSwitch(fox);
    expect(sessionAction).toHaveBeenLastCalledWith("fox", "cutex/session/metadata/update", { avatar: null, expectedRevision: 3 }, "local");
  });

  it("preserves the agent's own circle colour in both directions", async () => {
    const tinted = session("tinted", { kind: "color", value: "#AABBCC" });
    const wearing = session("wearing", { kind: "emoji", value: "🦊", color: "#AABBCC" });
    seed([tinted, wearing], ["session-metadata", "agent-avatar-color"]);
    await confirmSwitch(tinted);
    expect(sessionAction).toHaveBeenLastCalledWith("tinted", "cutex/session/metadata/update", expect.objectContaining({ avatar: expect.objectContaining({ kind: "emoji", color: "#aabbcc" }) }), "local");
    expect(draft(wearing)?.avatar).toEqual({ kind: "color", value: "#aabbcc" });
  });

  it("uses a portrait for the right family only and can hide it again", async () => {
    resetPortraitPacksForTest([pack]);
    try {
      setAppAvatarStyle({ kind: "portrait", portraitThemes: ["p/beach"] });
      const claude = session("claude-agent", null, "active", true);
      const plain = session("plain");
      seed([claude, plain]);
      expect(draft(plain)?.avatar).toEqual({ kind: "emoji", value: themedEmoji("plain").glyph });
      const shown = draft(claude)!.avatar!;
      expect(shown.value).toMatch(/^portrait:p\/beach\/claude-v[12]$/);
      const wearing = session("claude-agent", shown, "active", true);
      seed([wearing]);
      expect(draft(wearing)?.direction).toBe("hide");
      await confirmSwitch(wearing);
      expect(sessionAction).toHaveBeenLastCalledWith("claude-agent", "cutex/session/metadata/update", { avatar: null, expectedRevision: 3 }, "local");
    } finally {
      resetPortraitPacksForTest();
    }
  });
});
