import { useEffect, useRef } from "react";
import { agentMentionMarkdown, parseAgentMentionHref } from "@cutex-desktop/cutex-client/mentions";
import { hostEpoch } from "../../../shared/hosts";
import { sidebarOf, useApp } from "../store";
import { useI18n } from "../i18n";
import { openMenuFrom } from "../lib/contextMenu";
import { copyText } from "../lib/menus";
import { MentionAgentAvatar } from "./MentionAgentAvatar";
import { PeerDirectoryAvatar, useVisiblePeerAgent } from "./PeerAvatar";
import { copyResolvedAgentMention, mentionSessionOn, mentionTargetHost } from "../lib/mentionIdentity";
import { stripSelectionChrome } from "../lib/contentSelection";
import { isElement } from "../lib/ownerWindow";
import { replaceMathSources } from "../lib/mathCopy";
import { usePrefetchIntent } from "../lib/conversationPrefetch";

const documents = new WeakMap<Document, { elements: Set<HTMLElement>; copy(event: ClipboardEvent): void }>();
const blocks = new Set(["P", "DIV", "LI", "PRE", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "TR"]);
function plainSelection(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? "";
  if (node.nodeType === 1 && (node as Element).tagName === "BR") return "\n";
  const value = Array.from(node.childNodes, plainSelection).join("");
  return node.nodeType === 1 && blocks.has((node as Element).tagName) ? `${value}\n` : value;
}

/** Native selection copy keeps complete mentions as wire links; partial labels stay ordinary text. */
function retainMentionCopy(doc: Document, chip: HTMLElement): () => void {
  let entry = documents.get(doc);
  if (!entry) {
    const elements = new Set<HTMLElement>();
    const copy = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData) return;
      const target = event.target;
      if (isElement(target) && target.closest('input, textarea, [contenteditable="true"]')) return;
      const selection = doc.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
      const range = selection.getRangeAt(0);
      const anchor = selection.anchorNode?.nodeType === 1 ? selection.anchorNode as Element : selection.anchorNode?.parentElement;
      if (anchor?.closest('input, textarea, [contenteditable="true"]')) return;
      const candidates = [...elements].filter(element => element.dataset.agentMentionWire && range.intersectsNode(element));
      if (!candidates.length) return;
      const fragment = range.cloneContents();
      let changed = false;
      const wholeLabel = candidates.find(candidate => candidate.contains(range.commonAncestorContainer)
        && fragment.textContent === candidate.querySelector("[data-agent-mention-name]")?.textContent);
      if (wholeLabel) {
        fragment.replaceChildren(doc.createTextNode(wholeLabel.dataset.agentMentionWire!));
        changed = true;
      }
      for (const element of fragment.querySelectorAll<HTMLElement>("[data-agent-mention-wire]")) {
        const original = candidates.find(candidate => candidate.dataset.agentMentionWire === element.dataset.agentMentionWire && candidate.textContent === element.textContent);
        if (!original) continue;
        element.replaceWith(doc.createTextNode(original.dataset.agentMentionWire!));
        changed = true;
      }
      if (!changed) return;
      replaceMathSources(fragment, range);
      stripSelectionChrome(fragment);
      const last = fragment.lastChild;
      const text = last?.nodeType === 1 && blocks.has((last as Element).tagName) ? plainSelection(fragment).replace(/\n$/, "") : plainSelection(fragment);
      event.clipboardData.setData("text/plain", text);
      const html = doc.createElement("div"); html.append(fragment);
      event.clipboardData.setData("text/html", html.innerHTML);
      event.preventDefault();
    };
    entry = { elements, copy };
    documents.set(doc, entry);
    doc.addEventListener("copy", copy);
  }
  entry.elements.add(chip);
  return () => {
    entry.elements.delete(chip);
    if (entry.elements.size === 0) { doc.removeEventListener("copy", entry.copy); documents.delete(doc); }
  };
}

/**
 * One em high, with the label supplying its baseline and the avatar centred independently.
 * A 1lh box adds its descent to the line's strut and makes that line taller. The presence mark scales
 * together from Avatar's pixel reference into a fixed 1em slot, before any picture loads. The name clips only sideways
 * (ellipsis): its box is that 1em too, and `truncate`'s overflow:hidden cut the @ and descenders (j, g, y) above and below.
 */
export const MENTION_AVATAR = 16;

/**
 * Exact identity; the current authorized sidebar snapshots supply host, name and appearance. An id not in them
 * (archived, host offline) shows a plain @name; while a host's archived agents are not read yet it still opens,
 * reading them first. `host` is the link's explicit address, if any. `onOpen` opens the target
 * instead of openAgent (scoped Markdown: never widening the device scope).
 */
export function AgentMentionChip({ id, name, host = null, instanceId = null, hostId = null, raw, interactive = true, onOpen }: {
  id: string; name: string; host?: string | null; instanceId?: string | null; hostId?: string | null; raw?: string;
  interactive?: boolean; onOpen?: (id: string, hostId: string) => void;
}) {
  const { t } = useI18n();
  const receiver = useApp(s => hostId ?? s.selectedHost ?? s.hosts?.active ?? "local");
  const valid = parseAgentMentionHref(`cutex:agent/${id}`) !== null;
  // A scoped opener can explain an out-of-scope address, but it never opens that host or prefetches it.
  const target = useApp(s => valid ? mentionTargetHost(s, receiver, id, host, instanceId, !!onOpen) : null);
  const epoch = useApp(s => host && target ? hostEpoch(s.hosts, target) : null);
  const session = useApp(s => target ? mentionSessionOn(s, target, id) : null);
  const peerAgent = useVisiblePeerAgent(receiver, host && !session && valid ? instanceId : null, id);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => ref.current ? retainMentionCopy(ref.current.ownerDocument, ref.current) : undefined, []);
  const currentName = session?.displayName || session?.formalAgentName || peerAgent?.name || name || id;
  const address = host ? `${currentName}@${host}` : currentName;
  const shownName = instanceId && target !== receiver ? address : currentName;
  const wire = useApp(s => {
    if (!valid) return undefined;
    if (target && session) return copyResolvedAgentMention(s, target, session);
    return raw ?? agentMentionMarkdown(name || id, id, host, instanceId);
  });
  // Only navigation may ask the same host to load missing archived sessions.
  const unread = useApp(s => valid && !host && !instanceId && !session && !!sidebarOf(s, receiver)?.archivedPending);
  const open = interactive && (!!target || unread);
  const unavailableBare = interactive && valid && !host && !instanceId && !open;
  const idLine = valid ? t("mention.agentIdLine", { id }) : null;
  const unavailableTip = unavailableBare ? `${t("mention.agentUnaddressedUnavailable")}\n${idLine}` : undefined;
  const tooltipName = target === receiver ? currentName : address;
  // Hover / focus reads the agent's conversation ahead of the click (lib/conversationPrefetch); not for a chip whose
  // click goes elsewhere (onOpen).
  const prefetch = usePrefetchIntent(interactive && !onOpen && target && session ? { hostId: target, sessionId: id } : null, "link");
  const activate = async () => {
    // Re-read at the gesture: rename/removal/host changes since render cannot route to a stale host.
    if (!valid || !interactive) return;
    const current = () => mentionTargetHost(useApp.getState(), receiver, id, host, instanceId, !!onOpen);
    const before = current();
    const pendingArchive = !before && unread && !!sidebarOf(useApp.getState(), receiver)?.archivedPending;
    const opening = before ?? (pendingArchive ? receiver : null);
    if (!opening || opening !== (target ?? receiver) || (host && hostEpoch(useApp.getState().hosts, opening) !== epoch)) return;
    if (pendingArchive) await useApp.getState().ensureArchived(opening);
    if (current() !== opening) return;
    if (onOpen) onOpen(id, opening);
    else void useApp.getState().openAgent(id, opening);
  };
  const runtime = session?.runtime?.status;
  const presence = runtime === "online" || peerAgent?.status === "idle" || peerAgent?.status === "busy" ? "online" : runtime === "offline" || peerAgent?.status === "offline" ? "offline" : "unknown";
  return (
    <span ref={ref} data-mention-chip="inline" data-agent-mention={id} data-agent-mention-wire={wire} data-mention-host={session ? target : undefined} data-mention-presence={presence}
      role={open ? "link" : unavailableBare ? "note" : undefined} tabIndex={open || unavailableBare ? 0 : undefined} {...prefetch}
      aria-label={open ? t("mention.agentOpen", { name: shownName }) + (session ? ` · ${target} · ${t(`mention.${presence}`)}` : "") : unavailableBare ? `@${shownName}` : undefined}
      aria-description={unavailableTip} data-tip={unavailableTip}
      title={unavailableBare ? undefined : [session ? `${tooltipName} · ${target}` : tooltipName, idLine].filter(Boolean).join("\n")}
      className={`inline-flex h-[1em] max-w-full items-baseline gap-[0.2em] rounded align-baseline leading-none text-accent ${open ? "cursor-pointer hover:bg-surface-2" : ""}`}
      onClick={open ? event => { event.preventDefault(); event.stopPropagation(); void activate(); } : undefined}
      onKeyDown={open ? event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); void activate(); } } : undefined}
      onContextMenu={wire && interactive ? event => { event.preventDefault(); event.stopPropagation(); openMenuFrom(event.currentTarget, [{ label: t("composer.mention.copy"), onSelect: () => copyText(wire) }], { toggle: false }); } : undefined}>
      {(session || peerAgent) && <span data-mention-avatar className="inline-flex size-[1em] flex-none items-center justify-center self-center">
        <span className="inline-flex flex-none" style={{ zoom: `calc(1em / ${MENTION_AVATAR}px)` }}>
          {target && session ? <MentionAgentAvatar hostId={target} session={session} name={currentName} size={MENTION_AVATAR} status={{ presence }} />
            : <PeerDirectoryAvatar hostId={receiver} peerId={instanceId} agent={peerAgent} name={currentName} size={MENTION_AVATAR} />}
        </span>
      </span>}
      {/* An entity in running text: semibold (owner 2026-12-03); the composer token stays regular weight. */}
      <span data-agent-mention-name className={`${interactive ? "font-semibold " : ""}min-w-0 overflow-x-clip overflow-y-visible text-ellipsis whitespace-nowrap`}>@{shownName}</span>
    </span>
  );
}
