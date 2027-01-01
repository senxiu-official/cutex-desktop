import type { Json } from "../types";
import type { SideOpenInput } from "../../../../shared/sideChat";
import type { SideQuote } from "./model";

/** `quote`: a passage for 批注追问 (index.ts), shown above the composer and sent with the owner's note; its source is
 *  `quoteTurnId`, else `turnId` (the turn the side chat forks at). `draft`: a note carried into a reopened side chat,
 *  put in the composer and never sent by itself (unlike `text`, which a new side chat sends). */
export type SideParams = { text?: string; quote?: string; quoteTurnId?: string; draft?: string; turnId?: string; lastTurnId?: string; model?: string;
  /** In-app only (never from a ref's params): the archived side chat a new one takes over from after its host lost it
   *  (shown above it), and one carried along into it (带上之前的内容). Chat ids of archive.ts. */
  after?: string; carry?: string;
  /** In-app only: this request's turn was already put into the open side chat as a quote (takeSideTurn). */
  turnTaken?: boolean;
  /** In-app only: the intent came with its own text, quote or note (set by initSide). */
  explicit?: boolean };
// One-shot prompts stay in memory, not in the container's persisted 4 KiB state.
export type SideState = { chatId?: string; start?: string; request?: string };
const starts = new Map<string, SideParams>();
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const id = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9._:-]{1,200}$/.test(v) && v !== "." && v !== "..";
export function parseSideParams(raw: Json): SideParams | null {
  if (!record(raw)) return null;
  const result: SideParams = {};
  for (const name of ["turnId", "lastTurnId", "quoteTurnId"] as const) {
    if (raw[name] !== undefined) { if (!id(raw[name])) return null; result[name] = raw[name] as string; }
  }
  for (const name of ["text", "quote", "draft"] as const) {
    if (raw[name] === undefined) continue;
    if (typeof raw[name] !== "string" || new TextEncoder().encode(raw[name] as string).length > 65_536) return null;
    result[name] = raw[name] as string;
  }
  if (raw.model !== undefined) {
    if (typeof raw.model !== "string" || !raw.model.trim() || /[\u0000-\u001f\u007f]/.test(raw.model) || new TextEncoder().encode(raw.model).length > 200) return null;
    result.model = raw.model;
  }
  return result;
}
export function initSide(params: SideParams, previous: SideState | null): SideState {
  // Whether it brought anything of its own is fixed here, before any entry takes its text / quote / note (review
  // dfb805ccb P1-3: a reattached open hands the same intent on as the request after taking them).
  const token = crypto.randomUUID(); starts.set(token, { ...params, explicit: !!(params.text || params.quote || params.draft) });
  // These are only pending UI intents, never daemon threads. Bound forgotten intents.
  if (starts.size > 256) starts.delete(starts.keys().next().value!);
  return previous?.chatId ? { chatId: previous.chatId, request: token } : { start: previous?.start ?? token };
}
export function restoreSide(raw: Json): SideState | null {
  return record(raw) && id(raw.chatId) ? { chatId: raw.chatId as string } : null;
}
export function sideStart(token?: string): SideParams { return (token && starts.get(token)) || {}; }
export function takeSideText(token?: string): string {
  const params = sideStart(token), text = params.text ?? "";
  if (token && text) starts.set(token, { ...params, text: undefined });
  return text;
}
/** The pending quote of an open intent, once (like takeSideText). */
export function takeSideQuote(token?: string): SideQuote | null {
  const params = sideStart(token), text = params.quote ?? "";
  if (!text.trim()) return null;
  if (token) starts.set(token, { ...params, quote: undefined, quoteTurnId: undefined });
  return { text, turnId: params.quoteTurnId ?? params.turnId ?? null };
}
/** The carried note of an open intent, once. */
export function takeSideDraft(token?: string): string {
  const params = sideStart(token), draft = params.draft ?? "";
  if (token && draft) starts.set(token, { ...params, draft: undefined });
  return draft;
}
/** The archived side chat a new one took over from / carries along, once. */
export function takeSideCarried(token?: string): { after: string | null; carry: string | null } {
  const params = sideStart(token);
  if (token && (params.after || params.carry)) starts.set(token, { ...params, after: undefined, carry: undefined });
  return { after: params.after ?? null, carry: params.carry ?? null };
}
/**
 * 「从这个回合开侧边对话」 while one is open from another turn (direction B, owner 2026-12-22): that turn goes into the open
 * side chat as a quote instead of asking to end it. The request's turn, once; null for a request that brings its own
 * text, quote or note (解释这段 / 批注追问 put those in).
 */
export function takeSideTurn(token?: string): string | null {
  const params = sideStart(token);
  if (!token || !params.turnId || params.turnTaken) return null;
  // Decided once, before the request's own text / quote / note is taken (review 1d81cf45b P1-3): a request that brought
  // any of them is never a bare turn later, also after they were consumed, hidden and shown again, or after a pending
  // message unlocked.
  starts.set(token, { ...params, turnTaken: true });
  return params.explicit || params.text || params.quote || params.draft ? null : params.turnId;
}
/**
 * 「从 … 重开」: the new side chat's intent. What the owner was writing in the old one comes along (its quote, unless the
 * request brings a newer one, and its note); closing the old side chat clears them (review 2026-11-25 P2-1).
 */
export function reopenParams(params: SideParams, carried: { quote?: SideQuote | null; draft?: string; carry?: string | null } | null): SideParams {
  const next: SideParams = { ...params, text: undefined, turnTaken: undefined, explicit: undefined, after: undefined, carry: undefined };
  // A whole turn quoted into the old side chat is where the new one starts: not quoted again.
  const turnItself = carried?.quote?.wholeTurn && carried.quote.turnId === next.turnId;
  if (!next.quote?.trim() && carried?.quote?.text.trim() && !turnItself) {
    next.quote = carried.quote.text;
    if (carried.quote.turnId) next.quoteTurnId = carried.quote.turnId;
  }
  if (carried?.draft?.trim()) next.draft = carried.draft;
  if (carried?.carry) next.carry = carried.carry;
  return next;
}
export function forkInput(params: SideParams, scope: string, model: string): SideOpenInput {
  const selectedModel = params.model?.trim() || model.trim();
  return { ...(params.turnId ? { anchorTurnId: params.turnId } : {}),
    ...(params.lastTurnId ? { lastTurnId: params.lastTurnId } : scope === "through" && params.turnId ? { lastTurnId: params.turnId } : {}),
    ...(selectedModel ? { model: selectedModel } : {}) };
}
