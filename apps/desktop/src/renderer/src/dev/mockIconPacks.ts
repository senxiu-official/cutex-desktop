// Vite's canned-data preview only. All marks are drawn locally. No file reads or native dialogs.
import { sha256Hex, type ProjectBitmap } from "@cutex-desktop/cutex-client";
import type { IconPack, IconPacksBridge } from "../../../shared/iconPacks";

const pictures = new Map<string, string>();
export async function mockBitmap(image: ProjectBitmap) {
  const key = await sha256Hex(Uint8Array.from(atob(image.data), c => c.charCodeAt(0)));
  pictures.set(key, `data:${image.content_type};base64,${image.data}`);
  return key;
}
export const mockBitmapUrl = (key: string) => pictures.get(key) ?? null;

async function sample(id: string, offset: number): Promise<IconPack> {
  const names = ["星轨", "云岚", "繁花", "飞羽", "月影", "远帆", "橙光", "新叶", "星河", "山海", "潮汐", "晨曦"];
  const en = ["Orbit", "Cloud", "Bloom", "Wing", "Moon", "Sail", "Amber", "Leaf", "Galaxy", "Range", "Tide", "Dawn"];
  const colours = ["#4c7cec", "#1ba99d", "#e58155", "#ac6dd3", "#6ead63", "#e66b8a"];
  const draw = async (i: number, dark = false) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    ctx.translate(64, 64);
    const n = 3 + i % 5;
    for (let j = 0; j < n; j++) {
      ctx.rotate(Math.PI * 2 / n);
      ctx.fillStyle = i % 4 === 3 ? "#202020" : colours[(i + offset + j % 2 + Number(dark)) % colours.length]!;
      ctx.beginPath();
      ctx.ellipse(0, 32, 12, 26, (i % 3) * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fillStyle = dark ? "#f6cb65" : "#f29835"; ctx.fill();
    return mockBitmap({ content_type: "image/png", data: canvas.toDataURL().split(",")[1]! });
  };
  return { id, name: { "zh-CN": "夜航", en: "Night Sailing" }, entries: await Promise.all(names.map(async (name, i) => ({
    id: "mark-" + i, name: { "zh-CN": name, en: en[i]! }, group: i < 6 ? { "zh-CN": "星空", en: "Sky" } : { "zh-CN": "原野", en: "Field" },
    tags: ["sample"], mode: i % 4 === 3 ? "mask" as const : "original" as const, images: { image: await draw(i), dark: await draw(i, true) },
  }))) };
}

export function mockIconPacks(): IconPacksBridge {
  let packs: IconPack[] = [];
  let seq = 0;
  let pending: IconPack | undefined;
  const load = async (replace?: string) => {
    pending = await sample(replace ?? "sample-" + seq, seq++);
    const updated = packs.find(p => p.id === replace)?.entries.length ?? 0;
    return { preview: { token: String(seq), replace, name: pending.name,
      added: pending.entries.length - updated, updated, removed: 0, skipped: 0 } };
  };
  let seed = new URLSearchParams(location.search).has("iconPacks");
  return {
    async list() { if (seed) { seed = false; packs.push(await sample("sample-" + seq, seq++)); } return { packs }; },
    async image(key) { return mockBitmapUrl(key); },
    choose: (_, replace) => load(replace),
    drop: load,
    async finish(token, apply) {
      const pack = pending;
      if (!pack || token !== String(seq)) return { error: "missing" };
      pending = undefined;
      if (!apply) return null;
      packs = packs.some(p => p.id === pack.id) ? packs.map(p => p.id === pack.id ? pack : p) : [...packs, pack];
      return { packs };
    },
    async group(id, entry, group) {
      packs = packs.map(p => p.id !== id ? p : { ...p, entries: p.entries.map(e => e.id === entry ? { ...e, group: group.trim() || undefined } : e) });
      return { packs };
    },
    async remove(id, entry) {
      packs = packs.flatMap(p => {
        const entries = p.entries.filter(e => e.id !== entry);
        return p.id !== id ? [p] : entry && entries.length ? [{ ...p, entries }] : [];
      });
      return { packs };
    },
  };
}
