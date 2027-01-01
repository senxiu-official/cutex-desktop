// Mention grants in the draft (owner 2026-11-28, design `.claude/reports/mention-grants-20261128.md` v2; wire in
// mentions/grants). Pure: which chip carries which access, the intents a send names, the standalone-link paste,
// links inside a pasted block, and the @ list's categories and their keys. The composer and its chips use these; no I/O.
import { agentMentionMarkdown, agentMentionTokens, parseAgentMention } from "./agentMentions";
import { normalizeRights, grantResourceKey, MENTION_GRANTS_MAX_INTENTS, type GrantAgent, type GrantDuration, type GrantIntent, type GrantResource, type GrantRight, type PaRequestRoute } from "./grants";

/**
 * What a chip gives the agent it is sent to. 仅引用: nothing (an ordinary reference); 可查看: see the agent's name and
 * status / read the exact cited artifact version; 可留言: also send quiet notes; 可委托: also delegate (for a Personal
 * Assistant: 请求). Each level includes the ones before it. An artifact has only 仅引用 and 可查看.
 * 唤醒 (rush R4) is separate: a chip's `wake` adds it on top of 可留言 / 可委托 (never by default; grants from before the
 * split keep only their old running-agent wake and are not widened).
 */
export type GrantLevel = "reference" | "view" | "message" | "delegate";
export const AGENT_LEVELS: readonly GrantLevel[] = ["reference", "view", "message", "delegate"];
export const ARTIFACT_LEVELS: readonly GrantLevel[] = ["reference", "view"];
export const levelsFor = (kind: GrantResource["kind"]): readonly GrantLevel[] => (kind === "artifact" ? ARTIFACT_LEVELS : AGENT_LEVELS);

export function rightsOf(level: GrantLevel, kind: GrantResource["kind"], wake = false): GrantRight[] {
  if (level === "reference") return [];
  if (kind === "artifact") return ["read"];
  const rights: GrantRight[] = level === "view" ? ["see"] : level === "message" ? ["see", "message"] : ["see", "message", "delegate"];
  return wake && wakeApplies(level, kind) ? [...rights, "wake"] : rights;
}
/** Wake can ride only on a contact level of an agent chip. */
export const wakeApplies = (level: GrantLevel, kind: GrantResource["kind"]): boolean => kind === "agent" && (level === "message" || level === "delegate");
/** Whether a set of rights includes the separate wake right. */
export const wakeOf = (rights: readonly GrantRight[]): boolean => rights.includes("wake");
/** The highest level a set of rights already covers. */
export function levelOf(rights: readonly GrantRight[], kind: GrantResource["kind"]): GrantLevel {
  if (kind === "artifact") return rights.includes("read") ? "view" : "reference";
  return rights.includes("delegate") && rights.includes("message") ? "delegate" : rights.includes("message") ? "message" : rights.includes("see") ? "view" : "reference";
}
/** Read-only lasts until revoked (no confirmation); contact rights default to seven days and need Apply. */
export const defaultDuration = (level: GrantLevel): GrantDuration => (level === "message" || level === "delegate" ? "7d" : "untilRevoked");
export const needsApply = (level: GrantLevel): boolean => level === "message" || level === "delegate";
/** Why this agent chip cannot take 唤醒 (an older paired host), or null (it can, or already has it, or no wake applies). */
export function wakeUnsupportedReason(chip: Pick<ChipGrant, "resource" | "check">): string | null {
  const { check } = chip;
  if (chip.resource.kind !== "agent" || check.state !== "ready" || check.allowed.includes("wake") || check.existing.includes("wake")) return null;
  return check.unsupportedWake ?? "wakeUnsupported";
}
/**
 * A Personal Assistant chip at 可委托 (请求 for a PA): the grant cannot carry it; the composer sends the owner to this route
 * instead (R2's request authorization, only for a remote Director the PA has contacted). It comes from the PA host's
 * preview, or from its `assistantRequestRoute` refusal of the preparation (the recipient's host cannot tell a remote
 * PA). null for other chips. The chip's intents never include `delegate` for a PA.
 */
export function paRequestRoute(chip: Pick<ChipGrant, "level" | "check" | "failure">): PaRequestRoute | null {
  if (chip.level !== "delegate") return null;
  if (chip.check.state === "ready" && chip.check.requestRoute) return chip.check.requestRoute;
  return chip.failure?.code === "assistantRequestRoute" ? chip.failure.requestRoute ?? null : null;
}
/** Why this agent chip cannot take 可留言 (an older paired host where a message may still wake), or null. */
export function quietMessageUnsupportedReason(chip: Pick<ChipGrant, "resource" | "check">): string | null {
  const { check } = chip;
  if (chip.resource.kind !== "agent" || check.state !== "ready" || check.allowed.includes("message") || check.existing.includes("message")) return null;
  return check.unsupportedMessage ?? null;
}

/** Where a chip's resolve stands (POST /v2/mention-grants/resolve on the conversation's host). */
export type ChipCheck =
  | { state: "checking" }
  /** The recipient can reach it already at this level: the chip is an ordinary reference. */
  | { state: "sufficient"; existing: GrantRight[] }
  | { state: "ready"; existing: GrantRight[]; allowed: GrantRight[]; label?: string; unsupportedWake?: string; unsupportedMessage?: string; requestRoute?: PaRequestRoute }
  | { state: "offline" | "unsupported" | "denied" }
  | { state: "failed"; code: string; retryable: boolean; reasonCode?: string };

/** One resource's access in one draft (the same resource cited twice is one chip). */
export interface ChipGrant {
  key: string;
  resource: GrantResource;
  level: GrantLevel;
  /** Add the separate wake right (only with 可留言 / 可委托 on an agent). Absent / false: no wake (the default). */
  wake?: boolean;
  duration: GrantDuration;
  check: ChipCheck;
  /** The last send refused this chip: the host's code (shown beside the chip with Retry / 仅发送引用). */
  failure?: { code: string; retryable: boolean; cause?: string; requestRoute?: PaRequestRoute } | null;
  /** The id this chip's checks carry (resolve `actionId`, optional; set at the first check). */
  actionId?: string;
}
export type DraftGrants = Readonly<Record<string, ChipGrant>>;

/** A new chip (picked from the @ list, or a standalone link paste): read-only, until revoked, checking. */
export function newChipGrant(resource: GrantResource): ChipGrant {
  return { key: grantResourceKey(resource), resource, level: "view", duration: "untilRevoked", check: { state: "checking" } };
}

/** The access a chip actually adds: none for 仅引用, for an existing-enough reach, or a level the host does not allow. */
export function chipAdds(chip: ChipGrant): boolean {
  if (chip.level === "reference") return false;
  const existing = existingRights(chip.check);
  return !rights0(chip).every(right => existing.includes(right));
}
export function existingRights(check: ChipCheck): GrantRight[] {
  return check.state === "ready" || check.state === "sufficient" ? check.existing : [];
}

/** A send can go: every chip that adds access is checked ready (or adds nothing). */
export function chipBlocksSend(chip: ChipGrant): boolean {
  if (!chipAdds(chip)) return false;
  if (chip.check.state === "sufficient") return false;
  if (chip.check.state !== "ready") return true;
  const { allowed, existing } = chip.check;
  return !rights0(chip).every(right => allowed.includes(right) || existing.includes(right));
}
/** The levels a ready chip may take (the host's allowed rights); before a check, all of them. */
export function levelAllowed(chip: ChipGrant, level: GrantLevel): boolean {
  if (chip.check.state !== "ready") return true;
  const { allowed, existing } = chip.check;
  return rightsOf(level, chip.resource.kind).every(right => allowed.includes(right) || existing.includes(right));
}

/** A short stable chip id (≤ 128) for a resource key: the host names a refused chip by it. */
export function chipIdOf(key: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x5bd1e995) >>> 0;
  }
  return `chip-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

/**
 * The resources the draft still cites (agent chips with a known host; artifact links), by key. `artifactHost`: the
 * conversation's host, or per artifact the host it lives on (a link names no host; the client knows where it found it).
 */
export function citedKeys(text: string, agentHost: (id: string, linkHost: string | null, instanceId?: string) => string | null, artifactHost: string | ((artifactId: string) => string)): Set<string> {
  const hostOfArtifact = typeof artifactHost === "string" ? () => artifactHost : artifactHost;
  const keys = new Set<string>();
  for (const token of agentMentionTokens(text)) {
    const host = agentHost(token.id, token.host, token.instanceId);
    if (host) keys.add(grantResourceKey({ kind: "agent", agent: { hostId: host, sessionId: token.id } }));
  }
  for (const link of artifactLinks(text)) keys.add(grantResourceKey({ kind: "artifact", hostId: hostOfArtifact(link.artifactId), artifactId: link.artifactId, version: link.version }));
  return keys;
}

/** The intents of a send: chips still cited that add access, at most MENTION_GRANTS_MAX_INTENTS. */
export function draftIntents(grants: DraftGrants, cited: ReadonlySet<string>, recipient: GrantAgent): GrantIntent[] {
  const intents: GrantIntent[] = [];
  for (const chip of Object.values(grants)) {
    if (!cited.has(chip.key) || !chipAdds(chip)) continue;
    const rights = normalizeRights(chip.resource.kind, rights0(chip));
    if (!rights) continue;
    if (chip.resource.kind === "agent" && chip.resource.agent.hostId === recipient.hostId && chip.resource.agent.sessionId === recipient.sessionId) continue;
    intents.push({ chipId: chipIdOf(chip.key), recipient, resource: chip.resource, rights, duration: chip.duration });
  }
  return intents.slice(0, MENTION_GRANTS_MAX_INTENTS);
}
const rights0 = (chip: ChipGrant) => rightsOf(chip.level, chip.resource.kind, chip.wake === true);

// ---------- artifact links in a draft ----------

const ARTIFACT_LINK = /\[((?:\\[^\r\n]|[^\]\\\r\n])*)\]\(cutex:artifact\/(af-[0-9a-f]{32})@([1-9]\d{0,8})\)/g;
export interface ArtifactLinkToken { artifactId: string; version: number; label: string; raw: string; start: number; end: number }
/** `[label](cutex:artifact/af-…@N)` in a draft: a pinned artifact chip (`@latest` is resolved before it becomes one). */
export function artifactLinks(text: string): ArtifactLinkToken[] {
  const out: ArtifactLinkToken[] = [];
  for (const m of text.matchAll(ARTIFACT_LINK)) out.push({ label: m[1]!.replace(/\\(.)/g, "$1"), artifactId: m[2]!, version: Number(m[3]), raw: m[0], start: m.index!, end: m.index! + m[0].length });
  return out;
}
const LABEL_ESCAPE = /[!"#$%&'()*+,/:;<=>?[\\\]^`{|}~]/g;
export function artifactLinkMarkdown(name: string, artifactId: string, version: number): string {
  const label = `${name.replace(/\s+/g, " ").trim() || artifactId} v${version}`;
  return `[${label.replace(LABEL_ESCAPE, "\\$&")}](cutex:artifact/${artifactId}@${version})`;
}

// ---------- paste ----------

/** A canonical cutex link the owner can share: an agent, or an artifact (version given, or `latest` to resolve). */
export type PastedLink =
  | { kind: "agent"; id: string; host: string | null; instanceId?: string; name: string | null; raw: string; start: number; end: number }
  | { kind: "artifact"; artifactId: string; version: number | "latest"; name: string | null; raw: string; start: number; end: number };

// Bare agent links keep the base form (a host name may end in punctuation or hold CJK text: `cutex:agent/<id>@Mac!`).
// A bare artifact link has a fixed syntax, so it also ends at curly quotes, CJK punctuation or an ellipsis, and
// trailing ASCII sentence punctuation is not part of it (「见 cutex:artifact/af-…@4。」, "see cutex:artifact/af-…@4.").
const LINK = /\[((?:\\[^\r\n]|[^\]\\\r\n])*)\]\((cutex:(?:agent|artifact)\/[^\s)]+)\)|(?<![\w/])(cutex:agent\/[^\s)\]>"'`]+)|(?<![\w/])(cutex:artifact\/[^\s)\]>"'`“”‘’（）【】「」『』《》〈〉，。；：、！？…]+)/g;
const TRAILING = ".,;:!?";
/** A bare artifact link without its trailing sentence punctuation (one backward pass: linear on any input). */
function bareEnd(raw: string): string {
  let end = raw.length;
  while (end > 0 && TRAILING.includes(raw[end - 1]!)) end--;
  return raw.slice(0, end);
}
function linkOf(href: string, label: string | null, raw: string, start: number): PastedLink | null {
  if (href.startsWith("cutex:agent/")) {
    const agent = parseAgentMention(href);
    if (!agent) return null;
    const name = label?.replace(/^@/, "").replace(/\\(.)/g, "$1") ?? null;
    return { kind: "agent", ...agent, name: name && agent.host && name.endsWith(`@${agent.host}`) ? name.slice(0, -agent.host.length - 1) : name, raw, start, end: start + raw.length };
  }
  const m = /^cutex:artifact\/(af-[0-9a-f]{32})@([1-9]\d{0,8}|latest)$/.exec(href);
  if (!m) return null;
  return { kind: "artifact", artifactId: m[1]!, version: m[2] === "latest" ? "latest" : Number(m[2]), name: label?.replace(/\\(.)/g, "$1").replace(/\s+v\d+$/, "") ?? null, raw, start, end: start + raw.length };
}
/** Every canonical agent / artifact link in a text (Markdown or bare), in order. */
export function pastedLinks(text: string): PastedLink[] {
  const out: PastedLink[] = [];
  for (const m of text.matchAll(LINK)) {
    const bare = m[2] ? "" : (m[3] ?? bareEnd(m[4]!));
    const link = m[2] ? linkOf(m[2], m[1] ?? null, m[0], m.index!) : linkOf(bare, null, bare, m.index!);
    if (link) out.push(link);
  }
  return out;
}
/** A paste that is exactly one link (surrounding whitespace aside) becomes a sharing chip; anything more stays text. */
export function standaloneLink(text: string): PastedLink | null {
  const trimmed = text.trim();
  if (!trimmed || /\n/.test(trimmed)) return null;
  const links = pastedLinks(trimmed);
  return links.length === 1 && links[0]!.start === 0 && links[0]!.end === trimmed.length ? links[0]! : null;
}
/** The chip text a link becomes (an artifact needs its resolved version). */
export function chipMarkdown(link: PastedLink, names: { agent?: string; artifact?: string; version?: number; host?: string | null }): string | null {
  if (link.kind === "agent") return agentMentionMarkdown(names.agent ?? link.name ?? link.id, link.id, names.host === undefined ? link.host : names.host, link.instanceId);
  const version = link.version === "latest" ? names.version : link.version;
  return version ? artifactLinkMarkdown(names.artifact ?? link.name ?? link.artifactId, link.artifactId, version) : null;
}
