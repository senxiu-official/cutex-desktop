import type { CommitTarget } from "@cutex-desktop/browser-cdp";
import type { BrowserAction } from "@cutex-desktop/browser-protocol";

/** Accessible-name prefixes of a button / link that commits something. CJK: plain prefix;
 * latin: whole word at the start ("delete draft" matches, "postpone" does not). */
export const SEND_LEXICON = [
  "发送", "发出", "提交", "发布", "付款", "支付", "购买", "下单", "确认", "删除", "回复",
  "send", "submit", "post", "publish", "reply", "pay", "buy", "order", "confirm", "delete",
] as const;
export const SEND_LABEL_MAX_CODE_POINTS = 120;
export interface SendClassification { action: "click" | "dblclick" | "press"; label: string; key?: string }

const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "url", "tel", "password", "number"]);
const LATIN_WORD = /^[a-z]+$/;
const WORD_CHARACTER = /^[\p{L}\p{M}]/u;
const MODIFIERS: Record<string, string> = {
  ctrl: "Ctrl", control: "Ctrl", meta: "Meta", cmd: "Meta", command: "Meta", super: "Meta", win: "Meta", os: "Meta",
  alt: "Alt", option: "Alt", opt: "Alt", shift: "Shift",
};
const MODIFIER_ORDER = ["Ctrl", "Alt", "Shift", "Meta"];

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

/** A key combo such as "Enter", "Control+Enter", "Meta+Enter" or " " (Space). */
function parseKey(raw: string): { key: string; modifiers: Set<string>; label: string } {
  const split = raw.length > 1 ? raw.lastIndexOf("+", raw.length - 2) : -1;
  const main = raw.slice(split + 1);
  const modifiers = new Set<string>();
  const unknown: string[] = [];
  if (split >= 0) for (const token of raw.slice(0, split).split("+")) {
    const name = token.trim().toLowerCase();
    if (Object.hasOwn(MODIFIERS, name)) modifiers.add(MODIFIERS[name]!);
    else unknown.push(token.trim() || "?");
  }
  const lower = main.trim().toLowerCase();
  const key = lower === "enter" || lower === "return" || main === "\r" || main === "\n" ? "Enter"
    : main === " " || lower === "space" || lower === "spacebar" ? "Space" : main;
  const ordered = [...MODIFIER_ORDER.filter(name => modifiers.has(name)), ...unknown];
  for (const token of unknown) modifiers.add(token);
  return { key, modifiers, label: [...ordered, key].join("+") };
}

function lexiconMatch(name: string | null): boolean {
  if (!name) return false;
  const text = normalize(name).toLowerCase();
  return SEND_LEXICON.some(word => {
    if (!text.startsWith(word)) return false;
    if (!LATIN_WORD.test(word)) return true;
    return !WORD_CHARACTER.test(text.slice(word.length));
  });
}
const namedCommit = (target: CommitTarget) =>
  (target.role === "button" || target.role === "link") && lexiconMatch(target.name);
const submitControl = (target: CommitTarget) =>
  target.tag === "input" && (target.type === "submit" || target.type === "image")
  || target.tag === "button" && target.type === "submit" && target.formOwner === true;
/** HTML implicit submission: Enter in a text field submits its form if the form has a submit
 * button or this is the form's only text field. */
const implicitSubmission = (target: CommitTarget) =>
  target.tag === "input" && TEXT_INPUT_TYPES.has(target.type ?? "text") && target.formOwner === true
  && (target.formHasSubmit === true || target.formTextFields === 1);
const editable = (target: CommitTarget) =>
  target.editable === true || target.role === "textbox" || target.role === "searchbox";

function label(target: CommitTarget): string {
  const name = normalize(target.name ?? "");
  if (name) return Array.from(name).slice(0, SEND_LABEL_MAX_CODE_POINTS).join("");
  return target.type ?? target.tag ?? "element";
}

/**
 * Whether an agent click / press would send or submit, from the executor's structural
 * description of its target. Unrecognised by design: nameless icon buttons, role-less click
 * handlers, other site shortcuts, 下一步 / 继续, and every action other than click / press.
 */
export function classifySend(action: BrowserAction, target: CommitTarget | null): SendClassification | null {
  if (!target) return null;
  if (action.kind === "click" || action.kind === "dblclick") {
    const control = [target, ...target.ancestors ?? []].find(node => submitControl(node) || namedCommit(node));
    // Accepting a confirmation or submitting a prompt can commit even behind a neutral label.
    if (action.kind === "click" && action.dialog?.response === "accept" && action.dialog.type !== "alert")
      return { action: "click", label: label(control ?? target) };
    return control ? { action: action.kind, label: label(control) } : null;
  }
  if (action.kind !== "press") return null;
  const combo = parseKey(action.key);
  const plain = combo.modifiers.size === 0;
  if (combo.key === "Space" && plain) {
    const control = [target, ...target.ancestors ?? []].find(node => submitControl(node) || namedCommit(node));
    return control ? { action: "press", label: label(control), key: combo.label } : null;
  }
  const hit = combo.key === "Enter" && plain ? implicitSubmission(target) || submitControl(target) || namedCommit(target)
      || target.tag === "textarea" || (target.tag !== "input" && editable(target))
    : combo.key === "Enter" && (combo.modifiers.has("Ctrl") || combo.modifiers.has("Meta")) ? editable(target)
    : false;
  return hit ? { action: "press", label: label(target), key: combo.label } : null;
}

export type SendTargetFacts = string | null;

export function matchesSendTarget(previous: SendTargetFacts, current: SendTargetFacts): boolean {
  return previous !== null && previous === current;
}

export function sendTargetFacts(input: { url: string | undefined; documentEpoch: number | undefined; navigation: number | undefined; pageGeneration: number | undefined; target: CommitTarget | null }): SendTargetFacts {
  let origin: string | null = null;
  try { origin = input.url ? new URL(input.url).origin : null; } catch { origin = null; }
  if (!origin || !input.target || input.pageGeneration === undefined) return null;
  const nodes = [input.target, ...input.target.ancestors ?? []];
  const target = nodes.map(node => [node.backendNodeId, node.tag, node.type, node.role, node.name,
    node.editable, node.formOwner, node.formHasSubmit, node.formTextFields, ...("multiple" in node ? [node.multiple] : [])]);
  return JSON.stringify([origin, input.documentEpoch ?? null, input.navigation ?? null, input.pageGeneration, target]);
}
