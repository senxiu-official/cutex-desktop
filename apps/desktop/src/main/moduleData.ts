// A module's own data folder, userData/module-data/<id>/, and the native file pick / save (docs/desktop-modules.md §30.6).
// The renderer names an id and a relative path; main checks both, stays inside the folder (no links, no `..`, no device
// names), keeps to the limits and answers with bytes. Picked and saved files are read and written here: their paths never
// leave main. Nothing here deletes a module's data unless the owner said so in main's own dialog.
import { Worker } from "node:worker_threads";
import { open, readdir, stat, writeFile } from "node:fs/promises";
import diskSource from "./moduleDataDisk.mjs?raw";
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, type Stats } from "node:fs";
import { basename, join, sep } from "node:path";
import { MODULE_ID_RE } from "@cutex-desktop/plugin-sdk";
import { MODULE_DATA_LIMITS, parseDataPath, type FileFilterInput, type ModuleDataEntryView, type ModuleDataErrorCode, type ModuleDataFolderView, type ModuleDataUsage } from "../shared/moduleData";

export class ModuleDataError extends Error {
  constructor(readonly code: ModuleDataErrorCode, message: string) {
    super(`${code}: ${message}`);
  }
}

/** Main's own dialogs (main/moduleDataPrompts.ts). A path comes back only from the owner's choice. */
export interface ModuleDataPrompts {
  pickFile(id: string, filters: FileFilterInput[]): Promise<string | null>;
  saveFile(id: string, suggestedName: string | null, filters: FileFilterInput[]): Promise<string | null>;
  /** Deleting a module's data from Settings. */
  confirmClear(id: string, bytes: number): Promise<boolean>;
}

export interface ModuleDataOptions {
  /** userData/module-data */
  root: string;
  /** A module main knows: built in, installed, or loaded from a folder. Others get `unknown_module`. */
  known(id: string): boolean;
  prompts: ModuleDataPrompts;
  limits?: Partial<Record<keyof typeof MODULE_DATA_LIMITS, number>>;
}

// Static code bundled with the desktop. Neither the path nor any file content is
// interpolated into the module. A single lazy worker bounds memory and disk pressure.
const diskURL = new URL("data:text/javascript;base64," + Buffer.from(diskSource).toString("base64"));

export class ModuleDataService {
  private readonly limits: Record<keyof typeof MODULE_DATA_LIMITS, number>;
  private readonly queues = new Map<string, Promise<unknown>>();
  private dialog = false;
  private worker?: Worker;
  private idle?: NodeJS.Timeout;
  private diskTail = Promise.resolve();

  constructor(private readonly opts: ModuleDataOptions) {
    this.limits = { ...MODULE_DATA_LIMITS, ...opts.limits };
  }

  // ---- the module's own calls ----

  read(id: string, path: string): Promise<Uint8Array | null> {
    return this.queue(id, () => {
      const target = this.resolve(id, path, false);
      const st = lstatOrNull(target);
      if (!st) return null;
      this.plainFile(st, path);
      if (st.size > this.limits.fileBytes) throw new ModuleDataError("too_large", `${path} is larger than ${this.limits.fileBytes} bytes`);
      return new Uint8Array(readFileSync(target));
    });
  }

  write(id: string, path: string, data: Uint8Array): Promise<void> {
    return this.queue(id, async () => {
      if (data.byteLength > this.limits.fileBytes) throw new ModuleDataError("too_large", `a file can hold ${this.limits.fileBytes} bytes`);
      const parts = this.parts(path, false);
      this.folder(id, true);
      // postMessage clones the full backing store of a view.
      await this.disk(id, { parts, data: data.byteLength === data.buffer.byteLength ? data : new Uint8Array(data) });
    });
  }

  remove(id: string, path: string): Promise<void> {
    return this.queue(id, () => {
      const target = this.resolve(id, path, false, true);
      const st = lstatOrNull(target);
      if (!st) return;
      // rmSync takes a link away without following it.
      rmSync(target, { recursive: st.isDirectory() && !st.isSymbolicLink(), force: true });
    });
  }

  list(id: string, path: string): Promise<ModuleDataEntryView[]> {
    return this.queue(id, () => {
      const target = this.resolve(id, path, true);
      const st = lstatOrNull(target);
      if (!st) {
        if (path === "") return [];
        throw new ModuleDataError("not_found", `there is no folder ${path}`);
      }
      if (!st.isDirectory() || st.isSymbolicLink()) throw new ModuleDataError("invalid", `${path} is not a folder`);
      const out: ModuleDataEntryView[] = [];
      for (const name of readdirSync(target).sort()) {
        if (!parseDataPath(name)) continue;
        const e = lstatOrNull(join(target, name));
        if (!e || e.isSymbolicLink()) continue;
        if (e.isDirectory()) out.push({ name, kind: "folder", size: 0, modified: e.mtimeMs });
        else if (e.isFile()) out.push({ name, kind: "file", size: e.size, modified: e.mtimeMs });
      }
      return out;
    });
  }

  usage(id: string): Promise<ModuleDataUsage> {
    return this.queue(id, async () => {
      const dir = this.folder(id, false);
      return { used: dir ? await this.disk(id) : 0, limit: this.limits.moduleBytes, fileLimit: this.limits.fileBytes };
    });
  }

  /** Main's open dialog. The module gets the chosen file's bytes and base name, nothing else. */
  async pick(id: string, filters: FileFilterInput[]): Promise<{ name: string; data: Uint8Array } | null> {
    this.knownOrThrow(id);
    const path = await this.withDialog(() => this.opts.prompts.pickFile(id, filters));
    if (!path) return null;
    if (!(await stat(path)).isFile()) throw new ModuleDataError("invalid", "that is not a file");
    const file = await open(path, "r");
    try {
      const st = await file.stat();
      if (!st.isFile()) throw new ModuleDataError("invalid", "that is not a file");
      if (st.size > this.limits.fileBytes) throw new ModuleDataError("too_large", `a picked file can be ${this.limits.fileBytes} bytes at most`);
      return { name: basename(path), data: new Uint8Array(await file.readFile()) };
    } finally { await file.close(); }
  }

  /** Main's save dialog; main writes the bytes where the owner chose. */
  async save(id: string, data: Uint8Array, suggestedName: string | null, filters: FileFilterInput[]): Promise<{ name: string } | null> {
    this.knownOrThrow(id);
    if (data.byteLength > this.limits.fileBytes) throw new ModuleDataError("too_large", `a saved file can be ${this.limits.fileBytes} bytes at most`);
    const path = await this.withDialog(() => this.opts.prompts.saveFile(id, suggestedName, filters));
    if (!path) return null;
    await writeFile(path, data);
    return { name: basename(path) };
  }

  // ---- Settings and removal ----

  /** Every module folder, known module or not, with its size. */
  async folders(): Promise<ModuleDataFolderView[]> {
    let names: string[] = [];
    try {
      names = await readdir(this.opts.root);
    } catch {
      return [];
    }
    const out: ModuleDataFolderView[] = [];
    for (const id of names.sort()) {
      if (!MODULE_ID_RE.test(id)) continue;
      const st = lstatOrNull(join(this.opts.root, id));
      if (!st || !st.isDirectory() || st.isSymbolicLink()) continue;
      out.push({ id, bytes: await this.bytes(id), known: this.opts.known(id) });
    }
    return out;
  }

  /** Bytes in a module's folder; 0 when there is none. */
  bytes(id: string): Promise<number> {
    if (!MODULE_ID_RE.test(id)) return Promise.resolve(0);
    return this.queue(id, async () => this.has(id) ? await this.disk(id) : 0, true);
  }

  /** Whether a module has a folder at all (an empty one counts: the owner still decides). */
  has(id: string): boolean {
    if (!MODULE_ID_RE.test(id)) return false;
    const st = lstatOrNull(join(this.opts.root, id));
    return !!st && st.isDirectory() && !st.isSymbolicLink();
  }

  /** Deletes a module's folder. Callers ask the owner first (clear, or the removal dialog). */
  delete(id: string): Promise<void> {
    if (!MODULE_ID_RE.test(id)) return Promise.resolve();
    return this.queue(id, () => {
      const dir = join(this.opts.root, id);
      const st = lstatOrNull(dir);
      if (st) rmSync(dir, { recursive: st.isDirectory() && !st.isSymbolicLink(), force: true });
    }, true);
  }

  /** Settings → Modules → Module data → Delete: main's own dialog, then the folder goes. */
  async clear(id: string): Promise<boolean> {
    if (!this.has(id)) return false;
    const yes = await this.withDialog(async () => this.opts.prompts.confirmClear(id, await this.bytes(id)));
    if (!yes) return false;
    await this.delete(id);
    return true;
  }

  // ---- helpers ----

  private queue<T>(id: string, run: () => T | Promise<T>, anyId = false): Promise<T> {
    if (!anyId) {
      try {
        this.knownOrThrow(id);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    const prev = this.queues.get(id) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(run);
    const tail = next.catch(() => {});
    this.queues.set(id, tail);
    void tail.then(() => {
      if (this.queues.get(id) === tail) this.queues.delete(id);
    });
    return next;
  }

  private knownOrThrow(id: string): void {
    if (!MODULE_ID_RE.test(id) || !this.opts.known(id)) throw new ModuleDataError("unknown_module", `${id} is not a module this app runs`);
  }

  private async withDialog<T>(run: () => Promise<T>): Promise<T> {
    if (this.dialog) throw new ModuleDataError("busy", "another file dialog is open");
    this.dialog = true;
    try {
      return await run();
    } finally {
      this.dialog = false;
    }
  }

  private parts(path: string, allowRoot: boolean): string[] {
    const parts = parseDataPath(path, allowRoot);
    if (!parts) throw new ModuleDataError("invalid", `${JSON.stringify(path.slice(0, 80))} is not a path inside the module's folder`);
    return parts;
  }

  /** The module's folder; made when `create`. Never a link, and really under the root. */
  private folder(id: string, create: true): string;
  private folder(id: string, create: false): string | null;
  private folder(id: string, create: boolean): string | null {
    const root = this.opts.root;
    for (const dir of [root, join(root, id)]) {
      const st = lstatOrNull(dir);
      if (!st) {
        if (!create) return null;
        // The root is main's own path, so its parents may be made too; the module folder only under it.
        mkdirSync(dir, { recursive: dir === root });
        continue;
      }
      if (st.isSymbolicLink() || !st.isDirectory()) throw new ModuleDataError("invalid", "the module data folder is a link or a file");
    }
    const dir = join(root, id);
    this.inside(realpathSync(root), dir, id);
    return dir;
  }

  /** `path` (resolved) is `dir` or under it, links resolved. */
  private inside(dir: string, path: string, label: string): void {
    const base = realpathSync(dir);
    const real = realpathSync(path);
    if (real !== base && !real.startsWith(base.endsWith(sep) ? base : base + sep)) throw new ModuleDataError("invalid", `${label} is outside the module's folder`);
  }

  /** The target of a path; every part on the way that exists must be a plain folder, the last not a link unless `lastMayBeLink` (removing one). */
  private resolve(id: string, path: string, allowRoot: boolean, lastMayBeLink = false): string {
    const parts = this.parts(path, allowRoot);
    const dir = this.folder(id, false);
    if (!dir) return join(this.opts.root, id, ...parts);
    let at = dir;
    for (const [i, part] of parts.entries()) {
      at = join(at, part);
      const st = lstatOrNull(at);
      if (!st) return join(dir, ...parts);
      if (st.isSymbolicLink() && !(lastMayBeLink && i === parts.length - 1)) throw new ModuleDataError("invalid", `${path} is or goes through a link`);
      if (i < parts.length - 1 && !st.isDirectory()) throw new ModuleDataError("not_found", `${path}: ${parts.slice(0, i + 1).join("/")} is a file`);
    }
    return at;
  }

  private plainFile(st: Stats, path: string): void {
    if (st.isSymbolicLink()) throw new ModuleDataError("invalid", `${path} is a link`);
    if (!st.isFile()) throw new ModuleDataError("invalid", `${path} is a folder`);
    // A hard link would let a write reach a file outside the folder.
    if (st.nlink > 1) throw new ModuleDataError("invalid", `${path} has other names (hard links)`);
  }

  private startWorker(): Worker {
    const worker = new Worker(diskURL);
    const forget = () => {
      if (this.worker === worker) this.worker = undefined;
    };
    worker.once("error", forget);
    worker.once("exit", forget);
    return worker;
  }

  /** Only one request is posted at a time. A crash rejects that request without replaying a write. */
  private disk(id: string, file?: { parts: string[]; data: Uint8Array }): Promise<number> {
    const result = this.diskTail.then(() => new Promise<number>((resolve, reject) => {
      clearTimeout(this.idle);
      const worker = this.worker ??= this.startWorker();
      worker.ref();
      const exit = () => fail(new ModuleDataError("unavailable", "module storage worker exited"));
      const fail = (error: unknown) => {
        worker.off("exit", exit);
        if (this.worker === worker) this.worker = undefined;
        void worker.terminate();
        reject(error);
      };
      worker.once("exit", exit);
      worker.once("error", fail);
      worker.once("message", ({ bytes, error, code }) => {
        worker.off("error", fail);
        worker.off("exit", exit);
        worker.unref();
        this.idle = setTimeout(() => {
          this.worker = undefined;
          void worker.terminate();
        }, 5000);
        this.idle.unref();
        if (code) reject(new ModuleDataError(code, error));
        else resolve(bytes ?? 0);
      });
      try {
        worker.postMessage({ root: this.opts.root, id, limits: this.limits, file });
      } catch (error) { fail(error); }
    }));
    this.diskTail = result.then(() => {}, () => {});
    return result;
  }
}

function lstatOrNull(path: string): Stats | null {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}
