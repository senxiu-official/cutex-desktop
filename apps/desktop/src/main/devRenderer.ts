import { fileURLToPath } from "node:url";
import { relative, isAbsolute, sep } from "node:path";

/** Development renderer URLs must never replace a packaged app's trusted document or
 * become an exception to its opaque-frame network containment. */
export function devRendererUrl(packaged: boolean, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return packaged ? undefined : env.ELECTRON_RENDERER_URL || undefined;
}

export function rendererDocument(raw: string, root: string, devUrl?: string): boolean {
  try {
    const url = new URL(raw);
    url.hash = url.search = "";
    if (!devUrl) return url.protocol === "file:" && !url.host && relative(root, fileURLToPath(url)) === "index.html";
    const dev = new URL(devUrl);
    dev.hash = dev.search = "";
    return (dev.protocol === "http:" || dev.protocol === "https:") && url.href === dev.href;
  } catch { return false; }
}

const pages = new Set(["index.html", "owner-alert.html", "presenter.html", "desk-pet.html", "voice-media.html"]);
export function rendererFileAllowed(raw: string, resourceType: string, root: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "file:" || url.host || resourceType === "subFrame") return false;
    const file = fileURLToPath(url);
    const path = relative(root, file);
    if (!path || isAbsolute(path) || path === ".." || path.startsWith(`..${sep}`) || /[:\0]/.test(path)) return false;
    return resourceType !== "mainFrame" || pages.has(path);
  } catch { return false; }
}
