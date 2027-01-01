// The Next Up registry's words as catalog entries (locale audit 2026-12-14, Director): the rows follow the UI
// language like every other string. The words stay in the registry (lib/inputLedger/nextUpRegistry, owner-approved,
// snapshot-tested); this file only gives each registry text a fixed key `nextUp.text.…`, so zh-CN and en carry them,
// the Traditional catalogs are generated from zh-CN (scripts/generate-hant-regions.mjs) and other languages may add
// their own translation of a key (until then they show en through the normal fallback).
// Pure data (the catalogs import it); components resolve through ./nextUpText.
import { REFUSAL_TEXT } from "./actionResult";
import {
  DISABLED_REASONS, LOCAL_HIDE_FAILED, NEXT_UP_DETAILS, NEXT_UP_EFFECTS, NEXT_UP_PANEL_CONTROLS, NEXT_UP_STATES, type Lang, type Text,
} from "./nextUpRegistry";


/** Toasts of Next Up row actions (components/InputStatus, LocalSendStatus). Kept here so they have catalog keys too. */
export const NEXT_UP_TOASTS = {
  /** Registered words of a failed action (the raw code goes to the details panel and the log, never the toast). Only
   *  on a row that has 查看详情 / 查看原因; any other row says the reason itself (actionFailedReason, owner 2026-11-28). */
  actionFailed: { zh: "未能完成，这一行还在；「查看详情」/「查看原因」里有原因", en: "Could not complete; the row stays. “View details” / “View reason” has the cause" },
  actionFailedReason: { zh: "未能完成，这一行还在：{reason}", en: "Could not complete; the row stays: {reason}" },
  actionFailedPlain: { zh: "未能完成，这一行还在", en: "Could not complete; the row stays" },
  /** 立即插入 on a row that already left the wait (inserted, read or the countdown ran out): nothing failed. */
  skipWaitNotWaiting: { zh: "这条已不在等待，无需立即插入", en: "This is no longer waiting; nothing to insert now" },
  clearNoticeFailed: { zh: "未能保存，这条提示还会显示", en: "Could not save; this notice still shows" },
  resendFailed: { zh: "未能重新发送，这一行还在", en: "Could not resend; the row stays" },
  /** The same with the error's reason: this row has no 查看详情, so the toast says why (owner 2026-11-28). */
  resendFailedReason: { zh: "未能重新发送，这一行还在：{reason}", en: "Could not resend; the row stays: {reason}" },
} as const satisfies Record<string, Text>;

/** Registry tables shown by Next Up rows, panels and Help, by key segment. Keys follow the table path. */
const TABLES = {
  state: NEXT_UP_STATES,
  effect: NEXT_UP_EFFECTS,
  panel: NEXT_UP_PANEL_CONTROLS,
  detail: NEXT_UP_DETAILS,
  disabled: DISABLED_REASONS,
  localHideFailed: LOCAL_HIDE_FAILED,
  refusal: REFUSAL_TEXT,
  toast: NEXT_UP_TOASTS,
} as const;

/** Every table path that ends in a text, as literal keys (so they are MessageKeys like any catalog entry). */
type TextPaths<T, P extends string> = T extends Text ? P
  : T extends readonly unknown[] ? { [K in keyof T & `${number}`]: TextPaths<T[K], `${P}.${K}`> }[keyof T & `${number}`]
  : T extends object ? { [K in keyof T & string]: TextPaths<T[K], `${P}.${K}`> }[keyof T & string]
  : never;
type Tables = typeof TABLES;
export type NextUpTextKey = { [K in keyof Tables & string]: TextPaths<Tables[K], `nextUp.text.${K}`> }[keyof Tables & string];

const isText = (value: unknown): value is Text =>
  !!value && typeof value === "object" && typeof (value as Text).zh === "string" && typeof (value as Text).en === "string";

const keys = new Map<Text, NextUpTextKey>();
const catalogs = { zh: {}, en: {} } as Record<Lang, Record<NextUpTextKey, string>>;

function collect(path: string, value: unknown): void {
  if (isText(value)) {
    const key = `nextUp.text.${path}` as NextUpTextKey;
    if (!keys.has(value)) keys.set(value, key);
    catalogs.zh[key] = value.zh;
    catalogs.en[key] = value.en;
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [name, child] of Object.entries(value)) collect(`${path}.${name}`, child);
}
for (const [name, table] of Object.entries(TABLES)) collect(name, table);

export const zhCN: Readonly<Record<NextUpTextKey, string>> = catalogs.zh;
export const en: Readonly<Record<NextUpTextKey, string>> = catalogs.en;

/** The catalog key of a registry text (undefined: not one of the tables above). */
export const nextUpKey = (text: Text): NextUpTextKey | undefined => keys.get(text);
