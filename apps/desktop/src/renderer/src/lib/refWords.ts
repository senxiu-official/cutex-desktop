// The words of bare `cutex:<kind>/…` references in one-line previews (lib/previewRefs): this app's translation, or
// none (the kind) where the catalog is not there (a caller without the i18n runtime).
import * as i18n from "../i18n";
import { REF_WORD_KEYS } from "./previewRefs";

export function refWord(kind: string): string | null {
  const key = REF_WORD_KEYS[kind];
  if (!key) return null;
  try { return i18n.translate(key); } catch { return null; }
}
