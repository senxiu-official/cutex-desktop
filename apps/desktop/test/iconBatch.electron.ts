// Run through scripts/test-icon-batches.mjs, never in the owner's session.
import { strict as assert } from "node:assert";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { app, WebContentsView } from "electron";
import { openIconDecoder } from "../src/main/iconSandbox";
import { IconPackStore } from "../src/main/iconPacks";

const root = process.env.CUTEX_DESKTOP_USER_DATA!;
assert.ok(root && basename(root).startsWith("cutex-icon-batch-") && process.env.CUTEX_DESKTOP_MULTI_INSTANCE === "1");
app.setPath("userData", root);

async function main() {
  const factory = new WebContentsView({ webPreferences: { sandbox: true, nodeIntegration: false, partition: "batch-fixture" } });
  await factory.webContents.loadURL("data:text/html,fixture");
  const sample = await factory.webContents.executeJavaScript(`(() => {
    const result = {};
    for (const type of ["png", "webp"]) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      for (const color of ["#000000", "#445566", "#ff0000", "#2266cc", "dual", "full"]) {
        canvas.width = canvas.height = 40;
        ctx.fillStyle = color[0] === "#" ? color : "#ff0000";
        if (color === "full") ctx.fillRect(0, 0, 40, 40);
        else ctx.fillRect(2, 2, 22, 22);
        if (color === "dual") { ctx.fillStyle = "#197bd0"; ctx.fillRect(2, 2, 11, 22); }
        result[color + "." + type] = canvas.toDataURL("image/" + type).split(",")[1];
      }
      canvas.width = canvas.height = 128;
      ctx.fillStyle = "#2266cc";
      ctx.fillRect(10, 10, 56, 70);
      result["batch." + type] = canvas.toDataURL("image/" + type).split(",")[1];
    }
    return result;
  })()`) as Record<string, string>;
  factory.webContents.close();
  const store = new IconPackStore(join(root, "library"), openIconDecoder);
  let created = 0, destroyed = 0;
  app.on("web-contents-created", (_event, wc) => {
    created++;
    wc.once("destroyed", () => destroyed++);
  });
  const prepare = async (path: string) => {
    const previous = created;
    const result = await store.prepare(async () => path);
    assert.equal(created, previous + 1);
    for (let i = 0; destroyed < created && i < 100; i++) await delay(10);
    assert.equal(destroyed, created, "decoder closed after import");
    return result;
  };
  console.log("Electron", process.versions.electron);
  for (const type of ["png", "svg", "webp"]) {
    const path = join(root, type);
    await mkdir(path);
    const start = Date.now();
    for (let n = 0; n < 256; n++) {
      const data = type === "svg" ? `<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="12" fill="rgb(3,100,${n})"/></svg>`
        : Buffer.from(sample["batch." + type]!, "base64");
      await writeFile(join(path, n + "." + type), data);
    }
    const result = await prepare(path);
    assert.ok(result && "preview" in result, JSON.stringify(result));
    assert.equal(result.preview.added, 256);
    const saved = await store.finish(result.preview.token, type !== "svg");
    if (type === "svg") assert.equal(saved, null);
    else assert.ok(saved && "packs" in saved && saved.packs.at(-1)?.entries.length === 256);
    console.log(type, "256/256", Date.now() - start, "ms");
  }
  const broken = join(root, "broken");
  await mkdir(broken);
  await writeFile(join(broken, "x.svg"), '<svg viewBox="0 0 20 20"><script/></svg>');
  assert.deepEqual(await prepare(broken), { error: "decode" });
  const colors = join(root, "colors");
  await mkdir(colors);
  for (const [name, data] of Object.entries(sample)) {
    if (!name.startsWith("batch.")) await writeFile(join(colors, name), Buffer.from(data, "base64"));
  }
  const review = await prepare(colors);
  assert.ok(review && "preview" in review);
  const saved = await store.finish(review.preview.token, true);
  assert.ok(saved && "packs" in saved && saved.packs.length === 3);
  const modes = saved.packs.at(-1)!.entries;
  assert.equal(modes.length, 12);
  for (const item of modes) assert.equal(item.mode, String(item.name).startsWith("#") ? "mask" : "original", String(item.name));
  console.log("PASS cancel, interrupted import, 12 colour samples, released views", destroyed, "/", created);
}

app.whenReady().then(main).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
