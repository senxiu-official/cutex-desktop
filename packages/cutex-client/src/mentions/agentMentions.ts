/**
 * Stable wire form shared by the composer and transcript (owner 2026-10-26: the link always carries the full id, so a
 * rename, a duplicate name, a retired-and-recreated name or a same-named agent on another host never points at the
 * wrong one): `[@name](cutex:agent/<full cutex session id>)`; an agent on another host than the conversation's
 * `[@name@host](cutex:agent/<id>@<host>)` — the host rides in the key after `@`, like an artifact ref's version
 * (`cutex:artifact/af-…@4`), since `cutex:` keys take no query. An explicit address can carry `/ci-<32hex>`
 * after the percent-encoded label to stand on its own outside the conversation. No host lookup or I/O here.
 */
const SESSION_ID = /^cutex\.(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32}|ag-[a-z0-9][a-z0-9-]{0,99})$/;
const INSTANCE_ID = /^ci-[0-9a-fA-F]{32}$/;
const PREFIX = "cutex:agent/";
/**
 * Markdown punctuation in a name is escaped (no markup or link injection), except `-` `.` `_` `@`, which names use and
 * Markdown leaves alone there: agents read 「@deleg-core」, not 「@deleg\-core」.
 */
const LINK_TEXT = /[!"#$%&'()*+,/:;<=>?[\\\]^`{|}~]/g;
// eslint-disable-next-line no-control-regex -- labels and host names: no whitespace runs or control characters
const SPACE = /[\s\u0000-\u001f\u007f]+/g;

/** The label remains the agent's address. A raw slash after the encoded label can carry the host's exact instance ID. */
export interface AgentMentionTarget { id: string; host: string | null; instanceId?: string }

export function parseAgentMention(href: string): AgentMentionTarget | null {
  if (typeof href !== "string" || !href.startsWith(PREFIX)) return null;
  const key = href.slice(PREFIX.length);
  const at = key.indexOf("@");
  const id = at < 0 ? key : key.slice(0, at);
  if (!SESSION_ID.test(id)) return null;
  if (at < 0) return { id, host: null };
  const qualifier = key.slice(at + 1);
  const slash = qualifier.lastIndexOf("/");
  const suffix = slash < 0 ? "" : qualifier.slice(slash + 1);
  const instanceId = INSTANCE_ID.test(suffix) ? suffix : null;
  let host: string;
  try {
    host = decodeURIComponent(instanceId ? qualifier.slice(0, slash) : qualifier);
  } catch {
    return null;
  }
  // eslint-disable-next-line no-control-regex -- a host label: no control characters
  return host && host.length <= 100 && !/[\u0000-\u001f\u007f]/.test(host)
    ? { id, host, ...(instanceId ? { instanceId } : {}) } : null;
}

export function parseAgentMentionHref(href: string): string | null {
  return parseAgentMention(href)?.id ?? null;
}

/** `host`: the host label for an explicit address, including when the link will be copied out of the conversation. */
export function agentMentionMarkdown(name: string, id: string, host?: string | null, instanceId?: string | null): string {
  if (!parseAgentMentionHref(PREFIX + id)) throw new Error("invalid_agent_mention_id");
  const label = name.replace(SPACE, " ").trim() || id;
  const where = host ? host.replace(SPACE, " ").trim() : "";
  const text = where ? `${label}@${where}` : label;
  const scope = where && instanceId && INSTANCE_ID.test(instanceId) ? `/${instanceId}` : "";
  const encoded = encodeURIComponent(where).replace(/[()]/g, paren => paren === "(" ? "%28" : "%29");
  return `[@${text.replace(LINK_TEXT, "\\$&")}](${PREFIX}${id}${where ? `@${encoded}${scope}` : ""})`;
}

/** `name`: the label without the leading @ (and without the trailing @host when the link names that host). */
export interface AgentMentionToken extends AgentMentionTarget { name: string; raw: string; start: number; end: number }

function escaped(text: string, offset: number): boolean {
  let slashes = 0;
  while (offset > 0 && text[--offset] === "\\") slashes++;
  return slashes % 2 === 1;
}

export function agentMentionTokens(text: string): AgentMentionToken[] {
  const result: AgentMentionToken[] = [];
  const links = /\[@((?:\\[^\r\n]|[^\]\\\r\n])*)\]\((cutex:agent\/[^\s)]+)\)/g;
  for (const match of text.matchAll(links)) {
    const start = match.index;
    if (escaped(text, start) || (text[start - 1] === "!" && !escaped(text, start - 1))) continue;
    const parsed = parseAgentMention(match[2]!);
    if (!parsed) continue;
    // Older drafts escaped every punctuation mark; any backslash escape reads as the character.
    const label = match[1]!.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, "$1");
    const name = parsed.host && label.endsWith(`@${parsed.host}`) ? label.slice(0, -parsed.host.length - 1) : label;
    result.push({ ...parsed, name, raw: match[0], start, end: start + match[0].length });
  }
  return result;
}
