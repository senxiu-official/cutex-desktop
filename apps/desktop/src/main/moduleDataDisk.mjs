// Only this bundled module is loaded as worker code. Requests arrive as data after
// module id, relative path segments and per-file limits have been checked in main.
import { parentPort } from "node:worker_threads";
import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";

class ModuleDataError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function lstatOrNull(path) {
  try { return lstatSync(path); }
  catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function inside(dir, path, label) {
  const base = realpathSync(dir);
  const real = realpathSync(path);
  if (real !== base && !real.startsWith(base.endsWith(sep) ? base : base + sep)) throw new ModuleDataError("invalid", `${label} is outside the module's folder`);
}

function plainFile(st, path) {
  if (st.isSymbolicLink()) throw new ModuleDataError("invalid", `${path} is a link`);
  if (!st.isFile()) throw new ModuleDataError("invalid", `${path} is a folder`);
  // A hard link would let a write reach a file outside the folder.
  if (st.nlink > 1) throw new ModuleDataError("invalid", `${path} has other names (hard links)`);
}

/** Bytes and entries under a folder, links counted but never followed; stops counting past the entry limit. */
function measure(dir, limits) {
  let bytes = 0;
  let entries = 0;
  const stack = [dir];
  while (stack.length && entries <= limits.entries) {
    const at = stack.pop();
    for (const name of readdirSync(at)) {
      const st = lstatOrNull(join(at, name));
      if (!st) continue;
      entries += 1;
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) stack.push(join(at, name));
      else bytes += st.size;
    }
  }
  return { bytes, entries };
}

// No await between checking the existing path, measuring quota and publishing.
function write(dir, limits, { parts, data }) {
  if (data.byteLength > limits.fileBytes) throw new ModuleDataError("too_large", `a file can hold ${limits.fileBytes} bytes`);
  const path = parts.join("/");
  // Folders on the way: made here if missing, never a link or a file.
  let parent = dir;
  for (const part of parts.slice(0, -1)) {
    parent = join(parent, part);
    const st = lstatOrNull(parent);
    if (!st) continue;
    if (st.isSymbolicLink()) throw new ModuleDataError("invalid", `${path} goes through a link`);
    if (!st.isDirectory()) throw new ModuleDataError("invalid", `${path} goes through a file`);
  }
  const target = join(dir, ...parts);
  const old = lstatOrNull(target);
  if (old) plainFile(old, path);
  const usage = measure(dir, limits);
  const created = parts.slice(0, -1).reduce((n, _p, i) => n + (lstatOrNull(join(dir, ...parts.slice(0, i + 1))) ? 0 : 1), old ? 0 : 1);
  if (usage.entries + created > limits.entries) throw new ModuleDataError("quota_exceeded", `a module's folder can hold ${limits.entries} files and folders`);
  if (usage.bytes - (old?.size ?? 0) + data.byteLength > limits.moduleBytes) {
    throw new ModuleDataError("quota_exceeded", `a module's folder can hold ${limits.moduleBytes} bytes; ${usage.bytes} are used`);
  }
  mkdirSync(join(dir, ...parts.slice(0, -1)), { recursive: true });
  inside(dir, join(dir, ...parts.slice(0, -1)), path);
  const temp = join(dir, ...parts.slice(0, -1), `.tmp-${randomBytes(6).toString("hex")}`);
  try {
    writeFileSync(temp, data, { flag: "wx" });
    renameSync(temp, target);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

parentPort.on("message", ({ root, id, limits, file }) => {
  try {
    const dir = join(root, id);
    for (const path of [root, dir]) {
      const st = lstatSync(path);
      if (st.isSymbolicLink() || !st.isDirectory()) throw new ModuleDataError("invalid", "the module data folder is a link or a file");
    }
    inside(root, dir, id);
    const bytes = file ? write(dir, limits, file) : measure(dir, limits).bytes;
    parentPort.postMessage({ bytes });
  } catch (error) {
    parentPort.postMessage({ error: error.message, code: error instanceof ModuleDataError ? error.code : "unavailable" });
  }
});
