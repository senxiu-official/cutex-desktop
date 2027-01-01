import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { APPEARANCE_RELEASE, OPTIONAL_FONT_ID, appearanceFiles, type AppearanceAsset, type AppearanceFile, type AppearanceProof } from "../shared/appearanceAssets";
import { appIconDir } from "../shared/appIcons";
import { GITHUB_WEB, githubRepoOf } from "../shared/binaryUpdate";
import { PROJECT_REPO } from "../shared/project";
import { releaseKeyring, verifyData } from "./minisign";
import { fetchCapped, readTar } from "./modulePacks";
import { isPlainDir, readFileSafe } from "./portraitPacks";
import { removeResourceTemps } from "./resourceStaging";
import type { Transport } from "./updateTransport";

const MAX_FILE = 4 * 1024 * 1024;
const MAX_ARCHIVE = 8 * 1024 * 1024;
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const valid = (data: Buffer | undefined, file: AppearanceFile): data is Buffer =>
  !!data && data.length === file.size && digest(data) === file.sha256;
const directory = (id: string) => id === OPTIONAL_FONT_ID ? "fonts" : appIconDir(id);
const exists = async (path: string) => lstat(path).then(() => true, error => {
  if (error.code !== "ENOENT") throw error;
  return false;
});

export function appearanceSource(releasePage: string | null) {
  const repo = githubRepoOf(releasePage) ?? PROJECT_REPO;
  return {
    base: `${GITHUB_WEB}/${repo.owner}/${repo.repo}/releases/download/${APPEARANCE_RELEASE}`,
    keys: releaseKeyring(),
    extraOrigins: [] as string[],
  };
}

function parseProof(bytes: Buffer) {
  const proof = JSON.parse(bytes.toString("utf8")) as AppearanceProof;
  if (proof.schema !== 1 || !Array.isArray(proof.assets) || proof.assets.length !== appearanceFiles.size) throw Error("bad appearance catalogue");
  const assets = new Map<string, AppearanceAsset>();
  for (const asset of proof.assets) {
    const names = appearanceFiles.get(asset.id);
    const { archive, files } = asset;
    if (!names || assets.has(asset.id) || !Array.isArray(files) || files.length !== names.length ||
        files.some((file, index) => file.path !== names[index] || !Number.isSafeInteger(file.size) || file.size <= 0 ||
          file.size > MAX_FILE || !/^[0-9a-f]{64}$/.test(file.sha256)) ||
        !Number.isSafeInteger(archive.size) || archive.size <= 0 || archive.size > MAX_ARCHIVE ||
        !/^[0-9a-f]{64}$/.test(archive.sha256) || archive.path !== `${asset.id}-${archive.sha256}.tar.gz`) {
      throw Error("bad appearance package");
    }
    assets.set(asset.id, asset);
  }
  return assets;
}

async function readGroup(folder: string, asset: AppearanceAsset, hashedFonts = false) {
  if (!await isPlainDir(folder)) throw Error("missing appearance directory");
  const names = hashedFonts ? await readdir(folder) : [];
  const data = new Map<string, Buffer>();
  for (const file of asset.files) {
    const name = hashedFonts ? names.find(candidate => candidate.startsWith(file.path.slice(0, -6) + "-") && candidate.endsWith(".woff2")) : file.path;
    const bytes = name ? (await readFileSafe(join(folder, name), file.size))?.bytes : undefined;
    if (!valid(bytes, file)) throw Error("appearance file differs");
    data.set(file.path, bytes);
  }
  return data;
}

export class AppearanceAssetStore {
  private readonly assets: Map<string, AppearanceAsset>;
  private readonly verified = new Map<string, string>();
  private readonly pending = new Map<string, Promise<void>>();
  // Scoped to this app run. Only a completed local search with no source can set this.
  private localFontAbsent = false;
  private signature: Promise<void> | null = null;
  private writes = Promise.resolve();

  constructor(private readonly deps: {
    root: string;
    proof: Buffer;
    source: ReturnType<typeof appearanceSource>;
    transport: Transport;
    legacyApps: () => Promise<readonly string[]>;
  }) {
    this.assets = parseProof(deps.proof);
  }

  resources(id: string): string | undefined { return this.verified.get(id); }

  private serialize(operation: () => Promise<void>) {
    const result = this.writes.then(operation);
    this.writes = result.catch(() => {});
    return result;
  }

  private async commit(asset: AppearanceAsset, data: Map<string, Buffer>) {
    const { root } = this.deps;
    await mkdir(root, { recursive: true });
    if (!await isPlainDir(root)) throw Error("invalid appearance storage");
    const target = join(root, asset.archive.sha256);
    const stage = join(root, `.install-${randomUUID()}`);
    const folder = join(stage, directory(asset.id));
    await mkdir(stage);
    try {
      await mkdir(folder, { recursive: true });
      if (data.size !== asset.files.length) throw Error("unexpected appearance file count");
      for (const file of asset.files) {
        const bytes = data.get(file.path);
        if (!valid(bytes, file)) throw Error("appearance content differs");
        await writeFile(join(folder, file.path), bytes, { flag: "wx", flush: true });
      }
      await readGroup(folder, asset);
      const prior = await exists(target) ? join(root, `.prior-${randomUUID()}`) : null;
      if (prior) await rename(target, prior);
      try {
        await rename(stage, target);
      } catch (error) {
        if (prior) await rename(prior, target).catch(() => {});
        throw error;
      }
      this.verified.set(asset.id, target);
      if (asset.id === OPTIONAL_FONT_ID) this.localFontAbsent = false;
      if (prior) await rm(prior, { recursive: true, force: true }).catch(() => {});
    } finally {
      await rm(stage, { recursive: true, force: true }).catch(() => {});
    }
  }

  private async reuse(asset: AppearanceAsset): Promise<"ready" | "absent" | "invalid"> {
    const target = join(this.deps.root, asset.archive.sha256);
    try {
      // isPlainDir alone collapses temporary I/O failures and ENOENT into the same result.
      for (const path of [this.deps.root, target]) {
        const info = await lstat(path);
        if (!info.isDirectory() || info.isSymbolicLink()) throw Error("invalid appearance storage");
      }
      if (asset.id !== OPTIONAL_FONT_ID && !await isPlainDir(join(target, "app-icons"))) throw Error("missing appearance storage");
      await readGroup(join(target, directory(asset.id)), asset);
      this.verified.set(asset.id, target);
      return "ready";
    } catch (error) {
      this.verified.delete(asset.id);
      return (error as NodeJS.ErrnoException)?.code === "ENOENT" ? "absent" : "invalid";
    }
  }

  preserve() {
    return this.serialize(() => this.restore());
  }

  cleanInterrupted() {
    return this.serialize(() => removeResourceTemps(this.deps.root, ["install", "prior"]));
  }

  /** Startup and synced choices are local only. The built-in icon needs no catalogue scan. */
  prepareLocal(id: string) {
    const asset = this.assets.get(id);
    return this.serialize(async () => {
      // Check inside the queue so concurrent requests for different faces share the miss.
      if (id === OPTIONAL_FONT_ID && this.localFontAbsent) return;
      if (asset && !this.verified.has(id)) await this.restore(asset);
    });
  }

  private async restore(only?: AppearanceAsset) {
    if (!only) await removeResourceTemps(this.deps.root, ["install", "prior"]);
    let apps: readonly string[] | undefined;
    const missing: string[] = [];
    for (const asset of only ? [only] : this.assets.values()) {
      const font = asset.id === OPTIONAL_FONT_ID;
      if (font) this.localFontAbsent = false;
      const local = await this.reuse(asset);
      if (local === "ready") continue;
      apps ??= await this.deps.legacyApps();
      const candidates = apps.map(app => font ? join(app, "out/renderer/assets") : join(app, "resources", directory(asset.id)));
      let hadSource = false;
      for (const candidate of candidates) {
        if (!await exists(candidate)) continue;
        if (font && !(await readdir(candidate)).some(name => /^robotoserif-.*\.woff2$/.test(name))) continue;
        hadSource = true;
        try {
          const data = await readGroup(candidate, asset, font);
          await this.commit(asset, data);
          break;
        } catch { continue; }
      }
      if (font && local === "absent" && !hadSource) this.localFontAbsent = true;
      if (hadSource && !this.verified.has(asset.id)) missing.push(asset.id);
    }
    if (missing.length) throw Error(`old releases retained: appearance migration incomplete (${missing.join(", ")})`);
  }

  private async verifyIndex() {
    const { proof, transport, source } = this.deps;
    const name = `appearance-${digest(proof)}.json`;
    const signature = await fetchCapped(transport, `${source.base}/${name}.minisig`, 4096, source.extraOrigins);
    verifyData(proof, signature.toString("utf8"), source.keys, name);
  }

  private async acquire(asset: AppearanceAsset) {
    // A choice may precede maintenance. Prefer its verified legacy files to a download.
    await this.restore(asset).catch(() => {});
    if (this.verified.has(asset.id)) return;
    const { source, transport } = this.deps;
    await (this.signature ??= this.verifyIndex().catch(error => { this.signature = null; throw error; }));
    const compressed = await fetchCapped(transport, `${source.base}/${asset.archive.path}`, asset.archive.size, source.extraOrigins);
    if (!valid(compressed, asset.archive)) throw Error("appearance archive differs");
    const files = readTar(gunzipSync(compressed, { maxOutputLength: MAX_ARCHIVE }), asset.files.length);
    await this.commit(asset, files);
  }

  ensure(id: string): Promise<void> {
    const asset = this.assets.get(id);
    if (!asset) return Promise.reject(Error("invalid appearance selection"));
    const active = this.pending.get(id);
    if (active) return active;
    const operation = this.serialize(() => this.acquire(asset)).finally(() => this.pending.delete(id));
    this.pending.set(id, operation);
    return operation;
  }

  async font(request: Request): Promise<Response> {
    const item = this.assets.get(OPTIONAL_FONT_ID)?.files.find(file => request.url === `cutex-font://appearance/${file.path}`);
    if (!item || request.method !== "GET") return new Response(null, { status: 404 });
    if (!this.resources(OPTIONAL_FONT_ID)) await this.prepareLocal(OPTIONAL_FONT_ID).catch(() => {});
    const root = this.resources(OPTIONAL_FONT_ID);
    if (!root) return new Response(null, { status: 404 });
    const bytes = (await readFileSafe(join(root, "fonts", item.path), item.size))?.bytes;
    if (!valid(bytes, item)) return new Response(null, { status: 404 });
    return new Response(Uint8Array.from(bytes), { headers: { "Content-Type": "font/woff2", "Access-Control-Allow-Origin": "*" } });
  }
}
