// @vitest-environment jsdom
// cutex `session-avatar-pictures` (r304): an agent's picture avatar is uploaded on save where the host has the
// capability (older hosts keep the device-local picture), read through main's disk cache by host + version (cache
// hit / miss, a new version is a new read, the bytes must match the version), and drawn from that cache in every face.
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";

const bridge = vi.hoisted(() => ({ reads: [] as [string, string, string][], url: "data:image/webp;base64,UklGRg==" as string | null, peerReads: [] as string[][], peer: "ok" as "ok" | "none" | "502", peerPictures: false }));
vi.mock("../src/renderer/src/bridge", () => ({
  apiFor: (host: string) => ({
    agentAvatarPicture: async (sessionId: string, version: string) => { bridge.reads.push([host, sessionId, version]); return bridge.url ? { dataUrl: bridge.url } : null; },
    putAgentAvatar: vi.fn(),
    peerAgentAvatarPicture: async (peerId: string, sessionId: string, version: string) => {
      bridge.peerReads.push([host, peerId, sessionId, version]);
      if (bridge.peer === "502") throw new Error("peer_avatar_unavailable: the peer did not answer");
      return bridge.peer === "ok" ? { dataUrl: "data:image/png;base64,UEVFUg==" } : null;
    },
  }),
  api: {},
}));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/directorAvatars", () => ({ useDirectorAvatarUrl: () => null }));
vi.mock("../src/renderer/src/lib/avatarStylePreview", () => ({ useStyleAssignmentPreview: () => null }));
vi.mock("../src/renderer/src/lib/portraitPacks", () => ({ usePortraitPacks: () => ({ index: null }), portraitRefOf: () => null, portraitFor: () => null, usePortraitImage: () => null }));
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  return { useApp: create(() => ({ sidebar: null, byHost: {}, hosts: { active: "local" }, pinned: new Set<string>() })), featuresOf: () => new Set(bridge.peerPictures ? ["peer-agent-avatar-pictures"] : []), pinnedOn: () => new Set(), sidebarOf: (s: { sidebar: unknown }) => s.sidebar };
});

import { ImageCache } from "../src/main/imageCache";
import { readAgentPicture, withPictureAvatars } from "../src/main/agentAvatarPictures";
import { PeerDirectoryAvatar } from "../src/renderer/src/components/PeerAvatar";
import { withEffectiveAvatar } from "../src/renderer/src/lib/sessionAvatarShape";
import { useApp } from "../src/renderer/src/store";
import { Avatar } from "../src/renderer/src/components/Avatar";
import { resetRemotePictures } from "../src/renderer/src/lib/agentPictureRemote";
import { pictureToUpload, pictureUploadBody } from "../src/renderer/src/lib/agentPictureUpload";
import { newPictureAvatar, saveAgentPicture } from "../src/renderer/src/lib/agentPicture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** A minimal PNG of w × h (header only: pictureSize reads IHDR). */
function png(w: number, h: number, pad = 0): string {
  const b = Buffer.alloc(33 + pad);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write("IHDR", 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return `data:image/png;base64,${b.toString("base64")}`;
}

describe("main: read through the disk cache by host + version", () => {
  let root: string;
  beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "cutex-agent-avatar-")); });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });
  const a = { bytes: new Uint8Array([1, 2, 3, 4]), mime: "image/webp" }, b = { bytes: new Uint8Array([5, 6, 7]), mime: "image/png" };

  it("a miss reads once; hits (also after restart) do not; another host reads again", async () => {
    let reads = 0;
    const load = async () => { reads++; return a; };
    const cache = new ImageCache(root);
    const first = await readAgentPicture(cache, "host-1", sha(a.bytes), load);
    expect(first?.dataUrl).toBe(`data:image/webp;base64,${Buffer.from(a.bytes).toString("base64")}`);
    await readAgentPicture(cache, "host-1", sha(a.bytes), load);
    await readAgentPicture(new ImageCache(root), "host-1", sha(a.bytes), load);
    expect(reads).toBe(1);
    await readAgentPicture(cache, "host-2", sha(a.bytes), load);
    expect(reads).toBe(2);
  });
  it("a new version is a new read; bytes that do not match the version are refused", async () => {
    const cache = new ImageCache(root);
    let reads = 0;
    await readAgentPicture(cache, "host-1", sha(a.bytes), async () => { reads++; return a; });
    await readAgentPicture(cache, "host-1", sha(b.bytes), async () => { reads++; return b; });
    expect(reads).toBe(2);
    await expect(readAgentPicture(cache, "host-1", "f".repeat(64), async () => a)).rejects.toThrow(/sha256/);
    await expect(readAgentPicture(undefined, "host-1", "f".repeat(64), async () => a)).rejects.toThrow(/sha256/);
  });
  it("no image / not a version → null, no read", async () => {
    const load = vi.fn(async () => a);
    expect(await readAgentPicture(new ImageCache(root), "host-1", "nope", load)).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(await readAgentPicture(new ImageCache(root), "host-1", sha(a.bytes), async () => null)).toBeNull();
  });
});

describe("upload: gating and body", () => {
  afterEach(() => localStorage.clear());
  it("only on a host with session-avatar-pictures, only for a picture this device holds (new or old: the migration)", () => {
    const local = newPictureAvatar();
    saveAgentPicture(local, png(128, 128));
    const on = new Set(["session-avatar-pictures"]), off = new Set<string>();
    expect(pictureToUpload(on, local)).toBe(png(128, 128));
    expect(pictureToUpload(off, local)).toBeNull(); // older host: today's local picture
    expect(pictureToUpload(on, newPictureAvatar())).toBeNull(); // another device's picture: nothing to send
    expect(pictureToUpload(on, { kind: "picture", value: "a".repeat(64), version: "a".repeat(64) })).toBeNull(); // already in cutex
    expect(pictureToUpload(on, { kind: "emoji", value: "🦊" })).toBeNull();
  });
  it("a square 16–128 px PNG / JPEG / WebP up to 64 KiB goes up as it is; anything else is re-encoded", () => {
    expect(pictureUploadBody(png(128, 128))).toEqual({ contentType: "image/png", data: png(128, 128).split(",")[1] });
    expect(pictureUploadBody(png(16, 16))).not.toBeNull();
    expect(pictureUploadBody(png(128, 120))).toBeNull(); // not square
    expect(pictureUploadBody(png(256, 256))).toBeNull(); // too big
    expect(pictureUploadBody(png(8, 8))).toBeNull(); // too small
    expect(pictureUploadBody(png(128, 128, 64 * 1024))).toBeNull(); // > 64 KiB raw
    expect(pictureUploadBody("data:image/gif;base64,R0lGOD==")).toBeNull();
  });
});

describe("renderer: a cutex picture in every face, an old local picture as before", () => {
  let host: HTMLDivElement, root: Root;
  const V = "c".repeat(64);
  const session = (id: string, avatar: SessionResource["avatar"], model?: string) => ({ cutexSessionId: id, displayName: id, profile: "p", runtime: { backend: "codex", status: "online" }, runtimeDefaults: model ? { model } : null, native: { threadId: null, schema: null }, avatar, createdAt: "2026-11-01T00:00:00Z" }) as unknown as SessionResource;
  beforeEach(() => {
    bridge.reads.length = 0; bridge.url = "data:image/webp;base64,UklGRg==";
    resetRemotePictures();
    useApp.setState({ sidebar: { active: [], retired: [], projects: null, hostRows: {} }, byHost: { remote: { sidebar: { active: [session("pa", { kind: "picture", value: V, version: V })], retired: [], projects: null, hostRows: {} } } }, hosts: { active: "local" } } as never);
    host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); });
  const img = () => host.querySelector("img")?.getAttribute("src") ?? null;

  it("reads the version from the agent's host once for every face, and draws it", async () => {
    await act(async () => root.render(h("div", null, h(Avatar, { name: "pa", seed: "pa", size: 20 }), h(Avatar, { name: "pa", seed: "pa", size: 28 }))));
    await act(async () => {});
    expect(bridge.reads).toEqual([["remote", "pa", V]]);
    expect(img()).toBe(bridge.url);
  });
  it("uses the specified host for a repeated session ID and falls back to a letter when its row is gone", async () => {
    const focusVersion = "e".repeat(64);
    const local = { active: [session("pa", { kind: "picture", value: focusVersion, version: focusVersion }, "claude-opus-4-6")], retired: [], projects: null, hostRows: {} };
    const remote = { active: [session("pa", { kind: "picture", value: V, version: V }, "gpt-5.5")], retired: [], projects: null, hostRows: {} };
    useApp.setState({ sidebar: local, byHost: { remote: { sidebar: remote } } } as never);
    const frame = () => host.querySelector("[data-avatar-frame]")?.getAttribute("data-avatar-frame");
    await act(async () => root.render(h(Avatar, { name: "pa", seed: "pa", hostId: "remote", size: 20 })));
    expect(bridge.reads).toEqual([["remote", "pa", V]]);
    expect(img()).toBe(bridge.url);
    expect(frame()).toBe("openai");

    await act(async () => useApp.setState({ sidebar: remote, byHost: { local: { sidebar: local } }, hosts: { active: "remote" } } as never));
    expect(img()).toBe(bridge.url);
    expect(frame()).toBe("openai");

    await act(async () => useApp.setState({ sidebar: null } as never));
    expect(img()).toBeNull();
    expect(host.querySelector('[data-avatar="letter"]')).not.toBeNull();
    expect(frame()).toBeUndefined();
    expect(bridge.reads).toEqual([["remote", "pa", V]]);
  });
  it("a new version reads again", async () => {
    await act(async () => root.render(h(Avatar, { name: "pa", seed: "pa", size: 20 })));
    await act(async () => {});
    const W = "d".repeat(64);
    await act(async () => useApp.setState({ byHost: { remote: { sidebar: { active: [session("pa", { kind: "picture", value: W, version: W })], retired: [], projects: null, hostRows: {} } } } } as never));
    await act(async () => {});
    expect(bridge.reads.map((r) => r[2])).toEqual([V, W]);
  });
  it("an old device-local picture still draws from this device, without a read", async () => {
    const local = newPictureAvatar();
    saveAgentPicture(local, png(128, 128));
    await act(async () => root.render(h(Avatar, { name: "x", seed: "x", avatar: local, size: 20 })));
    expect(img()).toBe(png(128, 128));
    expect(bridge.reads).toEqual([]);
  });
});

describe("one avatar shape (contract after the r47 review)", () => {
  const V = "e".repeat(64), P = { kind: "picture" as const, value: V, version: V }, E = { kind: "emoji" as const, value: "🦊" };
  const row = (id: string, more: object) => ({ cutexSessionId: id, ...more }) as unknown as SessionResource;
  it("main: an opted-in read (picture + avatarFallback) and a shared record (avatarPicture) both become the picture with its fallback", () => {
    const legacy = row("c", { avatar: E });
    const snap = { active: [row("a", { avatar: P, avatarFallback: E }), row("b", { avatar: E, avatarPicture: P }), legacy], retired: [] as SessionResource[] };
    const out = withPictureAvatars(snap);
    expect(out.active.map((s) => s.avatar)).toEqual([{ ...P, fallback: E }, { ...P, fallback: E }, E]);
    expect(out.active[2]).toBe(legacy);
    expect("avatarPicture" in out.active[1]! || "avatarFallback" in out.active[0]!).toBe(false);
    const plain = { active: [legacy], retired: [] as SessionResource[] };
    expect(withPictureAvatars(plain)).toBe(plain); // nothing to change: same objects
  });
  it("renderer store patches (metadata RPC results): avatarPicture wins; null clears; legacy fields untouched", () => {
    expect(withEffectiveAvatar({ avatar: E, avatarPicture: P, note: "n" })).toEqual({ avatar: { ...P, fallback: E }, note: "n" });
    expect(withEffectiveAvatar({ avatar: E, avatarPicture: null })).toEqual({ avatar: E });
    const f = { displayName: "x" };
    expect(withEffectiveAvatar(f)).toBe(f);
  });
});

describe("renderer: the fallback when the picture cannot be read", () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { resetRemotePictures(); bridge.reads.length = 0; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); bridge.url = "data:image/webp;base64,UklGRg=="; });
  it("draws the legacy avatar when the host has no image for the version", async () => {
    bridge.url = null;
    const V = "f".repeat(64);
    await act(async () => root.render(h(Avatar, { name: "pa", seed: "pa", avatar: { kind: "picture", value: V, version: V, fallback: { kind: "emoji", value: "🦊" } }, size: 20 })));
    await act(async () => {});
    expect(bridge.reads.length).toBe(1);
    const face = host.querySelector<HTMLElement>("[data-avatar]")!;
    expect(face.dataset.avatar).toBe("emoji");
  });
});

describe("peer agents' pictures through this host (peer-agent-avatar-pictures)", () => {
  const V = "e".repeat(64);
  const agent = { cutexSessionId: "p1", name: "Remote", short: "p1", status: "idle", runtime: "codex", avatar: { kind: "emoji" as const, value: "🦉" }, avatarPicture: { kind: "picture" as const, value: V, version: V } };

  it("main caches per (peer, version), checked against the SHA-256; a failed read is not cached", async () => {
    const root = await mkdtemp(join(tmpdir(), "cutex-peer-avatar-"));
    try {
      const pic = { bytes: new Uint8Array([9, 8, 7]), mime: "image/png" };
      const cache = new ImageCache(root);
      let reads = 0;
      const load = async () => { reads++; return pic; };
      await readAgentPicture(cache, "host-1", sha(pic.bytes), load, ["peer-agent-avatar", "peer-a"]);
      await readAgentPicture(cache, "host-1", sha(pic.bytes), load, ["peer-agent-avatar", "peer-a"]);
      expect(reads).toBe(1);
      await readAgentPicture(cache, "host-1", sha(pic.bytes), load, ["peer-agent-avatar", "peer-b"]);
      expect(reads).toBe(2);
      let fail = true;
      const flaky = async () => { reads++; if (fail) throw new Error("peer_avatar_unavailable"); return pic; };
      await expect(readAgentPicture(cache, "host-1", sha(pic.bytes), flaky, ["peer-agent-avatar", "peer-c"])).rejects.toThrow();
      fail = false;
      expect((await readAgentPicture(cache, "host-1", sha(pic.bytes), flaky, ["peer-agent-avatar", "peer-c"]))?.dataUrl).toMatch(/^data:image\/png;/);
      await expect(readAgentPicture(cache, "host-1", "f".repeat(64), async () => pic, ["peer-agent-avatar", "peer-d"])).rejects.toThrow(/sha256/);
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  describe("the face", () => {
    let el: HTMLDivElement, root: Root;
    beforeEach(() => { bridge.peerReads.length = 0; bridge.peer = "ok"; bridge.peerPictures = true; resetRemotePictures(); el = document.createElement("div"); document.body.append(el); root = createRoot(el); });
    afterEach(() => { act(() => root.unmount()); el.remove(); bridge.peerPictures = false; });
    const face = (row: { avatarPicture?: typeof agent.avatarPicture | null } = agent) => h(PeerDirectoryAvatar, { hostId: "local", peerId: "peer-a", agent: row as never, name: "Remote", size: 16 });
    const img = () => el.querySelector("img")?.getAttribute("src") ?? null;
    const remount = async () => { await act(async () => root.render(h("div"))); await act(async () => root.render(face())); await act(async () => {}); };

    it("uses the legacy avatar unless a picture version and the host capability are both present", async () => {
      bridge.peerPictures = false;
      await act(async () => root.render(face()));
      expect(el.querySelector('[data-avatar="emoji"] img[alt="owl"]')).not.toBeNull();
      expect(bridge.peerReads).toEqual([]);
      bridge.peerPictures = true;
      await act(async () => root.render(h("div", null, face({ ...agent, avatarPicture: null }), face({ ...agent, avatarPicture: undefined }))));
      expect(el.querySelectorAll('[data-avatar="emoji"] img[alt="owl"]')).toHaveLength(2);
      expect(bridge.peerReads).toEqual([]);
    });

    it("reads through the host once and draws it", async () => {
      await act(async () => root.render(h("div", null, face(), face())));
      await act(async () => {});
      expect(bridge.peerReads).toEqual([["local", "peer-a", "p1", V]]);
      expect(img()).toBe("data:image/png;base64,UEVFUg==");
    });
    it("404 / 403 (no image): the letter, remembered", async () => {
      bridge.peer = "none";
      await act(async () => root.render(face()));
      await act(async () => {});
      expect(img()).not.toBe("data:image/png;base64,UEVFUg==");
      await remount();
      expect(bridge.peerReads).toHaveLength(1);
    });
    it("502 peer_avatar_unavailable: the letter now, read again later (never cached as a failure)", async () => {
      bridge.peer = "502";
      await act(async () => root.render(face()));
      await act(async () => {});
      expect(img()).not.toBe("data:image/png;base64,UEVFUg==");
      bridge.peer = "ok";
      await remount();
      expect(bridge.peerReads).toHaveLength(2);
      expect(img()).toBe("data:image/png;base64,UEVFUg==");
    });
  });
});
