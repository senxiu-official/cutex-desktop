// A user message's text with its @-mentions and profile / model references as chips (lib/mentionWire): the bubble shows the draft form it was sent
// from (chips that read the agent's id, so renames follow), or — older messages — the chip markup the text itself
// carries. `[label](cutex:…)` links (an artifact, an agent, …) show as in an agent's reply (owner 2026-12-12;
// lib/ownerMessageLinks), in a skinned bubble in its link colour; inside code they stay text. The rest stays plain
// text (ScriptText), escapes and all: the owner's messages are not Markdown.
import { composerMentionTokens, parseAgentMention } from "@cutex-desktop/cutex-client/mentions";
import { useMentionRichText } from "../lib/mentionWire";
import { codeRanges, ownerMessageLinks } from "../lib/ownerMessageLinks";
import { AgentMentionChip } from "./AgentMentionChip";
import { CutexLink } from "./CutexLink";
import { ProfileMentionChip } from "./ProfileMentionChip";
import { ProjectMentionChip } from "./ProjectMentionChip";
import { ScriptText } from "./ScriptText";

/** A link label as the agent chip names it: no leading @, no trailing @host (Markdown does the same). */
const agentLabel = (label: string, host: string | null) => {
  const text = label.replace(/^@/, "");
  return host && text.endsWith(`@${host}`) ? text.slice(0, -host.length - 1) : text;
};

export function MentionText({ text, hostId, sessionId, oneLine = false }: { text: string; hostId: string | null | undefined; sessionId: string; /** One line (a list row): whitespace in the text between chips collapsed; code and mentions are found in the text as written. */ oneLine?: boolean }) {
  const rich = useMentionRichText(hostId, sessionId, text);
  const plain = (value: string) => (oneLine ? value.replace(/\s+/g, " ") : value);
  const code = rich.includes("cutex:") ? codeRanges(rich) : [];
  // An agent mention is a cutex: link too: inside code it is the text written.
  const chips = composerMentionTokens(rich).filter((token) => token.kind !== "agent" || !code.some(([s, e]) => token.start < e && token.end > s));
  const tokens = [...chips, ...ownerMessageLinks(rich, chips).map((link) => ({ ...link, kind: "link" as const }))].sort((a, b) => a.start - b.start);
  if (!tokens.length) return <ScriptText text={plain(rich)} />;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.start > cursor) parts.push(<ScriptText key={`t${cursor}`} text={plain(rich.slice(cursor, token.start))} />);
    if (token.kind === "link") {
      const agent = token.target.kind === "agent" ? parseAgentMention(token.href) : null;
      parts.push(agent
        // `[name](cutex:agent/<id>)`: the agent chip, as Markdown renders it.
        ? <AgentMentionChip key={`l${token.start}`} id={agent.id} name={agentLabel(token.label, agent.host) || agent.id} host={agent.host} instanceId={agent.instanceId} hostId={hostId} />
        : <CutexLink key={`l${token.start}`} href={token.href} target={token.target}>{token.label || token.target.key}</CutexLink>);
    } else parts.push(token.kind === "agent"
      ? <AgentMentionChip key={`m${token.start}`} id={token.id} name={token.name} host={token.host} instanceId={token.instanceId} hostId={hostId} raw={token.raw} />
      // [project: "…"]: opens the project, like the sidebar's project button.
      : token.kind === "project" ? <ProjectMentionChip key={`j${token.start}`} token={token} hostId={hostId} interactive />
      : token.kind === "artifact" ? <ScriptText key={`a${token.start}`} text={plain(token.raw)} />
      // [profile: "…"] / [model: "…"]: the same chip as in the composer, named from this conversation's host.
      : <ProfileMentionChip key={`p${token.start}`} token={token} hostId={hostId} />);
    cursor = token.end;
  }
  if (cursor < rich.length) parts.push(<ScriptText key={`t${cursor}`} text={plain(rich.slice(cursor))} />);
  return <>{parts}</>;
}
