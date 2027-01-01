// The composer's side of mention grants v1 (owner 2026-11-28), kept out of Composer.tsx: chips that carry access (picked
// from the @ list, or a canonical link pasted on its own), the links inside a pasted block (text, each can be shared),
// the badges inside the editor's atoms, the artifact rows of the @ list, and the send's plan. Off — and the composer as
// before — on a host without `mention-grants-v1`.
import { createElement, useCallback, useEffect, useMemo, useState, type ClipboardEvent, type ReactNode } from "react";
import { useApp, featuresOf, sidebarOf } from "../store";
import { mentionSessionOn, mentionTargetHost } from "./mentionIdentity";
import { hostApi } from "./hostLists";
import { realAgentName, artifactLinkMarkdown, chipMarkdown, citedKeys, pastedLinks, standaloneLink, type PastedLink, draftKeyOf, type GrantSendPlan, type ComposerMentionToken, type AgentMentionCandidate, grantResourceKey, MENTION_GRANTS_FEATURE, type GrantAgent, type GrantResource } from "@cutex-desktop/cutex-client/mentions";
import { addChip, clearDraftGrants, planGrantSend, pruneChips, setOffers, useMentionGrants } from "./mentionGrantStore";import { openGrantMenu } from "./mentionGrantMenu";
import { MentionGrantBadge } from "../components/MentionGrantBadge";
import type { ArtifactSummary } from "../../../shared/artifactStore";
import { artifactHostFor, locateArtifact, rememberArtifactOrigin, useArtifactOrigins } from "./artifactOrigins";

/** An artifact row of the @ list's 成果 category. */
export interface ArtifactCandidate { artifactId: string; name: string; version: number; projectId: string; projectName: string; unreachable: boolean }

export function useMentionGrantsComposer({ hostId, sessionId, text }: { hostId: string; sessionId: string; text: string }) {
  const on = useApp(s => featuresOf(s, hostId).has(MENTION_GRANTS_FEATURE));
  const draft = draftKeyOf(hostId, sessionId);
  const recipient: GrantAgent = useMemo(() => ({ hostId, sessionId }), [hostId, sessionId]);
  const recipientName = useApp(s => {
    const session = mentionSessionOn(s, hostId, sessionId);
    return session?.displayName || session?.formalAgentName || sessionId;
  });
  const hosts = useApp(state => state.hosts);
  const snapshots = useApp(state => state.byHost);
  const sidebar = useApp(state => state.sidebar);
  const hostOf = useCallback((id: string, linkHost: string | null, instanceId?: string | null) =>
    mentionTargetHost(useApp.getState(), hostId, id, linkHost, instanceId), [hostId]);
  // An artifact link stands for the host it was found on (lib/artifactOrigins), not always the conversation's.
  const origins = useArtifactOrigins(s => s.byId);
  const artifactHost = useCallback((artifactId: string) => artifactHostFor(artifactId, hostId), [hostId, origins]); // eslint-disable-line react-hooks/exhaustive-deps -- origins: re-key when a lookup lands
  const readCited = useCallback(() => citedKeys(text, hostOf, artifactHost), [text, hostOf, artifactHost]);
  const cited = useMemo(() => on ? readCited() : new Set<string>(), [on, readCited, hosts, snapshots, sidebar]);
  // A chip deleted from the text takes its access with it.
  useEffect(() => { if (on) pruneChips(draft, cited); }, [on, draft, cited]);
  const offers = useMentionGrants(s => (on ? s.offers[draft] : undefined));
  // An offered link no longer in the text is no longer offered.
  useEffect(() => {
    if (offers?.length && offers.some(link => !text.includes(link.raw))) setOffers(draft, offers.filter(link => text.includes(link.raw)));
  }, [offers, text, draft]);

  const tokenKey = useCallback((token: ComposerMentionToken): string | null => {
    if (token.kind === "agent") { const host = hostOf(token.id, token.host, token.instanceId); return host ? grantResourceKey({ kind: "agent", agent: { hostId: host, sessionId: token.id } }) : null; }
    if (token.kind === "artifact") return grantResourceKey({ kind: "artifact", hostId: artifactHost(token.artifactId), artifactId: token.artifactId, version: token.version });
    return null;
  }, [hostOf, artifactHost]);

  /** The badge after a chip that carries access (inside the editor's atom). */
  const chipExtra = useCallback((token: ComposerMentionToken): ReactNode => {
    if (!on) return null;
    const key = tokenKey(token);
    if (!key) return null;
    const name = token.kind === "agent" ? token.name : token.kind === "artifact" ? token.label : "";
    return createElement(MentionGrantBadge, { draft, grantKey: key, recipient, recipientName, name });
  }, [on, tokenKey, draft, recipient, recipientName]);

  /** A picked agent: the chip carries read-only access (checked; existing reach makes it a plain reference). */
  const pickedAgent = useCallback((agent: Pick<AgentMentionCandidate, "id" | "hostId" | "label" | "hostLabel" | "hostInstanceId">) => {
    if (!on || (agent.hostId === hostId && agent.id === sessionId)) return;
    if (agent.hostId !== hostId && hostOf(agent.id, agent.hostLabel, agent.hostInstanceId) !== agent.hostId) return;
    addChip(draft, recipient, { kind: "agent", agent: { hostId: agent.hostId, sessionId: agent.id } }, agent.label);
  }, [on, hostId, sessionId, draft, recipient, hostOf]);

  /** A picked artifact: its pinned chip text, carrying read access to that version. */
  const pickedArtifact = useCallback((artifact: ArtifactCandidate): string => {
    // The @ list's rows are this host's artifacts.
    rememberArtifactOrigin(artifact.artifactId, { hostId, located: true, projectId: artifact.projectId });
    const resource: GrantResource = { kind: "artifact", hostId, artifactId: artifact.artifactId, version: artifact.version };
    addChip(draft, recipient, resource, `${artifact.name} v${artifact.version}`);
    return artifactLinkMarkdown(artifact.name, artifact.artifactId, artifact.version);
  }, [hostId, draft, recipient]);

  /** The chip text of a link and its chip (an artifact's `latest` resolved to its current version first). */
  const share = useCallback(async (link: PastedLink): Promise<string | null> => {
    if (link.kind === "agent") {
      const state = useApp.getState();
      const host = mentionTargetHost(state, hostId, link.id, link.host, link.instanceId);
      if (!host) return null;
      const session = mentionSessionOn(state, host, link.id);
      const label = session ? session.displayName || realAgentName(session) : link.name ?? link.id;
      const md = chipMarkdown(link, { agent: session ? realAgentName(session) || undefined : undefined });
      if (md && !(host === hostId && link.id === sessionId)) addChip(draft, recipient, { kind: "agent", agent: { hostId: host, sessionId: link.id } }, label);
      return md;
    }
    let version = link.version === "latest" ? null : link.version, name = link.name;
    // Its host: where it was copied from, else the conversation's host, else whichever other host has it.
    const located = await locateArtifact(link.artifactId, hostId);
    if (located.detail) { version ??= located.detail.artifact.latestVersion; name ??= located.detail.artifact.name; }
    if (!version) return null;
    const md = chipMarkdown(link, { artifact: name ?? undefined, version });
    if (md) addChip(draft, recipient, { kind: "artifact", hostId: located.hostId, artifactId: link.artifactId, version }, `${name ?? link.artifactId.slice(0, 11)} v${version}`);
    return md;
  }, [hostId, sessionId, draft, recipient]);

  /**
   * The owner's paste: one canonical link on its own becomes a sharing chip (replacing the selection); a block with
   * links stays text and offers each link (MentionGrantNotice). true = handled here (the caller inserts `insert`).
   */
  const paste = useCallback((e: ClipboardEvent<HTMLElement>, insert: (text: string) => void): boolean => {
    if (!on) return false;
    const plain = e.clipboardData.getData("text/plain");
    if (!plain) return false;
    const link = standaloneLink(plain);
    if (link) {
      if (link.kind === "agent" && !hostOf(link.id, link.host, link.instanceId)) return false;
      e.preventDefault();
      void share(link).then(md => insert(md ? `${md} ` : plain));
      return true;
    }
    const links = pastedLinks(plain).filter(item => item.kind !== "agent" || hostOf(item.id, item.host, item.instanceId));
    if (links.length) setOffers(draft, links.slice(0, 8));
    return false;
  }, [on, share, draft, hostOf]);

  /** 「共享 X」 on an offered link: that occurrence becomes a chip. */
  const shareOffered = useCallback(async (link: PastedLink, current: () => string, apply: (next: string, caret: number) => void) => {
    if (!current().includes(link.raw)) return;
    const md = await share(link);
    if (!md) return;
    // The draft as it is now (the owner may have typed meanwhile).
    const latest = current(), at = latest.indexOf(link.raw);
    if (at < 0) return;
    apply(latest.slice(0, at) + md + latest.slice(at + link.raw.length), at + md.length);
    const rest = (useMentionGrants.getState().offers[draft] ?? []).filter(l => l !== link);
    setOffers(draft, rest);
  }, [share, draft]);

  /** F2 with the caret next to a sharing chip: its menu. */
  const menuAtCaret = useCallback((tokens: readonly ComposerMentionToken[], caret: number): boolean => {
    if (!on) return false;
    const token = tokens.find(tok => tok.end === caret || tok.start === caret || (caret > tok.start && caret < tok.end));
    const key = token ? tokenKey(token) : null;
    if (!key || !useMentionGrants.getState().drafts[draft]?.[key]) return false;
    openGrantMenu(draft, key);
    return true;
  }, [on, tokenKey, draft]);

  const plan = useCallback((): Promise<GrantSendPlan> => on
    ? planGrantSend(draft, recipient, readCited(), readCited) : Promise.resolve({ kind: "none" }), [on, draft, recipient, readCited]);
  const hasChips = useMentionGrants(s => on && !!s.drafts[draft] && Object.keys(s.drafts[draft]!).length > 0);
  return { on, draft, recipient, recipientName, cited, offers: offers ?? [], chipExtra, pickedAgent, pickedArtifact, paste, shareOffered, menuAtCaret, plan, hasChips, clear: () => clearDraftGrants(draft) };
}

/**
 * The @ list's 成果 rows: the host's projects' artifacts matching the query (at most 6 projects × 8, newest first, 30
 * shown); one in another project than the conversation's is marked (picking it shares read access to that version).
 */
export function useArtifactCandidates(hostId: string, projectId: string | null, query: string, active: boolean): { rows: ArtifactCandidate[]; loading: boolean } {
  const projects = useApp(s => sidebarOf(s, hostId)?.projects?.projects);
  const [state, setState] = useState<{ key: string; rows: ArtifactCandidate[] } | null>(null);
  const key = `${hostId}\n${query}`;
  useEffect(() => {
    if (!active || !projects) return;
    let alive = true;
    const ordered = [...projects].sort((a, b) => Number(b.project_id === projectId) - Number(a.project_id === projectId)).slice(0, 6);
    void Promise.all(ordered.map(p => hostApi(hostId).artifactStoreList({ project: p.project_id, ...(query ? { q: query } : {}), limit: 8 })
      .then(list => (list?.items ?? []).map(item => ({ item, project: p })), () => [] as { item: ArtifactSummary; project: typeof p }[])))
      .then(groups => {
        if (!alive) return;
        const rows = groups.flat().filter(({ item }) => !item.archivedAt)
          .sort((a, b) => b.item.updatedAt.localeCompare(a.item.updatedAt)).slice(0, 30)
          .map(({ item, project }) => ({ artifactId: item.artifactId, name: item.name, version: item.latestVersion, projectId: project.project_id, projectName: project.presentation?.display_name || project.project_id, unreachable: project.project_id !== projectId }));
        setState({ key, rows });
      });
    return () => { alive = false; };
  }, [active, projects, hostId, projectId, query, key]);
  return { rows: state?.key === key ? state.rows : [], loading: active && state?.key !== key };
}
