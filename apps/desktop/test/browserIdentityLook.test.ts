// 浏览器身份 look (owner 2026-12-02 「颜色候选太少且没有自定义…不能选择图标或者上传图片吗？」): fourteen presets and the
// owner's own `#rrggbb`; a mark that is the initial, an icon or a picture main squares and keeps in userData (handed over as
// a data URL); older hosts get the nearest of r297's six colours while this desktop keeps its own.
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Session } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BROWSER_IDENTITY_COLORS, BROWSER_IDENTITY_LOOK_FEATURE, browserIdentitySyncColor, DEFAULT_BROWSER_IDENTITY_ID as DEFAULT_ID,
  isBrowserIdentityColor, parseBrowserIdentityRequest,
} from "../src/shared/browserIdentity";
import { BrowserIdentities, type BrowserIdentityDirectory } from "../src/main/browser/identity/identities";
import { BROWSER_IDENTITY_IMAGE_DIR, BrowserIdentityImages } from "../src/main/browser/identity/images";
import { BrowserIdentitySync, parseBrowserIdentityDirectory, type BrowserIdentitySyncTarget } from "../src/main/browser/identity/sync";

vi.mock("electron", () => ({ clipboard: { writeText: vi.fn(), readText: vi.fn(() => ""), clear: vi.fn() }, dialog: {}, BrowserWindow: class {} }));

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const PNG = (n: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16, n)]);
/** Stands for nativeImage: "img:<n>" decodes to a fixed PNG, anything else does not. */
const square = (bytes: Buffer) => (bytes.toString().startsWith("img:") ? PNG(Number(bytes.toString().slice(4))) : null);

function fixture(pick: () => Promise<string | null> = async () => null) {
  const userData = mkdtempSync(join(tmpdir(), "cutex-browser-identity-look-"));
  roots.push(userData);
  const fakeSession = { getCacheSize: vi.fn(async () => 0), cookies: { get: vi.fn(async () => []) }, clearData: vi.fn(async () => {}), clearStorageData: vi.fn(async () => {}), clearCache: vi.fn(async () => {}), clearAuthCache: vi.fn(async () => {}) };
  const options = {
    userData, sessionData: userData, hostIds: () => ["local"], tabs: () => [], session: () => fakeSession as unknown as Session,
    close: vi.fn(), revoke: vi.fn(), forgetAdmissions: vi.fn(), forgetHostAdmissions: vi.fn(), reload: vi.fn(),
    dropIdentity: vi.fn(async () => {}), dropHost: vi.fn(async () => {}), retentionChanged: vi.fn(), emit: vi.fn(), directoryChanged: vi.fn(),
    images: new BrowserIdentityImages(userData, square), pickImageFile: pick,
  };
  const file = (name: string, text: string) => { const path = join(userData, name); writeFileSync(path, text); return path; };
  return { userData, options, file, ids: new BrowserIdentities(options) };
}
const directory = (over: Partial<BrowserIdentityDirectory> = {}): BrowserIdentityDirectory => ({ desktopRegistered: true, syncEnabled: true, revision: 1, identities: [], deleted: [], peers: [], ...over });

describe("the contract", () => {
  it("has 14 presets readable on both themes and takes the owner's own lowercase #rrggbb", () => {
    expect(BROWSER_IDENTITY_COLORS).toHaveLength(14);
    expect(BROWSER_IDENTITY_COLORS).not.toContain("red");
    expect(BROWSER_IDENTITY_COLORS).not.toContain("emerald");
    expect(["#2a9d8f", "lime", "stone"].every(isBrowserIdentityColor)).toBe(true);
    expect(["#2A9D8F", "#abc", "red", "2a9d8f"].some(isBrowserIdentityColor)).toBe(false);
  });

  it("parses look changes strictly; a look alone is an update", () => {
    expect(parseBrowserIdentityRequest({ op: "create", name: "Shop", color: "#e07a5f", look: { kind: "icon", icon: "shopping-cart" } }))
      .toEqual({ op: "create", name: "Shop", color: "#e07a5f", look: { kind: "icon", icon: "shopping-cart" } });
    expect(parseBrowserIdentityRequest({ op: "update", id: "aabbccdd", expectedRevision: 2, look: { kind: "image", token: "f".repeat(32) } }))
      .toEqual({ op: "update", id: "aabbccdd", expectedRevision: 2, look: { kind: "image", token: "f".repeat(32) } });
    expect(parseBrowserIdentityRequest({ op: "pickImage" })).toEqual({ op: "pickImage" });
    for (const look of [{ kind: "icon", icon: "skull" }, { kind: "image", src: "data:image/png;base64,AA" }, { kind: "image", token: "x" }, { kind: "initial", extra: 1 }]) {
      expect(() => parseBrowserIdentityRequest({ op: "update", id: "aabbccdd", expectedRevision: 2, look })).toThrow();
    }
    expect(() => parseBrowserIdentityRequest({ op: "pickImage", path: "C:\\x.png" })).toThrow();
  });

  it("an older host's colour: each preset's fixed match, a custom colour's nearest hue, greys → slate", () => {
    expect(["teal", "cyan", "sky", "blue", "fuchsia", "amber", "yellow", "lime", "stone"].map((c) => browserIdentitySyncColor(c as never)))
      .toEqual(["teal", "teal", "indigo", "indigo", "pink", "orange", "orange", "teal", "slate"]);
    expect(["#00aa99", "#3355ff", "#ff66cc", "#ff8800", "#8833ff", "#888888", "#111111"].map((c) => browserIdentitySyncColor(c as never)))
      .toEqual(["teal", "indigo", "pink", "orange", "violet", "slate", "slate"]);
  });
});

describe("pictures in main", () => {
  it("the native picker's file is squared, held under a one-use token, stored for the identity and shown as a data URL", async () => {
    const f = fixture();
    const path = f.file("me.jpg", "img:7");
    f.options.pickImageFile = async () => path;
    const picked = await f.ids.pickImage();
    expect(picked!.token).toMatch(/^[a-f0-9]{32}$/);
    expect(picked!.src).toBe(`data:image/png;base64,${PNG(7).toString("base64")}`);
    const view = await f.ids.create("Family", "#e07a5f", undefined, { kind: "image", token: picked!.token });
    expect(view.look).toEqual({ kind: "image", src: picked!.src });
    expect(existsSync(join(f.userData, BROWSER_IDENTITY_IMAGE_DIR, `${view.id}.png`))).toBe(true);
    // Used once.
    await expect(f.ids.update(view.id, 1, { look: { kind: "image", token: picked!.token } })).rejects.toThrow("browser_identity_image_expired");
    // Survives a restart (read from the file, checked against the stored hash).
    expect(new BrowserIdentities({ ...f.options, images: new BrowserIdentityImages(f.userData, square) }).state().identities.find((i) => i.id === view.id)!.look)
      .toEqual({ kind: "image", src: picked!.src });
    f.options.pickImageFile = async () => null;
    await expect(f.ids.pickImage()).resolves.toBeNull(); // Cancelled.
  });

  it("refuses what is not a decodable picture, too large, or a link; a main without pictures says unsupported", async () => {
    const f = fixture();
    const images = new BrowserIdentityImages(f.userData, square);
    await expect(images.read(f.file("note.txt", "hello"))).rejects.toThrow("browser_identity_image_unsupported");
    await expect(images.read(join(f.userData, "missing.png"))).rejects.toThrow("browser_identity_image_unreadable");
    const target = f.file("real.png", "img:1"), link = join(f.userData, "link.png");
    let linked = true;
    try { symlinkSync(target, link); } catch { linked = false; } // Windows without the privilege: skip that part.
    if (linked) await expect(images.read(link)).rejects.toThrow("browser_identity_image_unreadable");
    const big = new BrowserIdentityImages(f.userData, () => Buffer.concat([PNG(1), Buffer.alloc(64 * 1024)]));
    await expect(big.read(target)).rejects.toThrow("browser_identity_image_too_large");
    const bare = new BrowserIdentities({ ...f.options, images: undefined, pickImageFile: undefined });
    await expect(bare.pickImage()).rejects.toThrow("unsupported_operation");
  });

  it("another mark or removing the identity deletes its picture; icons and the initial need no file", async () => {
    const f = fixture();
    f.options.pickImageFile = async () => f.file("a.png", "img:3");
    const work = await f.ids.create("Work", "blue", undefined, { kind: "icon", icon: "briefcase" });
    expect(work.look).toEqual({ kind: "icon", icon: "briefcase" });
    const picked = (await f.ids.pickImage())!;
    const withPicture = await f.ids.update(work.id, 1, { look: { kind: "image", token: picked.token } });
    const file = join(f.userData, BROWSER_IDENTITY_IMAGE_DIR, `${work.id}.png`);
    expect(existsSync(file)).toBe(true);
    const plain = await f.ids.update(work.id, withPicture.revision, { look: { kind: "initial" }, initial: "W" });
    expect(plain.look).toBeUndefined();
    expect(existsSync(file)).toBe(false);
    const again = await f.ids.update(work.id, plain.revision, { look: { kind: "image", token: (await f.ids.pickImage())!.token } });
    expect(existsSync(file)).toBe(true);
    await f.ids.remove(again.id);
    expect(existsSync(file)).toBe(false);
    // The default 个人 takes a look too, and a colour (2026-12-02 bug).
    const me = await f.ids.update(DEFAULT_ID, 0, { color: "#2a9d8f", look: { kind: "icon", icon: "house" } });
    expect(me).toMatchObject({ color: "#2a9d8f", look: { kind: "icon", icon: "house" } });
  });
});

describe("sync with older and newer hosts", () => {
  const host = (features: string[], answer: (body: { kind: string; color?: string }) => BrowserIdentityDirectory) => {
    const calls: { route: string; body: unknown }[] = [];
    const target: BrowserIdentitySyncTarget = {
      hostId: "local", epoch: "e1", instanceId: "inst",
      client: {
        capabilities: async () => ({ featureList: ["browser-identity-sync-v1", ...features] }),
        browserIdentities: async (_method, route, body) => { calls.push({ route, body }); return route === "mutations" ? answer(body as never) : directory({ identities: [{ id: DEFAULT_ID, name: "个人", color: null, revision: 1 }] }); },
      },
    };
    return { target, calls };
  };

  it("an older host gets the nearest of its six colours; its answer leaves this desktop's own colour", async () => {
    const f = fixture();
    f.ids.applyDirectory(directory({ identities: [{ id: DEFAULT_ID, name: "个人", color: null, revision: 1 }] }));
    for (const e of f.ids.directoryOutbox()) f.ids.directoryOutboxUpdate(e.mutationId, null);
    const shop = await f.ids.create("Shop", "#e07a5f", undefined, { kind: "icon", icon: "shopping-cart" });
    let remote = directory({ identities: [{ id: DEFAULT_ID, name: "个人", color: null, revision: 1 }] });
    const old = host([], (body) => {
      if (body.kind === "create") remote = { ...remote, identities: [...remote.identities, { id: shop.id, name: "Shop", color: body.color as "orange", revision: 1 }] };
      return remote;
    });
    const sync = new BrowserIdentitySync({ targets: () => [old.target], proof: () => ({ publicKey: "pk", signature: "sig" }), local: f.ids, ownerGesture: () => false, emit: vi.fn() });
    await sync.refreshAll();
    expect(old.calls.find((c) => c.route === "mutations")!.body).toMatchObject({ kind: "create", id: shop.id, color: "orange" });
    expect(old.calls.find((c) => c.route === "mutations")!.body).not.toHaveProperty("look"); // Marks stay on this desktop.
    expect(f.ids.state().identities.find((i) => i.id === shop.id)).toMatchObject({ color: "#e07a5f", look: { kind: "icon", icon: "shopping-cart" } });
    // Someone picks another colour elsewhere: that one is taken.
    f.ids.applyDirectory({ ...remote, identities: remote.identities.map((r) => (r.id === shop.id ? { ...r, color: "violet", revision: 2 } : r)) });
    expect(f.ids.state().identities.find((i) => i.id === shop.id)!.color).toBe("violet");
  });

  it(`a host with ${BROWSER_IDENTITY_LOOK_FEATURE} gets the colour as it is`, async () => {
    const f = fixture();
    f.ids.applyDirectory(directory({ identities: [{ id: DEFAULT_ID, name: "个人", color: null, revision: 1 }] }));
    for (const e of f.ids.directoryOutbox()) f.ids.directoryOutboxUpdate(e.mutationId, null);
    await f.ids.update(DEFAULT_ID, f.ids.state().identities[0]!.revision, { color: "lime" });
    const fresh = host([BROWSER_IDENTITY_LOOK_FEATURE], () => directory({ identities: [{ id: DEFAULT_ID, name: "个人", color: "lime" as never, revision: 2 }] }));
    const sync = new BrowserIdentitySync({ targets: () => [fresh.target], proof: () => ({ publicKey: "pk", signature: "sig" }), local: f.ids, ownerGesture: () => false, emit: vi.fn() });
    await sync.refreshAll();
    expect(fresh.calls.find((c) => c.route === "mutations")!.body).toMatchObject({ kind: "update", id: DEFAULT_ID, color: "lime" });
    expect(f.ids.state().identities[0]!.color).toBe("lime");
  });
});

// cutex r312 `browser-identity-look-v1` (d141a6e5): an icon travels with create / update and comes back on directory rows
// (unset: omitted; cleared: {kind:"initial"}); a picture stays on this desktop; an older host never sees `look`.
describe("icons across hosts", () => {
  const attached = () => {
    const f = fixture();
    f.ids.applyDirectory(directory({ identities: [{ id: DEFAULT_ID, name: "个人", color: null, revision: 1 }] }));
    for (const e of f.ids.directoryOutbox()) f.ids.directoryOutboxUpdate(e.mutationId, null);
    return f;
  };
  const host = (features: string[]) => {
    const calls: Record<string, unknown>[] = [];
    let remote = directory({ identities: [{ id: DEFAULT_ID, name: "个人", color: null, revision: 1 }] });
    const target: BrowserIdentitySyncTarget = {
      hostId: "local", epoch: "e1", instanceId: "inst",
      client: {
        capabilities: async () => ({ featureList: ["browser-identity-sync-v1", ...features] }),
        browserIdentities: async (_method, route, raw) => {
          if (route !== "mutations") return remote;
          const body = raw as { kind: string; id: string; name?: string; color?: string; look?: { kind: string; icon?: string } };
          calls.push(body);
          const look = body.look ? { look: body.look } : {};
          if (body.kind === "create") remote = { ...remote, identities: [...remote.identities, { id: body.id, name: body.name!, color: body.color as "teal", ...look, revision: 1 } as never] };
          else remote = { ...remote, identities: remote.identities.map((r) => (r.id === body.id ? { ...r, ...(body.name ? { name: body.name } : {}), ...(body.color ? { color: body.color as "teal" } : {}), ...look, revision: r.revision + 1 } as never : r)) };
          return remote;
        },
      },
    };
    return { target, calls };
  };
  const syncWith = (f: ReturnType<typeof fixture>, h: ReturnType<typeof host>) =>
    new BrowserIdentitySync({ targets: () => [h.target], proof: () => ({ publicKey: "pk", signature: "sig" }), local: f.ids, ownerGesture: () => false, emit: vi.fn() });
  const row = (f: ReturnType<typeof fixture>, id: string) => f.ids.state().identities.find((i) => i.id === id)!;

  it("a host with the feature gets the icon on create and on update; a picture sends {kind:'initial'}", async () => {
    const f = attached();
    f.options.pickImageFile = async () => f.file("a.png", "img:2");
    const h = host([BROWSER_IDENTITY_LOOK_FEATURE]);
    const sync = syncWith(f, h);
    const shop = await f.ids.create("Shop", "#e07a5f", undefined, { kind: "icon", icon: "shopping-cart" });
    await sync.refreshAll();
    expect(h.calls.at(-1)).toMatchObject({ kind: "create", id: shop.id, look: { kind: "icon", icon: "shopping-cart" } });
    await f.ids.update(shop.id, row(f, shop.id).revision, { look: { kind: "icon", icon: "wallet" } });
    await sync.refreshAll();
    expect(h.calls.at(-1)).toMatchObject({ kind: "update", id: shop.id, look: { kind: "icon", icon: "wallet" } });
    expect(h.calls.at(-1)).not.toHaveProperty("name");
    // A picture is this desktop's own: the directory clears the icon, and the answer leaves the picture here.
    await f.ids.update(shop.id, row(f, shop.id).revision, { look: { kind: "image", token: (await f.ids.pickImage())!.token } });
    await sync.refreshAll();
    expect(h.calls.at(-1)).toMatchObject({ kind: "update", look: { kind: "initial" } });
    expect(row(f, shop.id).look).toMatchObject({ kind: "image" });
    // Picture → 首字: both are the initial there, nothing to send.
    const n = h.calls.length;
    await f.ids.update(shop.id, row(f, shop.id).revision, { look: { kind: "initial" } });
    await sync.refreshAll();
    expect(h.calls).toHaveLength(n);
    // A new identity with no icon is created without `look` (unset there).
    const plain = await f.ids.create("Plain", "teal");
    await sync.refreshAll();
    expect(h.calls.at(-1)).toMatchObject({ kind: "create", id: plain.id });
    expect(h.calls.at(-1)).not.toHaveProperty("look");
  });

  it("an older host never sees `look`; an icon-only change is not sent there; the icon stays on this desktop", async () => {
    const f = attached();
    const h = host([]);
    const sync = syncWith(f, h);
    const shop = await f.ids.create("Shop", "teal", undefined, { kind: "icon", icon: "shopping-cart" });
    await f.ids.update(shop.id, row(f, shop.id).revision, { look: { kind: "icon", icon: "wallet" } });
    await sync.refreshAll();
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]).toMatchObject({ kind: "create", id: shop.id });
    expect(h.calls[0]).not.toHaveProperty("look");
    await f.ids.update(shop.id, row(f, shop.id).revision, { look: { kind: "icon", icon: "star" } });
    await sync.refreshAll();
    expect(h.calls).toHaveLength(1);
    expect(f.ids.directoryOutbox()).toHaveLength(0);
    expect(row(f, shop.id).look).toEqual({ kind: "icon", icon: "star" });
  });

  it("merges a row's look: an icon is taken (over a picture too); 'initial' clears an icon, keeps a picture; omitted or unknown keeps this desktop's", async () => {
    const f = attached();
    f.options.pickImageFile = async () => f.file("a.png", "img:4");
    const a = await f.ids.create("A", "teal", undefined, { kind: "icon", icon: "star" });
    const b = await f.ids.create("B", "teal", undefined, { kind: "image", token: (await f.ids.pickImage())!.token });
    for (const e of f.ids.directoryOutbox()) f.ids.directoryOutboxUpdate(e.mutationId, null);
    const rows = (lookA: unknown, lookB: unknown, rev: number) => directory({ identities: [
      { id: DEFAULT_ID, name: "个人", color: null, revision: 1 },
      { id: a.id, name: "A", color: "teal", ...(lookA ? { look: lookA } : {}), revision: rev },
      { id: b.id, name: "B", color: "teal", ...(lookB ? { look: lookB } : {}), revision: rev },
    ] as never });
    f.ids.applyDirectory(rows(undefined, undefined, 1));
    expect([row(f, a.id).look, row(f, b.id).look?.kind]).toEqual([{ kind: "icon", icon: "star" }, "image"]);
    f.ids.applyDirectory(rows({ kind: "icon", icon: "not-an-icon-here" }, { kind: "initial" }, 2));
    expect([row(f, a.id).look, row(f, b.id).look?.kind]).toEqual([{ kind: "icon", icon: "star" }, "image"]);
    f.ids.applyDirectory(rows({ kind: "initial" }, { kind: "icon", icon: "heart" }, 3));
    expect([row(f, a.id).look, row(f, b.id).look]).toEqual([undefined, { kind: "icon", icon: "heart" }]);
    expect(existsSync(join(f.userData, BROWSER_IDENTITY_IMAGE_DIR, `${b.id}.png`))).toBe(false);
    // A new identity from elsewhere arrives with its icon.
    f.ids.applyDirectory(directory({ identities: [...rows(undefined, undefined, 3).identities, { id: "0f0f0f0f", name: "New", color: "pink", look: { kind: "icon", icon: "house" }, revision: 1 } as never] }));
    expect(row(f, "0f0f0f0f").look).toEqual({ kind: "icon", icon: "house" });
    expect(f.ids.directoryOutbox()).toHaveLength(0);
  });

  it("the first directory pushes this desktop's icons, the default's too; a conflict retry keeps the icon", async () => {
    const f = fixture();
    await f.ids.update(DEFAULT_ID, 0, { look: { kind: "icon", icon: "house" } });
    const work = await f.ids.create("Work", "blue", undefined, { kind: "icon", icon: "briefcase" });
    f.ids.applyDirectory(directory({ identities: [] }));
    expect(f.ids.directoryOutbox().map((e) => [e.kind, e.id, e.look])).toEqual([
      ["update", DEFAULT_ID, { kind: "icon", icon: "house" }], ["create", work.id, { kind: "icon", icon: "briefcase" }]]);
    for (const e of f.ids.directoryOutbox()) f.ids.directoryOutboxUpdate(e.mutationId, null);
    await f.ids.update(work.id, row(f, work.id).revision, { look: { kind: "icon", icon: "wallet" } });
    let first = true;
    const calls: Record<string, unknown>[] = [];
    const remote = directory({ identities: [{ id: work.id, name: "Work", color: "blue", revision: 3 }] });
    const target: BrowserIdentitySyncTarget = {
      hostId: "local", epoch: "e1", instanceId: "inst",
      client: {
        capabilities: async () => ({ featureList: ["browser-identity-sync-v1", BROWSER_IDENTITY_LOOK_FEATURE] }),
        browserIdentities: async (_m, route, body) => {
          if (route !== "mutations") return remote;
          calls.push(body as never);
          if (first) { first = false; throw Object.assign(Error("conflict"), { code: "revision_conflict", status: 409 }); }
          return remote;
        },
      },
    };
    await new BrowserIdentitySync({ targets: () => [target], proof: () => ({ publicKey: "pk", signature: "sig" }), local: f.ids, ownerGesture: () => false, emit: vi.fn() }).refreshAll();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ kind: "update", id: work.id, expectedRevision: 3, look: { kind: "icon", icon: "wallet" } });
    expect(calls[1]!.mutationId).not.toBe(calls[0]!.mutationId);
  });

  it("reads a row's look leniently: the initial or a well-formed icon name; anything else reads as unset", () => {
    const parsed = parseBrowserIdentityDirectory({ desktopRegistered: true, syncEnabled: true, revision: 1, deleted: [], peers: [], identities: [
      { id: "aaaaaaaa", name: "A", color: "teal", look: { kind: "icon", icon: "wallet" }, revision: 1 },
      { id: "bbbbbbbb", name: "B", color: "teal", look: { kind: "initial" }, revision: 1 },
      { id: "cccccccc", name: "C", color: "teal", look: { kind: "icon", icon: "Bad Name" }, revision: 1 },
      { id: "dddddddd", name: "D", color: "teal", look: { kind: "image", hash: "x" }, revision: 1 },
      { id: "eeeeeeee", name: "E", color: "teal", revision: 1 },
    ] });
    expect(parsed.identities.map((r) => r.look)).toEqual([{ kind: "icon", icon: "wallet" }, { kind: "initial" }, undefined, undefined, undefined]);
    expect(parsed.identities[4]).not.toHaveProperty("look");
  });
});
