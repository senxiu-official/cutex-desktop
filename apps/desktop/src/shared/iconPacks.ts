// Private, inert images. The renderer knows only catalog keys and normalized bitmaps.
export const ICON_PACK_CHANNEL = "cutex-desktop:icon-packs";
export type IconMode = "original" | "mask";
export type IconVariant = "image" | "dark" | "light" | "small";
export type IconLabel = string | { "zh-CN": string; en: string };
export type IconImages = { image: string } & Partial<Record<Exclude<IconVariant, "image">, string>>;
export interface PackIcon {
  id: string;
  name: IconLabel;
  group?: IconLabel;
  tags: string[];
  mode: IconMode;
  images: IconImages;
}
export interface IconPack { id: string; name: IconLabel; entries: PackIcon[] }
export type PackFailure = "invalid" | "limit" | "unsafe" | "empty" | "decode" | "busy" | "storage" | "missing";
export type IconPackResult = { packs: IconPack[]; skipped?: number } | { error: PackFailure } | null;
export interface PackPreview {
  token: string;
  name: IconLabel;
  replace?: string;
  added: number;
  updated: number;
  removed: number;
  skipped: number;
}
export type PackReview = { preview: PackPreview } | { error: PackFailure } | null;
export type IconPackRequest =
  | { op: "finish"; token: string; apply: boolean }
  | { op: "list" }
  | { op: "image"; version: string }
  | { op: "choose"; kind: "folder" | "zip"; replace?: string }
  | { op: "drop"; path: string; replace?: string }
  | { op: "group"; pack: string; entry: string; group: string }
  | { op: "remove"; pack: string; entry?: string };
export interface IconPacksBridge {
  list(): Promise<IconPackResult>;
  image(version: string): Promise<string | null>;
  choose(kind: "folder" | "zip", replace?: string): Promise<PackReview>;
  drop(replace?: string): Promise<PackReview>;
  finish(token: string, apply: boolean): Promise<IconPackResult>;
  group(pack: string, entry: string, group: string): Promise<IconPackResult>;
  remove(pack: string, entry?: string): Promise<IconPackResult>;
}
