// The system line cutex puts first on a delegation message (asks/render.rs, asks/revisions.rs, asks/scheduler.rs), as
// one value: a revision (`[delegation <id> · revision vN]`, read by lib/delegationRevisions' parser), an attempt
// (`[delegation <id> · attempt N]`), its continuation (`… · attempt N · continue]`), a reminder after compaction
// (`[delegation reminder]`), a results batch (`[delegation results]`), or another `[delegation …]` line this app does
// not know yet (kept as a short visible code, never shown as the raw line). Views that only have the text (project
// communications: bus rows carry no delegation view) use it; the conversation timeline keeps its structured views.
import { askBrief, parseDelegationRevision } from "./delegationRevisions";

export type DelegationHeader =
  | { kind: "revision"; askRef: string; revision: string; supersedes: string | null; text: string }
  | { kind: "attempt"; askRef: string; attempt: number; text: string }
  | { kind: "continue"; askRef: string; attempt: number; text: string }
  | { kind: "reminder"; askRef: null; text: string }
  | { kind: "results"; askRef: null; text: string }
  /** `code`: the line's words inside the brackets after the delegation (at most CODE_MAX characters). */
  | { kind: "unknown"; askRef: string | null; code: string; text: string };

const ATTEMPT = /^\[delegation (\S+) · attempt (\d+)( · continue)?\] from .+$/;
const ANY = /^\[delegation(?: ([^\s\]]+))?([^\]]*)\]\s*(.*)$/;
const CODE_MAX = 40;
/** A delegation id as cutex writes it (full or the short display form); anything else is not taken as one. */
const ASK_REF = /^(?:delegation|ask)-[0-9A-Za-z-]+$/;

function split(text: string): { first: string; rest: string } {
  const nl = text.indexOf("\n");
  return { first: (nl < 0 ? text : text.slice(0, nl)).trim(), rest: nl < 0 ? "" : text.slice(nl + 1) };
}

/** The delegation system line a message starts with, or null when it does not start with `[delegation`. */
export function parseDelegationHeader(text: string): DelegationHeader | null {
  const body = text.trimStart();
  if (!body.startsWith("[delegation")) return null;
  const revision = parseDelegationRevision(body);
  if (revision) return { kind: "revision", askRef: revision.askRef, revision: revision.id, supersedes: revision.supersedes, text: revision.text };
  const { first, rest } = split(body);
  const attempt = ATTEMPT.exec(first);
  if (attempt) {
    const n = Number(attempt[2]);
    // The brief out of the rendered ASK (lib/delegationRevisions askBrief), else the text after the line.
    const brief = askBrief(body, false) ?? rest.trim();
    return attempt[3] ? { kind: "continue", askRef: attempt[1]!, attempt: n, text: brief } : { kind: "attempt", askRef: attempt[1]!, attempt: n, text: brief };
  }
  const any = ANY.exec(first);
  if (!any) return null;
  const [, word = "", tail = "", after = ""] = any;
  const words = (word + tail).trim();
  // The rest of the first line is the sender (`from agent lead`), not text.
  const more = [/^from /.test(after) ? "" : after, rest].map((s) => s.trim()).filter(Boolean).join("\n");
  if (words === "reminder") return { kind: "reminder", askRef: null, text: more };
  if (words === "results") return { kind: "results", askRef: null, text: more };
  const ref = ASK_REF.test(word) ? word : null;
  const inner = (ref ? tail : words).replace(/^\s*·\s*/, "").trim();
  const code = inner.length > CODE_MAX ? `${inner.slice(0, CODE_MAX - 1)}…` : inner;
  return { kind: "unknown", askRef: ref, code: code || "delegation", text: more };
}
