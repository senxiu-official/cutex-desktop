// Registry texts in the UI language (catalog keys from ./nextUpMessages).
import { useCallback } from "react";
import { currentLocale, translate, useI18n, type MessageKey } from "../../i18n";
import { nextUpKey } from "./nextUpMessages";
import { langOf, type Text } from "./nextUpRegistry";

/** The catalog entry, else the registry's own zh / en choice (a text without a key, or a catalog without the entry). */
function resolve(text: Text, locale: string | undefined, lookup: (key: MessageKey) => string): string {
  const key = nextUpKey(text) as MessageKey | undefined;
  const said = key ? lookup(key) : undefined;
  return said !== undefined && said !== key ? said : text[langOf(locale)];
}

/** A registry text in the UI language, with display terms applied. `{var}`s stay for `fill`. */
export function useNextUpText(): (text: Text) => string {
  const { t, locale } = useI18n();
  return useCallback((text: Text) => resolve(text, locale, key => t(key)), [t, locale]);
}

/** The same outside React (toasts from store callbacks). */
export function nextUpText(text: Text): string {
  return resolve(text, currentLocale(), key => translate(key));
}
