// cutex session-avatar-pictures (contract after the r47 review, v3): mutation replies that embed a session resource
// (rename, Profile switch, bulk archive, …) keep the legacy `avatar` and put the picture in `avatarPicture`. Whatever
// enters the store goes through one normaliser (lib/sessionAvatarShape), so such a reply never overwrites the picture.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useApp } from "../src/renderer/src/store";
import { sendRename } from "../src/renderer/src/lib/agentRename";
import { withPictureAvatar } from "../src/main/agentAvatarPictures";

const V = "b".repeat(64);
const PICTURE = { kind: "picture" as const, value: V, version: V };
const LEGACY = { kind: "emoji" as const, value: "🦊" };
const api = vi.hoisted(() => ({
  renameFormalAgent: vi.fn(),
  sidebar: vi.fn(async () => { throw new Error("offline"); }),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, onEvent: () => () => {} }));

const avatarOf = () => (useApp.getState().sidebar!.active[0] as { avatar: unknown }).avatar;

beforeEach(() => {
  useApp.setState({ hosts: null, features: new Set(["session-avatar-pictures"]), sidebar: { active: [{ cutexSessionId: "a", displayName: "A", lifecycle: "active", revision: 3, avatar: { ...PICTURE, fallback: LEGACY }, avatarMode: "fixed" }], retired: [], hostRows: {} } as never });
});

describe("a rename reply does not overwrite the picture", () => {
  it("the reply's legacy avatar stays the fallback; the picture in avatarPicture stays drawn", async () => {
    const reply = { cutexSessionId: "a", displayName: "B", lifecycle: "active", revision: 4, avatar: LEGACY, avatarPicture: PICTURE, avatarMode: "fixed" };
    api.renameFormalAgent.mockResolvedValueOnce({ ok: true, event: { oldName: "A", newName: "B" }, replayed: false, session: reply });
    const out = await sendRename("local", "a", { requestId: "rename-1", expectedRevision: 3, name: "B" });
    expect(out.ok).toBe(true);
    const s = useApp.getState().sidebar!.active[0] as unknown as Record<string, unknown>;
    expect(s.displayName).toBe("B");
    expect(avatarOf()).toEqual({ ...PICTURE, fallback: LEGACY });
    expect("avatarPicture" in s).toBe(false);
  });

  it("a reply with a null avatarPicture clears the picture", () => {
    useApp.getState().patchSessionResource("a", "local", { revision: 5, avatar: LEGACY, avatarPicture: null } as never);
    expect(avatarOf()).toEqual(LEGACY);
  });

  it("a patch that says nothing about the avatar, or an already shaped picture, keeps it", () => {
    useApp.getState().patchSessionResource("a", "local", { displayName: "C" });
    expect(avatarOf()).toEqual({ ...PICTURE, fallback: LEGACY });
    useApp.getState().patchSessionResource("a", "local", { avatar: { ...PICTURE, fallback: LEGACY } } as never);
    expect(avatarOf()).toEqual({ ...PICTURE, fallback: LEGACY });
  });

  it("main shapes the rename reply's session the same way (and leaves a shaped one as it is)", () => {
    const reply = { cutexSessionId: "a", avatar: LEGACY, avatarPicture: PICTURE } as never;
    expect((withPictureAvatar(reply) as { avatar: unknown }).avatar).toEqual({ ...PICTURE, fallback: LEGACY });
    const shaped = { cutexSessionId: "a", avatar: { ...PICTURE, fallback: LEGACY } } as never;
    expect(withPictureAvatar(shaped)).toBe(shaped);
    expect(withPictureAvatar(null)).toBeNull();
  });
});
