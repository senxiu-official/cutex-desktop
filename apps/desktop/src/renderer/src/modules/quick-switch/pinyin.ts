import type { QsItem } from "./model";
import { pinyinUnits, type PinyinLib } from "../../lib/pinyin";

export { loadPinyin, pinyinNow, pinyinUnits } from "../../lib/pinyin";

/** The items with their titles' pinyin (unchanged objects where there is none). */
export function withPinyin(items: readonly QsItem[], lib: PinyinLib | null): QsItem[] {
  if (!lib) return items as QsItem[];
  return items.map((item) => {
    const units = pinyinUnits(item.title, lib);
    return units ? { ...item, pinyin: units } : item;
  });
}
