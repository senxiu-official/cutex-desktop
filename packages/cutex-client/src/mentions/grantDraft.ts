// Mention grants in the draft (owner 2026-11-28, design `.claude/reports/mention-grants-20261128.md` v2; wire in
// mentions/grants). Pure: which chip carries which access, the intents a send names, the standalone-link paste,
// links inside a pasted block, and the @ list's categories and their keys. The composer and its chips use these; no I/O.
import { agentMentionMarkdown, agentMentionTokens, parseAgentMention } from "./agentMentions";
import { normalizeRights, grantResourceKey, MENTION_GRANTS_MAX_INTENTS, type GrantAgent, type GrantDuration, type GrantIntent, type GrantResource, type GrantRight } from "./grants";

/**
 * What a chip gives the agent it is sent to. 仅引用: nothing (an ordinary reference); 可查看: see the agent's name and
 * status / read the exact cited artifact version; 可发消息: also send notes and request a wake; 可委托: also delegate.
 * Each level includes the ones before it. An artifact has only 仅引用 and 可查看.
 */
export type GrantLevel = "reference" | "view" | "message" | "delegate";
export const AGENT_LEVELS: readonly GrantLevel[] = ["reference", "view", "message", "delegate"];
export const ARTIFACT_LEVELS: readonly GrantLevel[] = ["reference", "view"];
export const levelsFor = (kind: GrantResource["kind"]): readonly GrantLevel[] => (kind === "artifact" ? ARTIFACT_LEVELS : AGENT_LEVELS);

export function rightsOf(level: GrantLevel, kind: GrantResource["kind"]): GrantRight[] {
  if (level === "reference") return [];
  if (kind === "artifact") return ["read"];
  return level === "view" ? ["see"] : level === "message" ? ["see", "message"] : ["see", "message", "delegate"];
}
/** The highest level a set of rights already covers. */
export function levelOf(rights: readonly GrantRight[], kind: GrantResource["kind"]): GrantLevel {
  if (kind === "artifact") return rights.includes("read") ? "view" : "reference";
  return rights.includes("delegate") && rights.includes("message") ? "delegate" : rights.includes("message") ? "message" : rights.includes("see") ? "view" : "reference";
}
/** Read-only lasts until revoked (no confirmation); contact rights default to seven days and need Apply. */
export const defaultDuration = (level: GrantLevel): GrantDuration => (level === "message" || level === "delegate" ? "7d" : "untilRevoked");
export const needsApply = (level: GrantLevel): boolean => level === "message" || level === "delegate";

/** Where a chip's resolve stands (POST /v2/mention-grants/resolve on the conversation's host). */
export type ChipCheck =
  | { state: "checking" }
  /** The recipient can reach it already at this level: the chip is an ordinary reference. */
  | { state: "sufficient"; existing: GrantRight[] }
  | { state: "ready"; existing: GrantRight[]; allowed: GrantRight[]; label?: string }
  | { state: "offline" | "unsupported" | "denied" }
  | { state: "failed"; code: string; retryable: boolean; reasonCode?: string };

/** One resource's access in one draft (the same resource cited twice is one chip). */
export interface ChipGrant {
  key: string;
  resource: GrantResource;
  level: GrantLevel;
  duration: GrantDuration;
  check: ChipCheck;
  /** The last send refused this chip: the host's code (shown beside the chip with Retry / 仅发送引用). */
  failure?: { code: string; retryable: boolean; cause?: string } | null;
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
  return !rightsOf(chip.level, chip.resource.kind).every(right => existing.includes(right));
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
  return !rightsOf(chip.level, chip.resource.kind).every(right => allowed.includes(right) || existing.includes(right));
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
export function citedKeys(text: string, agentHost: (id: string, linkHost: string | null) => string | null, artifactHost: string | ((artifactId: string) => string)): Set<string> {
  const hostOfArtifact = typeof artifactHost === "string" ? () => artifactHost : artifactHost;
  const keys = new Set<string>();
  for (const token of agentMentionTokens(text)) {
    const host = agentHost(token.id, token.host);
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
const rights0 = (chip: ChipGrant) => rightsOf(chip.level, chip.resource.kind);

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
  | { kind: "agent"; id: string; host: string | null; name: string | null; raw: string; start: number; end: number }
  | { kind: "artifact"; artifactId: string; version: number | "latest"; name: string | null; raw: string; start: number; end: number };

const LINK = /\[((?:\\[^\r\n]|[^\]\\\r\n])*)\]\((cutex:(?:agent|artifact)\/[^\s)]+)\)|(?<![\w/])(cutex:(?:agent|artifact)\/[^\s)\]>"'`]+)/g;
function linkOf(href: string, label: string | null, raw: string, start: number): PastedLink | null {
  if (href.startsWith("cutex:agent/")) {
    const agent = parseAgentMention(href);
    if (!agent) return null;
    const name = label?.replace(/^@/, "").replace(/\\(.)/g, "$1") ?? null;
    return { kind: "agent", id: agent.id, host: agent.host, name: name && agent.host && name.endsWith(`@${agent.host}`) ? name.slice(0, -agent.host.length - 1) : name, raw, start, end: start + raw.length };
  }
  const m = /^cutex:artifact\/(af-[0-9a-f]{32})@([1-9]\d{0,8}|latest)$/.exec(href);
  if (!m) return null;
  return { kind: "artifact", artifactId: m[1]!, version: m[2] === "latest" ? "latest" : Number(m[2]), name: label?.replace(/\\(.)/g, "$1").replace(/\s+v\d+$/, "") ?? null, raw, start, end: start + raw.length };
}
/** Every canonical agent / artifact link in a text (Markdown or bare), in order. */
export function pastedLinks(text: string): PastedLink[] {
  const out: PastedLink[] = [];
  for (const m of text.matchAll(LINK)) {
    const link = m[2] ? linkOf(m[2], m[1] ?? null, m[0], m.index!) : linkOf(m[3]!, null, m[0], m.index!);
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
  if (link.kind === "agent") return agentMentionMarkdown(names.agent ?? link.name ?? link.id, link.id, names.host === undefined ? link.host : names.host);
  const version = link.version === "latest" ? names.version : link.version;
  return version ? artifactLinkMarkdown(names.artifact ?? link.name ?? link.artifactId, link.artifactId, version) : null;
}
