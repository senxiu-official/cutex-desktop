// Shared offline dictionary for quick switch and agent mentions. Both use literal results until the chunk arrives.
/**
 * One searchable character of a title for pinyin search: a Chinese character with its readings (toneless,
 * the likely one first; ü also as v and u), or a Latin letter / digit as itself. Spaces and punctuation
 * are not units (a match runs across them).
 */
export interface PinyinUnit {
  /** Its place in the title (code units). */
  at: number;
  /** Its length in the title (2 for a character outside the BMP). */
  len: number;
  /** Lower-case readings; a Latin letter / digit: [itself]. */
  syl: readonly string[];
  /** A Chinese character (a match must use at least one). */
  zh: boolean;
}

export type PinyinLib = Pick<typeof import("pinyin-pro"), "pinyin">;

let loading: Promise<PinyinLib | null> | null = null;
let loaded: PinyinLib | null = null;

/** pinyin-pro, loaded once (null: the chunk failed to load — literal matching only). */
export function loadPinyin(): Promise<PinyinLib | null> {
  loading ??= import("pinyin-pro").then(
    (m) => (loaded = { pinyin: m.pinyin }),
    () => null,
  );
  return loading;
}

/** pinyin-pro when an earlier open loaded it already (the next palette has pinyin from its first frame). */
export function pinyinNow(): PinyinLib | null {
  return loaded;
}

/** A Chinese character (the BMP ideographs and extension A, compatibility ideographs) or one outside the BMP. */
const HAN = /^(?:[㐀-䶿一-鿿豈-﫿]|[\uD840-\uD87F][\uDC00-\uDFFF])$/;
const LATIN = /^[a-z0-9]$/i;

/** A reading without tones; ü (and pinyin-pro's v) also as v and u, so 「lv」 and 「lu」 both find 绿. */
function toneless(reading: string): string[] {
  const plain = reading
    .toLowerCase()
    .replace(/[üǖǘǚǜ]/g, "v")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!/^[a-z]+$/.test(plain)) return [];
  return plain.includes("v") ? [plain, plain.replace(/v/g, "u")] : [plain];
}

const cache = new Map<string, readonly PinyinUnit[] | null>();
const CACHE_MAX = 4000;

/** The title's units; null when it has no Chinese character (nothing to add to literal matching). */
export function pinyinUnits(title: string, lib: PinyinLib): readonly PinyinUnit[] | null {
  const known = cache.get(title);
  if (known !== undefined) {
    // Map iteration order tracks recency for both the palette and the composer.
    cache.delete(title);
    cache.set(title, known);
    return known;
  }
  let units: PinyinUnit[] | null = null;
  if (/[㐀-䶿一-鿿豈-﫿\uD840-\uD87F]/.test(title)) {
    try {
      units = [];
      let at = 0;
      for (const ch of lib.pinyin(title, { toneType: "none", type: "all" })) {
        const origin = ch.origin;
        if (ch.isZh || HAN.test(origin)) {
          // The likely reading first, then the other readings of a polyphonic character (重: chong, zhong).
          const syl = [...new Set([...toneless(ch.pinyin), ...ch.polyphonic.flatMap(toneless)])];
          if (syl.length) units.push({ at, len: origin.length, syl, zh: true });
        } else if (LATIN.test(origin)) units.push({ at, len: origin.length, syl: [origin.toLowerCase()], zh: false });
        at += origin.length;
      }
      // The readings must line up with the title; anything else: literal matching only.
      if (at !== title.length || !units.some((u) => u.zh)) units = null;
    } catch {
      units = null;
    }
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(title, units);
  return units;
}
