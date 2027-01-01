import { readFile, readdir, rename, mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, parse, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverLocalDaemon, selectHome } from "../src/discovery";

const homes: string[] = [];
async function fixture(config: unknown = { management_port: 25370, management_api_token: "fixture-token" }) {
  const home = await mkdtemp(join(tmpdir(), "cutex-discovery-"));
  homes.push(home);
  const instance = join(home, ".cutex");
  await mkdir(instance);
  if (config !== undefined) await writeFile(join(instance, "config.json"), JSON.stringify(config));
  return { home, instance };
}
afterEach(async () => { await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true }))); });

describe("independent instance discovery", () => {
  it("uses CUTEX_HOME as the config directory and derives its management port", async () => {
    const { home, instance } = await fixture();
    const found = await discoverLocalDaemon({ home: join(home, "unrelated"), env: { CUTEX_HOME: instance } });
    expect(found).toEqual({ configPath: join(instance, "config.json"), baseUrl: "http://127.0.0.1:25370", token: "fixture-token" });
  });
  it("also discovers a pinned desktop home whose config declares an instance port", async () => {
    const { home } = await fixture();
    expect((await discoverLocalDaemon({ home, env: {} })).baseUrl).toBe("http://127.0.0.1:25370");
  });
  it.each(["http://127.0.0.1:25370/", "http://localhost:25370", "http://[::1]:25370"])("permits matching loopback override %s", async baseUrl => {
    const { instance } = await fixture();
    expect((await discoverLocalDaemon({ env: { CUTEX_HOME: instance, CUTEX_MANAGEMENT_URL: baseUrl } })).baseUrl).toBe(baseUrl.replace(/\/+$/, ""));
  });
  it.each([
    "http://remote.invalid:25370", "http://127.0.0.1:24270", "http://localhost:25360",
    "http://127.0.0.1:25370@remote.invalid", "http://user:password@127.0.0.1:25370",
    "http://127.0.0.1:25370/path", "http://127.0.0.1:25370?query=1", "file:///tmp/socket",
  ])("rejects unsafe instance URL before exposing the token: %s", async baseUrl => {
    const { instance } = await fixture();
    await expect(discoverLocalDaemon({ baseUrl, env: { CUTEX_HOME: instance } })).rejects.toThrow(/instance/i);
  });
  it.each([null, 0, 65536, "25370", 1.5])("rejects invalid instance port %s", async port => {
    const { instance } = await fixture({ management_port: port, management_api_token: "fixture-token" });
    await expect(discoverLocalDaemon({ env: { CUTEX_HOME: instance } })).rejects.toThrow(/port/i);
  });
  it("does not silently fall back to a live daemon if instance config is missing", async () => {
    const { instance } = await fixture();
    await rm(join(instance, "config.json"));
    await expect(discoverLocalDaemon({ env: { CUTEX_HOME: instance } })).rejects.toThrow();
  });
  it("requires an absolute explicit CUTEX_HOME", async () => {
    await expect(discoverLocalDaemon({ env: { CUTEX_HOME: "relative-instance" } })).rejects.toThrow(/absolute/i);
  });
  it("preserves legacy home config and explicit URL behavior", async () => {
    const { home } = await fixture({ management_api_token: "legacy-fixture" });
    expect(await discoverLocalDaemon({ home, env: {} })).toMatchObject({ baseUrl: "http://127.0.0.1:24270", token: "legacy-fixture" });
    expect(await discoverLocalDaemon({ home, env: { CUTEX_MANAGEMENT_URL: "http://legacy.invalid:1234/" } })).toMatchObject({ baseUrl: "http://legacy.invalid:1234", token: "legacy-fixture" });
  });
});

describe("CUTEX_HOME selection matches cutex select_home", () => {
  it("treats an empty CUTEX_HOME as the default instance", async () => {
    const { home } = await fixture({ management_api_token: "default-token" });
    expect(await selectHome("", home)).toEqual({ kind: "default" });
    expect(await discoverLocalDaemon({ home, env: { CUTEX_HOME: "" } })).toMatchObject({ baseUrl: "http://127.0.0.1:24270", token: "default-token", configPath: join(home, ".cutex", "config.json") });
  });
  it("treats CUTEX_HOME naming the default home itself as the default instance (also via . / trailing separator)", async () => {
    const { home, instance } = await fixture({ management_api_token: "default-token" });
    for (const value of [instance, `${instance}${sep}`, join(home, ".", ".cutex")]) {
      expect(await selectHome(value, home), value).toEqual({ kind: "default" });
      expect(await discoverLocalDaemon({ home, env: { CUTEX_HOME: value } }), value).toMatchObject({ baseUrl: "http://127.0.0.1:24270", token: "default-token" });
    }
  });
  it.skipIf(process.platform !== "win32")("compares case-insensitively on Windows", async () => {
    const { home, instance } = await fixture({ management_api_token: "default-token" });
    expect(await selectHome(instance.toUpperCase(), home)).toEqual({ kind: "default" });
  });
  it("resolves a symlinked alias of the default home to the default instance", async () => {
    const { home, instance } = await fixture({ management_api_token: "default-token" });
    const alias = join(home, "alias");
    try { await symlink(instance, alias, "junction"); } catch { return; }
    expect(await selectHome(alias, home)).toEqual({ kind: "default" });
  });
  it("rejects what cutex rejects: relative, `..`, root, inside / around the default home, protected dirs", async () => {
    const { home, instance } = await fixture();
    await expect(selectHome("relative", home)).rejects.toThrow(/absolute/);
    await expect(selectHome(`${home}${sep}a${sep}..${sep}b`, home)).rejects.toThrow(/\.\./);
    await expect(selectHome(parse(home).root, home)).rejects.toThrow(/root/);
    await expect(selectHome(join(instance, "nested"), home)).rejects.toThrow(/inside the default home/);
    await expect(selectHome(home, home)).rejects.toThrow(/contain the default home/);
    for (const dir of [".codex", ".claude", ".codez-cli", ".codex-codez"]) {
      await expect(selectHome(join(home, dir), home), dir).rejects.toThrow(/must not be inside/);
      await expect(selectHome(join(home, dir, "x"), home), dir).rejects.toThrow(/must not be inside/);
    }
    // The discovery surfaces the same refusal instead of reading some other config.
    await expect(discoverLocalDaemon({ home, env: { CUTEX_HOME: join(instance, "nested") } })).rejects.toThrow(/default home/);
  });
  it("selects an independent instance elsewhere", async () => {
    const { home } = await fixture();
    const other = join(home, "instances", "a");
    expect(await selectHome(other, home)).toEqual({ kind: "custom", path: other });
  });
});

describe("read-only Core discovery during the rename", () => {
  async function modern() {
    const { home, instance: old } = await fixture({ management_api_token: "fixture", management_port: 28411 });
    const next = join(home, ".tethys-une");
    await rename(old, next);
    await writeFile(join(next, "instance-id"), "ci-prior-01\n");
    return { home, old, next };
  }

  it("keeps the legacy config, pairing and endpoint when new HOME explicitly clears the old one", async () => {
    const { home, instance } = await fixture({ management_port: 28411, management_api_token: "old" });
    await writeFile(join(instance, "instance-id"), "ci-prior-01\n");
    const env = { TETHYS_UNE_HOME: "", CUTEX_HOME: "bad", TETHYS_UNE_MANAGEMENT_URL: "http://localhost:28411/",
      CUTEX_MANAGEMENT_URL: "http://wrong.invalid:9876" };
    expect(await discoverLocalDaemon({ home, env })).toEqual({
      configPath: join(instance, "config.json"), baseUrl: "http://localhost:28411", token: "old", expectedInstanceId: "ci-prior-01",
    });
    expect(await readdir(home)).toEqual([".cutex"]);
    expect(await readFile(join(instance, "instance-id"), "utf8")).toBe("ci-prior-01\n");
  });

  it("reads one new root with either prefix, including an empty other directory", async () => {
    const { home, old, next } = await modern();
    await mkdir(old);
    for (const env of [{}, { TETHYS_UNE_HOME: next }, { CUTEX_HOME: old }]) {
      expect(await discoverLocalDaemon({ home, env })).toEqual({
        configPath: join(next, "config.json"), expectedInstanceId: "ci-prior-01", token: "fixture", baseUrl: "http://127.0.0.1:28411",
      });
    }
    expect(await readdir(old)).toEqual([]);
    await expect(selectHome(join(next, "child"), home)).rejects.toThrow(/default home/);
    await expect(selectHome(join(home, ".tethys-une-registry", "v1"), home)).rejects.toThrow(/protected/);
  });

  it("rejects two distinct empty defaults even if either path is explicitly named", async () => {
    const { home, instance: old } = await fixture();
    const next = join(home, ".tethys-une");
    await rm(join(old, "config.json"));
    await mkdir(next);
    for (const env of [{}, { TETHYS_UNE_HOME: next }, { CUTEX_HOME: old }]) {
      await expect(discoverLocalDaemon({ home, env })).rejects.toThrow(/Conflicting/);
    }
    expect(await readdir(old)).toEqual([]);
    expect(await readdir(next)).toEqual([]);
  });

  it("deduplicates physical aliases, never same-ID copies", async () => {
    const { home, old, next } = await modern();
    await symlink(next, old, "junction");
    expect((await discoverLocalDaemon({ home, env: {} })).configPath).toBe(join(next, "config.json"));
    await rm(old);
    await mkdir(old);
    await writeFile(join(old, "instance-id"), "ci-prior-01");
    await writeFile(join(old, "config.json"), "invalid");
    await expect(discoverLocalDaemon({ home, env: {} })).rejects.toThrow(/Conflicting/);
    expect(await readFile(join(old, "config.json"), "utf8")).toBe("invalid");
  });

  it("rejects a lost mount or unreadable configuration without fallback or disclosing contents", async () => {
    const { home, old, next } = await modern();
    await symlink(join(home, "unavailable"), old, "junction");
    await expect(discoverLocalDaemon({ home, env: {} })).rejects.toThrow(/unavailable/);
    await rm(old);
    await writeFile(join(next, "config.json"), "malformed-private-fixture");
    await expect(discoverLocalDaemon({ home, env: {} })).rejects.toThrow(/^Unreadable local daemon config$/);
  });

  it.each(["ci-tmp-000", "short", "id-with/unsafe", ""])("rejects invalid instance identity %s", async id => {
    const { home, next } = await modern();
    await writeFile(join(next, "instance-id"), id);
    await expect(discoverLocalDaemon({ home, env: {} })).rejects.toThrow(/identity/);
    await rm(join(next, "instance-id"));
    await expect(discoverLocalDaemon({ home, env: {} })).rejects.toThrow(/identity/);
  });

  it("never initializes a new root and keeps independent ports pinned to loopback", async () => {
    const { home, instance } = await fixture();
    await rm(instance, { recursive: true });
    const other = join(home, "测试 private");
    await mkdir(other);
    await writeFile(join(other, "config.json"), JSON.stringify({ management_port: 28412, management_api_token: "fixture" }));
    await discoverLocalDaemon({ home, env: {} });
    expect(await readdir(home)).toEqual(["测试 private"]);
    await expect(discoverLocalDaemon({ home: join(home, "missing"), env: {} })).rejects.toThrow(/unavailable/);
    const env = { TETHYS_UNE_HOME: other, CUTEX_HOME: "ignored" };
    expect((await discoverLocalDaemon({ home, env })).baseUrl).toBe("http://127.0.0.1:28412");
    for (const url of ["http://localhost:28411", "http://remote.invalid:28412"]) {
      await expect(discoverLocalDaemon({ home, env: { ...env, TETHYS_UNE_MANAGEMENT_URL: url } })).rejects.toThrow(/loopback/);
    }
  });
});

describe("independent instance predating the new default name", () => {
  async function isolatedHome(coexist: boolean, instance: unknown = { name: "isolated", isolated: true }, port: unknown = 28415) {
    const { home, instance: old } = await fixture({ management_api_token: "old-fixture" });
    if (coexist) await writeFile(join(old, "instance-id"), "ci-old-root\n");
    else await rm(old, { recursive: true });
    const next = join(home, ".tethys-une");
    await mkdir(next);
    await writeFile(join(next, "config.json"), JSON.stringify({
      instance, management_port: port, management_api_token: "private-fixture",
    }));
    await writeFile(join(next, "instance-id"), "ci-isolated-15\n");
    return { home, next, old };
  }

  it.each([true, false])("requires the exact instance home even with a URL (old default present=%s)", async coexist => {
    const { home, next } = await isolatedHome(coexist);
    const before = await readdir(home);
    for (const env of [{}, { CUTEX_HOME: "" }, { TETHYS_UNE_HOME: "", CUTEX_HOME: next },
      { TETHYS_UNE_MANAGEMENT_URL: "http://127.0.0.1:28415" }]) {
      await expect(discoverLocalDaemon({ home, env })).rejects.toThrow(/isolated|conflict/i);
    }
    expect(await readdir(home)).toEqual(before);
    expect(await readFile(join(next, "instance-id"), "utf8")).toBe("ci-isolated-15\n");
  });

  it.each([true, false])("selects only the named independent port, token and ID (old default present=%s)", async coexist => {
    const { home, next, old } = await isolatedHome(coexist);
    expect(await selectHome(next + sep, home)).toEqual({ kind: "custom", path: next });
    for (const env of [{ CUTEX_HOME: next }, { TETHYS_UNE_HOME: next, CUTEX_HOME: old }]) {
      expect(await discoverLocalDaemon({ home, env })).toEqual({
        baseUrl: "http://127.0.0.1:28415", token: "private-fixture", expectedInstanceId: "ci-isolated-15",
        configPath: join(next, "config.json"),
      });
      for (const url of ["http://localhost:28414", "http://remote.invalid:28415", "https://localhost:28415"]) {
        await expect(discoverLocalDaemon({ home, env, baseUrl: url })).rejects.toThrow(/loopback/);
      }
    }
  });

  it("follows Core's isolated default in a declaration, and keeps isolated=false in default scope", async () => {
    const { home, next } = await isolatedHome(false, { name: "existing" });
    await expect(discoverLocalDaemon({ home, env: {} })).rejects.toThrow(/isolated/i);
    expect(await selectHome(next, home)).toEqual({ kind: "custom", path: next });
    await writeFile(join(next, "config.json"), JSON.stringify({ instance: { name: "regular", isolated: false } }));
    expect(await selectHome(next, home)).toEqual({ kind: "default" });
    expect((await discoverLocalDaemon({ home, env: {} })).expectedInstanceId).toBe("ci-isolated-15");
  });

  it.each([null, 80, 24270, 24260, 24670, 24660, 24250, "28415"])("never falls back from an invalid independent port %s", async port => {
    const { home, next } = await isolatedHome(false, undefined, port);
    await expect(discoverLocalDaemon({ home, env: { CUTEX_HOME: next } })).rejects.toThrow(/management_port/);
  });

  it("clears stale legacy overrides, but never uses a URL in place of a configured port", async () => {
    const { home, next } = await isolatedHome(true);
    const env = { TETHYS_UNE_HOME: next, TETHYS_UNE_MANAGEMENT_URL: "  ", CUTEX_MANAGEMENT_URL: "http://localhost:24270" };
    expect((await discoverLocalDaemon({ home, env })).baseUrl).toBe("http://127.0.0.1:28415");
    await writeFile(join(next, "config.json"), JSON.stringify({ instance: { name: "private" }, management_api_token: "fixture" }));
    await expect(discoverLocalDaemon({ home, env, baseUrl: "http://localhost:28415" })).rejects.toThrow(/management_port/);
  });

  it("requires the persisted ID and does not adopt an indirect selection", async () => {
    const { home, next } = await isolatedHome(false);
    const alias = join(home, "alias");
    await symlink(next, alias, "junction");
    await expect(discoverLocalDaemon({ home, env: { CUTEX_HOME: alias } })).rejects.toThrow(/independent|alias/i);
    await writeFile(join(next, "instance-id"), "ci-tmp-000");
    await expect(discoverLocalDaemon({ home, env: { TETHYS_UNE_HOME: next } })).rejects.toThrow(/identity/);
    await rm(join(next, "instance-id"));
    await expect(discoverLocalDaemon({ home, env: { TETHYS_UNE_HOME: next } })).rejects.toThrow(/identity/);
  });

  it("does not fall back to the old daemon if the selected token is missing", async () => {
    const { home, next } = await isolatedHome(true);
    await writeFile(join(next, "config.json"), JSON.stringify({ instance: { name: "private" }, management_port: 28415 }));
    await expect(discoverLocalDaemon({ home, env: { TETHYS_UNE_HOME: next } })).rejects.toThrow(/token/);
  });

  it("keeps ordinary default port settings and conflicts when both ordinary roots have data", async () => {
    const { home, next, old } = await isolatedHome(true, { name: "regular", isolated: false }, 24270);
    const env = { TETHYS_UNE_HOME: next };
    await expect(discoverLocalDaemon({ home, env })).rejects.toThrow(/Conflicting/);
    await rm(old, { recursive: true });
    expect((await discoverLocalDaemon({ home, env })).baseUrl).toBe("http://127.0.0.1:24270");
  });

  it("fails closed on malformed declarations and on an isolated legacy default", async () => {
    const { home, next, old } = await isolatedHome(false, { name: "existing", isolated: "false" });
    await expect(discoverLocalDaemon({ home, env: { CUTEX_HOME: next } })).rejects.toThrow(/declaration/);
    await writeFile(join(next, "config.json"), JSON.stringify({ instance: { name: "isolated", isolated: true }, management_port: 28415 }));
    await rename(next, old);
    await expect(discoverLocalDaemon({ home, env: { CUTEX_HOME: old } })).rejects.toThrow(/isolated/i);
  });
});
