// An agent named anywhere in the UI opens it (owner 2026-12-07; rule in docs/GLOSSARY.md「{{agent}}链接」): resolved by
// session ID, then by the exact name on its host / in its project (lib/agentLink). The conversation's own agent, and an
// agent not in the lists, are plain text (tooltip says why); an archived one opens (its tooltip says 已归档); another
// host's opens on that host. Its own hit area: the click never reaches the row around it, and a click that ends a text
// selection does nothing. `trigger="dblclick"` where a single click would too easily be a mistake.
import { Fragment, type MouseEvent, type ReactNode } from "react";
import { useApp } from "../store";
import { agentIndex } from "../lib/agentLook";
import { agentTextParts, isFullAgentId, resolveAgentRef, resolveAgentRefCached, selectionIn, type AgentRef } from "../lib/agentLink";
import { archivedUnread } from "../lib/useArchivedAgents";
import { useConvHost, useConvSession } from "../lib/conversationScope";
import { useI18n } from "../i18n";
import { usePrefetchIntent } from "../lib/conversationPrefetch";

type LinkProps = AgentRef & {
  /** What to show; default the agent's current name (else the given name, else the ID). */
  children?: ReactNode;
  className?: string;
  trigger?: "click" | "dblclick";
  /** Unresolved: render `children` / the name exactly as given, no tooltip (prose `@name`). */
  quietUnknown?: boolean;
};


export function AgentLink({ id, name, hostId, projectId, children, className = "", trigger = "click", quietUnknown = false }: LinkProps) {
  const { t } = useI18n();
  const self = useConvSession();
  const selfHost = useConvHost();
  const entry = useApp((s) => resolveAgentRefCached(agentIndex(s, hostId), { id, name, hostId, projectId }));
  const destinationHost = hostId ?? entry?.hostId;
  // Hover / focus reads the agent's conversation ahead of the click (lib/conversationPrefetch).
  const prefetch = usePrefetchIntent(entry && entry.session.lifecycle !== "retired" ? { hostId: entry.hostId, sessionId: entry.session.cutexSessionId } : null, "link");
  // A full ID while some host's archived agents are not read yet: it may be one of them (read on the click).
  const maybeArchived = useApp((s) => !entry && !!id && isFullAgentId(id) && archivedUnread(s, destinationHost));
  const agentId = entry?.session.cutexSessionId ?? (maybeArchived ? id! : null);
  const shown = entry?.session.displayName || entry?.session.formalAgentName || name || id || "";
  const label = children ?? shown;
  const idLine = agentId ?? (id || null);
  if (!agentId) {
    if (quietUnknown) return <>{label}</>;
    return <span data-agent-link="unknown" className={className} data-tip={[t("mention.agentUnknown"), idLine && t("mention.agentIdLine", { id: idLine })].filter(Boolean).join("\n")}>{label}</span>;
  }
  if (agentId === self && (!destinationHost || destinationHost === selfHost)) return <span data-agent-link="self" className={className} data-tip={t("mention.agentSelf")}>{label}</span>;
  const archived = entry?.session.lifecycle === "retired";
  const open = async () => {
    const ref = { id: agentId, hostId: destinationHost };
    let current = resolveAgentRef(agentIndex(useApp.getState(), destinationHost), ref);
    if (!current && archivedUnread(useApp.getState(), destinationHost)) {
      await useApp.getState().ensureArchived(destinationHost);
      current = resolveAgentRef(agentIndex(useApp.getState(), destinationHost), ref);
    }
    if (current) void useApp.getState().openAgent(current.session.cutexSessionId, current.hostId);
  };
  const activate = (e: MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (selectionIn(e.currentTarget)) return;
    void open();
  };
  const stop = (e: MouseEvent<HTMLElement>) => e.stopPropagation();
  return (
    <span data-agent-link={agentId} data-agent-link-host={entry?.hostId} data-agent-link-archived={archived || undefined} role="link" tabIndex={0} {...prefetch}
      aria-label={t("mention.agentLinkOpen", { name: shown })}
      data-tip={[`${shown}${entry && entry.hostId !== "local" ? ` · ${entry.hostId}` : ""}`, archived && t("mention.agentArchived"), t("mention.agentIdLine", { id: agentId })].filter(Boolean).join("\n")}
      className={`cursor-pointer rounded-sm decoration-1 underline-offset-2 hover:underline focus-visible:underline ${archived ? "text-muted" : ""} ${className}`}
      onClick={trigger === "click" ? activate : stop}
      onDoubleClick={trigger === "dblclick" ? activate : undefined}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); void open(); } }}>
      {label}
    </span>
  );
}

/**
 * Prose with its agent mentions linked (operation notices, system lines): `name（cutex.<id>）` links the name (the ID
 * stays as written), a bare full `cutex.<id>` links itself, `@name` only when it resolves — everything else is text.
 */
export function AgentText({ text, hostId, projectId, linkClassName, renderText = (s) => s }: { text: string; hostId?: string | null; projectId?: string | null; linkClassName?: string; /** How plain runs draw (e.g. ScriptText). */ renderText?: (text: string) => ReactNode }) {
  const parts = agentTextParts(text);
  if (parts.length === 1 && parts[0]!.kind === "text") return <>{renderText(text)}</>;
  return (
    <>
      {parts.map((p, i) => {
        if (p.kind === "text") return <Fragment key={i}>{renderText(p.text)}</Fragment>;
        if (p.at) return <AgentLink key={i} name={p.name} hostId={hostId} projectId={projectId} className={linkClassName} quietUnknown>{p.raw}</AgentLink>;
        if (!p.name) return <AgentLink key={i} id={p.id} hostId={hostId} className={linkClassName} quietUnknown>{p.raw}</AgentLink>;
        const rest = p.raw.slice(p.name.length);
        return <Fragment key={i}><AgentLink id={p.id} name={p.name} hostId={hostId} className={linkClassName} quietUnknown>{renderText(p.name)}</AgentLink>{renderText(rest)}</Fragment>;
      })}
    </>
  );
}
