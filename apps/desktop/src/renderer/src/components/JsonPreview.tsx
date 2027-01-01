// A tool call's arguments / result as structured lines in its hover card (owner 2026-12-28): key and value per line,
// nested values indented under their key, long strings cut with 展开, long lists cut with 「还有 N 项」. Text that is not
// JSON stays text (`jsonValue` returns undefined for it). Pure display: nothing is read or sent.
import { useState } from "react";
import { useI18n } from "../i18n";

/** Strings longer than this are cut until 展开. */
const LONG = 160;
/** Entries shown per object / list. */
const ENTRIES = 20;
/** Deeper values show as one short line. */
const DEPTH = 6;

/** The value of a JSON object or list written as text, else undefined (a bare string, number or other text stays text). */
export function jsonValue(text: string | null | undefined): object | undefined {
  const s = text?.trim();
  if (!s || (s[0] !== "{" && s[0] !== "[")) return undefined;
  try {
    const v: unknown = JSON.parse(s);
    return v && typeof v === "object" ? v : undefined;
  } catch {
    return undefined;
  }
}

function Str({ value }: { value: string }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const cut = !all && value.length > LONG;
  return (
    <span className="break-words whitespace-pre-wrap text-foreground" data-json-string="">
      {cut ? `${value.slice(0, LONG)}…` : value}
      {cut && (
        <button type="button" className="ml-1 text-accent hover:underline" data-json-show="" onClick={() => setAll(true)}>
          {t("jsonPreview.showString")}
        </button>
      )}
    </span>
  );
}

function Leaf({ value }: { value: unknown }) {
  if (typeof value === "string") return <Str value={value} />;
  if (value === null) return <span className="font-mono text-subtle">null</span>;
  if (typeof value === "number" || typeof value === "boolean") return <span className="font-mono text-accent">{String(value)}</span>;
  // An empty object / list.
  return <span className="font-mono text-subtle">{Array.isArray(value) ? "[]" : "{}"}</span>;
}

/** A value as one line of JSON; a value too deep for this runtime's stack (stringify throws) shows as 「…」 (review P3). */
function oneLine(v: unknown): string {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return "…";
  }
}

const isBranch = (v: unknown): v is object => !!v && typeof v === "object" && Object.keys(v).length > 0;

function Entries({ value, depth }: { value: object; depth: number }) {
  const { t } = useI18n();
  const list = Array.isArray(value);
  const entries = Object.entries(value);
  return (
    <div className={depth ? "ml-1 border-l border-border pl-2" : ""} data-json-level={depth}>
      {entries.slice(0, ENTRIES).map(([key, v]) => {
        const label = <span className="shrink-0 text-subtle" data-json-key="">{list ? `${Number(key) + 1}.` : `${key}:`}</span>;
        if (isBranch(v) && depth < DEPTH) {
          return (
            <div key={key} className="min-w-0">
              {label}
              <Entries value={v} depth={depth + 1} />
            </div>
          );
        }
        return (
          <div key={key} className="flex min-w-0 gap-1">
            {label}
            <span className="min-w-0">{isBranch(v) ? <Str value={oneLine(v)} /> : <Leaf value={v} />}</span>
          </div>
        );
      })}
      {entries.length > ENTRIES && <div className="text-subtle" data-json-more="">{t("jsonPreview.more", { count: entries.length - ENTRIES })}</div>}
    </div>
  );
}

const TITLES = { arguments: "jsonPreview.arguments", result: "jsonPreview.result" } as const;

/** One titled part (`label` 「arguments」 / 「result」, shown in the owner's language): structured when `value` is JSON
 *  (an object or list), else its text. */
export function JsonSection({ label, value }: { label: string; value: unknown }) {
  const { t } = useI18n();
  const structured = isBranch(value);
  const title = Object.hasOwn(TITLES, label) ? t(TITLES[label as keyof typeof TITLES]) : label;
  return (
    <div className="min-w-0" data-json-section={label}>
      <div className="font-medium text-muted">{title}</div>
      {structured ? <Entries value={value} depth={0} /> : <div className="break-words whitespace-pre-wrap text-muted">{typeof value === "string" ? value : oneLine(value)}</div>}
    </div>
  );
}
