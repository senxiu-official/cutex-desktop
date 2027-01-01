import { join, resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { otherLoginBase, previousLoginTarget, rememberLoginTarget, verifyOtherInstall } from "../src/main/loginOwnership";

const fs = vi.hoisted(() => ({
  dirs: new Map<string, { dev: bigint; ino: bigint; birthtimeNs: bigint }>(),
  files: new Map<string, string>(),
  links: new Map<string, string>(),
  writes: [] as string[],
}));
vi.mock("node:fs", () => ({
  lstatSync(path: string) {
    if (fs.links.has(path)) return { isSymbolicLink: () => true };
    const dir = fs.dirs.get(path);
    if (dir) return { ...dir, isDirectory: () => true };
    if (fs.files.has(path)) return { size: fs.files.get(path)!.length, isFile: () => true };
    return undefined;
  },
  realpathSync: (path: string) => fs.links.get(path) ?? path,
  readFileSync(path: string) { return fs.files.get(path); },
  writeFileSync(path: string, text: string, opts: object) {
    expect(opts).toEqual({ flag: "wx", mode: 0o600 });
    fs.writes.push(path);
    fs.files.set(path, text);
  },
  renameSync(old: string, next: string) {
    fs.files.set(next, fs.files.get(old)!);
    fs.files.delete(old);
  },
}));
const oldBase = resolve("old 安装");
const newBase = resolve("new 安装");
const old = join(oldBase, "current", "cutex");
const current = join(newBase, "current", "tethys-une");
const file = resolve("private", "login-item-install.json");
const id = { dev: 454n, ino: 33n, birthtimeNs: 1729394290000000000n };

beforeEach(() => {
  fs.dirs.clear();
  fs.files.clear();
  fs.links.clear();
  fs.writes.length = 0;
  fs.dirs.set(oldBase, id);
  rememberLoginTarget(file, old);
});

it("rejects unsafe display paths before any local filesystem probe", () => {
  for (const path of ["/current/cutex", "/home/previous/../other/current/cutex", "/app/current/cutex --arg", "/app/\u202Etxt/current/cutex",
    "/app/\nname/current/cutex", "/app/current/cutex.exe", "/app/releases/r1/cutex", "/mine/current/cutex"]) {
    expect(otherLoginBase(path, "/mine", false)).toBeNull();
  }
  for (const path of ["\\\\server\\volume\\current\\cutex.exe", "C:\\mine\\current\\cutex.exe",
    "C:\\Other\\current\\cutex.exe --private", "C:\\other\uFFFD\\current\\cutex.exe"]) {
    expect(otherLoginBase(path, "C:\\Mine", true)).toBeNull();
  }
});

it("requires a distinct root, an installation-local current link and a real matching package and entry point", () => {
  const exe = process.platform === "win32" ? "cutex.exe" : "cutex";
  const link = join(newBase, "current");
  const target = join(link, exe);
  const release = join(newBase, "releases", "old");
  const app = join(release, "resources", "app");
  const manifest = join(app, "package.json");
  const pkg = { name: "@cutex-desktop/app", productName: "Cutex", version: "0.2.12", main: "out/main/index.cjs" };
  fs.dirs.set(newBase, { ...id, ino: 99n });
  fs.dirs.set(release, { ...id, ino: 100n });
  fs.links.set(link, release);
  fs.links.set(target, join(release, exe));
  fs.files.set(join(release, exe), "fixture");
  fs.files.set(manifest, JSON.stringify(pkg));
  const verify = () => verifyOtherInstall(newBase, target, oldBase);
  expect(verify()).toBe(false);
  fs.files.set(join(app, pkg.main), "main");
  expect(verify()).toBe(true);
  for (const change of [{ name: "other" }, { main: "../foreign" }, { version: "0.3.2" }, { productName: "Another app" }]) {
    fs.files.set(manifest, JSON.stringify({ ...pkg, ...change }));
    expect(verify()).toBe(false);
  }
  const renamed = exe.replace("cutex", "tethys-une");
  fs.files.set(manifest, JSON.stringify({ ...pkg, version: "0.3.2-r1" }));
  fs.links.set(join(link, renamed), join(release, renamed));
  fs.files.set(join(release, renamed), "fixture");
  expect(verifyOtherInstall(newBase, join(link, renamed), oldBase)).toBe(true);
  fs.files.set(manifest, JSON.stringify(pkg));
  fs.links.set(link, join(oldBase, "releases", "old"));
  expect(verify()).toBe(false);
  fs.links.set(link, release);
  fs.dirs.set(newBase, id);
  expect(verify()).toBe(false);
});

it("records the verified stable launcher once with a private atomic rename, then recognises the same moved directory", () => {
  rememberLoginTarget(file, old);
  expect(fs.writes).toHaveLength(1);
  expect(fs.writes[0]).not.toBe(file);
  expect(JSON.parse(fs.files.get(file)!)).toEqual({ target: old, dev: "454", ino: "33", created: String(id.birthtimeNs) });
  fs.dirs.delete(oldBase);
  fs.dirs.set(newBase, id);
  expect(previousLoginTarget(file, current)).toBe(old);
  fs.dirs.set(oldBase, { ...id, ino: 9n });
  expect(previousLoginTarget(file, current)).toBeNull();
});

it("rejects a missing old directory alone, copied roots, reused inodes, absent identities and malformed receipts", () => {
  fs.dirs.delete(oldBase);
  for (const diff of [{ ino: 18n }, { dev: 55n }, { birthtimeNs: 55n }, { dev: 0n }, { ino: 0n }, { birthtimeNs: 0n }]) {
    fs.dirs.set(newBase, { ...id, ...diff });
    expect(previousLoginTarget(file, current)).toBeNull();
  }
  fs.dirs.set(newBase, id);
  fs.files.set(file, JSON.stringify({ target: old }));
  expect(previousLoginTarget(file, current)).toBeNull();
  fs.files.set(file, "broken");
  expect(previousLoginTarget(file, current)).toBeNull();
});
