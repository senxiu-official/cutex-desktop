import { useEffect, useState, useSyncExternalStore } from "react";
import type { ProjectBitmap, ProjectPictureWrite } from "@cutex-desktop/cutex-client";
import type { ProjectIconPicture } from "@cutex-desktop/protocol";
import type { IconLabel, IconPack, IconPackResult, PackIcon } from "../../../shared/iconPacks";
import { appSchemeNow, watchAppScheme } from "./theme";

export type PictureRef = { key: string; sync?: boolean; target?: string } |
  { hostId: string; scope: string; projectId: string; image: ProjectIconPicture };
export type IconItem = PackIcon & { key: string; pack: IconPack };
const STORAGE = "cutex-desktop.privateIconBindings.v1";
const subscribers = new Set<() => void>();
type Bindings = Readonly<Record<string, string>>;
function readBindings(): Bindings {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE) ?? "{}");
    return Object.fromEntries(Object.entries<string>(data).filter(([key, value]) => key.startsWith("[") && typeof value === "string"));
  } catch { return {}; }
}
let state = { packs: [] as IconPack[], index: new Map<string, IconItem>(), bindings: readBindings(), loaded: false, unavailable: false };
let start: Promise<void> | undefined;
const current = () => state;
const emit = () => { for (const listener of subscribers) listener(); };
export const groupBinding = (id: string) => JSON.stringify(["folder", id]);
export const pageBinding = (scope: string | null, id: string) => JSON.stringify(["page", scope, id]);
/** A capsule pane's own 我的图标 (owner 2026-12-21). */
export const paneBinding = (scope: string | null, cardId: string) => JSON.stringify(["pane", scope, cardId]);
/**
 * The 我的图标 drawn for a page as one icon: its own, else its first pane's (a pane brought out of a capsule; a
 * capsule's first pane where one icon stands for the page — lib/shelfIcons pageGlyph). The capsule itself draws each
 * pane's (paneIconKey).
 */
export function pageIconKey(bindings: Readonly<Record<string, string>>, scope: string | null, page: { id: string; cards: readonly { id: string }[] }): string | undefined {
  const first = page.cards[0];
  return bindings[pageBinding(scope, page.id)] ?? (first ? bindings[paneBinding(scope, first.id)] : undefined);
}
/** A capsule pane's 我的图标: its own, else (the first pane) one picked for its page before panes had their own. */
export function paneIconKey(bindings: Readonly<Record<string, string>>, scope: string | null, pageId: string, cardId: string, first: boolean): string | undefined {
  return bindings[paneBinding(scope, cardId)] ?? (first ? bindings[pageBinding(scope, pageId)] : undefined);
}
export const projectBinding = (instance: string, id: string) => JSON.stringify(["project", instance, id]);
export const iconText = (label: IconLabel, locale: string) => typeof label === "string" ? label : label[locale.startsWith("zh") ? "zh-CN" : "en"];
export const iconKey = (id: string, entry: string) => id + "/" + entry;

function subscribe(listener: () => void) {
  subscribers.add(listener);
  if (!start && typeof window !== "undefined" && window.cutex?.iconPacks) {
    start = window.cutex.iconPacks.list().catch(() => null).then(result => {
      if (state.loaded) return;
      if (result && "packs" in result) acceptCatalog(result);
      else { state = { ...state, unavailable: true }; emit(); }
    });
  }
  return () => { subscribers.delete(listener); };
}
export function useIconPacks() { return useSyncExternalStore(subscribe, current, current); }
export function useIconBindings() { return useSyncExternalStore(subscribe, () => state.bindings, () => state.bindings); }
export function iconBindings() { return state.bindings; }
export function bindIcon(target: string, value: string | null) {
  if ((state.bindings[target] ?? null) === value) return;
  const bindings = { ...state.bindings };
  if (value) bindings[target] = value;
  else delete bindings[target];
  state = { ...state, bindings };
  try { localStorage.setItem(STORAGE, JSON.stringify(bindings)); } catch { /* session only */ }
  emit();
}

export function acceptCatalog(result: IconPackResult, removed?: { pack: string; entry?: string }) {
  if (!result || "error" in result) return;
  const index = new Map<string, IconItem>();
  for (const pack of result.packs) for (const entry of pack.entries) {
    const key = iconKey(pack.id, entry.id);
    index.set(key, { ...entry, pack, key });
  }
  // Keep the underlying host icon intact. A confirmed replacement can drop individual IDs.
  let bindings = state.bindings;
  const stale = Object.entries(bindings).filter(([, key]) =>
    (removed && (removed.entry ? key === iconKey(removed.pack, removed.entry) : key.startsWith(removed.pack + "/"))) ||
    (state.index.has(key) && !index.has(key)));
  if (stale.length) {
    const next = { ...bindings };
    for (const [target] of stale) delete next[target];
    bindings = next;
    try { localStorage.setItem(STORAGE, JSON.stringify(next)); } catch { /* session only */ }
  }
  state = { packs: result.packs, index, bindings, loaded: true, unavailable: false };
  images.clear();
  emit();
}

function words(label?: IconLabel) { return !label ? "" : typeof label === "string" ? label : label.en + " " + label["zh-CN"]; }
export function matchingIcons(items: Iterable<IconItem>, query: string, pack?: string) {
  const q = query.trim().toLowerCase();
  return Array.from(items).filter(i => (!pack || i.pack.id === pack) &&
    (!q || [i.id, words(i.name), words(i.group), words(i.pack.name), ...i.tags].join(" ").toLowerCase().includes(q)));
}

const images = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
const safeBitmap = /^data:image\/(png|webp);base64,([a-zA-Z0-9+/=]+)$/;
function getImage(key: string, read: () => Promise<string | null | undefined>) {
  const ready = images.get(key);
  if (ready) return Promise.resolve(ready);
  const running = pending.get(key);
  if (running) return running;
  const promise = Promise.resolve().then(read).then(url => {
    if (!url || url.length > 88000 || !safeBitmap.test(url)) return null;
    images.set(key, url);
    if (images.size > 192) images.delete(images.keys().next().value!);
    return url;
  }).catch(() => null).finally(() => pending.delete(key));
  pending.set(key, promise);
  return promise;
}
const localImage = (version: string) => getImage(version, async () => window.cutex?.iconPacks?.image(version));
export function avatarFromIcon(item: IconItem) {
  return localImage(item.images[appSchemeNow()] ?? item.images.image);
}

export async function iconUpload(key: string): Promise<NonNullable<ProjectPictureWrite["picture"]>> {
  const icon = state.index.get(key);
  if (!icon) throw new Error("icon missing");
  const read = async (version: string): Promise<ProjectBitmap> => {
    const data = safeBitmap.exec(await localImage(version) ?? "");
    if (!data) throw new Error("icon missing");
    return { content_type: data[1] === "png" ? "image/png" : "image/webp", data: data[2]! };
  };
  const { image, dark, light } = icon.images;
  const [base, night, day] = await Promise.all([read(image), dark && read(dark), light && read(light)]);
  return { mode: icon.mode, image: base, ...(night && { dark: night }), ...(day && { light: day }) };
}

const schemeListeners = new Set<() => void>();
let unwatch: (() => void) | undefined;
function subscribeScheme(fn: () => void) {
  schemeListeners.add(fn);
  unwatch ??= watchAppScheme(() => { for (const l of schemeListeners) l(); });
  return () => { schemeListeners.delete(fn); if (!schemeListeners.size) { unwatch?.(); unwatch = undefined; } };
}

/** Only mounted pictures subscribe. One theme watcher and one request per host / project / hash. */
export function usePackBitmap(ref: PictureRef, size: number, preview?: "light" | "dark") {
  const { index } = useIconPacks();
  const scheme = useSyncExternalStore(subscribeScheme, appSchemeNow, () => "light" as const);
  const mode = preview ?? scheme;
  const remote = "hostId" in ref ? ref : null;
  const local = "key" in ref ? index.get(ref.key) : null;
  const version = remote ? (mode === "dark" ? remote.image.dark_version : remote.image.light_version) ?? remote.image.version
    : local && ((size <= 16 && local.images.small) || local.images[mode] || local.images.image);
  const host = remote?.hostId, project = remote?.projectId;
  const key = remote ? JSON.stringify([host, remote.scope, project, version]) : version;
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!key || !version || loaded?.key === key) return;
    let active = true;
    const request = host && project
      ? getImage(key, async () => {
        const result = await window.cutex?.apiFor?.(host)?.projectIconPicture(project, version);
        return result?.dataUrl;
      })
      : localImage(version);
    void request.then(url => { if (active && url) setLoaded({ key, url }); });
    return () => { active = false; };
  }, [key, host, project, version, index, loaded?.key]);
  return { src: key && (loaded?.key === key ? loaded.url : images.get(key)), mask: (remote?.image.mode ?? local?.mode) === "mask" };
}
