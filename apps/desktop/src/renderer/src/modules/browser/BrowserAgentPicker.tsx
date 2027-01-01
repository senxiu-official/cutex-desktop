// Searchable agent picker (replaces a plain <select>): type to filter by name / project, ↑ ↓ Enter Esc, the current
// conversation's agent and recent grants on top, the rest grouped by project. Opening it reads the list; a failed read
// shows its reason with 重试. `look: "grant"` is the Maid 行's 「交给 Maid ▾」: picking hands the tab over (the caller
// asks for the grant confirmation first); the plain look only selects.
import { isImeComposing } from "../../lib/ime";
import { Icon } from "@cutex-desktop/ui-icons";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { BrowserAgentView } from "../../../../shared/browser";
import { useI18n } from "../../i18n";
import { useTrackOverlay } from "../../lib/openOverlays";
import { sidebarOf, useApp } from "../../store";
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import { pickerGroups, recentGrants, type PickerAgent } from "./agentPicker";
import { isQuickChat } from "@cutex-desktop/cutex-client/mentions";
import { useOwnerWindow } from "../../lib/ownerContext";
import { EntityIcon, EntityMention } from "../../components/EntityIcon";
import { useStaggeredCount } from "../../lib/useStagger";

interface Props {
  hostId: string;
  agents: BrowserAgentView[];
  selected: string;
  onSelect(sessionId: string): void;
  /** Opening the list (re)reads the agents, like focusing the old <select>. */
  onOpen(): void;
  disabled: boolean;
  /** A handover is awaiting confirmation or completion. No error tip during this transition. */
  pending?: boolean;
  loading: boolean;
  placeholder: string;
  error?: string;
  /** "grant": an accent-soft 「交给 Maid ▾」 trigger showing `label`; "select" (default): the chosen name or `placeholder`. */
  look?: "select" | "grant";
  label?: string;
  title?: string;
  /** A note above the list (浏览器身份: whose logins go with the tab). */
  note?: ReactNode;
}

const WIDTH = 288;

export function BrowserAgentPicker({ hostId, agents, selected, onSelect, onOpen, disabled, pending, loading, placeholder, error, look = "select", label, title, note }: Props) {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [place, setPlace] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  useTrackOverlay(open);
  const sidebar = useApp(s => sidebarOf(s, hostId));
  const current = useApp(s => ((s.selectedHost ?? s.hosts?.active ?? LOCAL_HOST_ID) === hostId ? s.selectedId : null));
  const recent = useMemo(() => (open ? recentGrants(hostId) : []), [open, hostId]);
  const rows: PickerAgent[] = useMemo(() => agents.map(agent => {
    const row = sidebar?.hostRows?.[agent.sessionId];
    const projectId = row?.projectId ?? null;
    const summary = projectId ? sidebar?.projects?.projects.find(project => project.project_id === projectId) : undefined;
    const session = sidebar?.active.find(item => item.cutexSessionId === agent.sessionId);
    return { ...agent, projectId, projectName: projectId ? (row?.projectName || summary?.presentation.display_name || projectId) : null, ...(!projectId && session && isQuickChat(session, row) ? { quickChat: true } : {}) };
  }), [agents, sidebar]);
  const groups = useMemo(() => pickerGroups(rows, { query, current, recent }), [rows, query, current, recent]);
  // Hundreds of agents: avatars past the first rows mount in steps (lib/useStagger); none while closed.
  const icons = useStaggeredCount(open ? groups.reduce((n, group) => n + group.agents.length, 0) : 0);
  const flat = useMemo(() => groups.flatMap(group => group.agents), [groups]);
  const hiddenChats = query.trim() ? 0 : rows.filter(row => row.quickChat && !flat.includes(row)).length;
  const chosen = agents.find(agent => agent.sessionId === selected);

  useEffect(() => { setCursor(0); }, [query]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useLayoutEffect(() => {
    if (!open) return;
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    // Under the trigger, starting at its left edge (the Maid 行 keeps it at the row's start).
    const left = Math.max(8, Math.min(rect.left, win.innerWidth - WIDTH - 8));
    const below = win.innerHeight - rect.bottom - 12;
    setPlace({ top: rect.bottom + 4, left, maxHeight: Math.max(160, Math.min(420, below)) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    win.document.addEventListener("mousedown", onDown);
    win.addEventListener("resize", onResize);
    win.addEventListener("blur", onResize);
    return () => { win.document.removeEventListener("mousedown", onDown); win.removeEventListener("resize", onResize); win.removeEventListener("blur", onResize); };
  }, [open]);
  useEffect(() => {
    list.current?.querySelector(`[data-picker-index="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor, open]);

  function show(): void {
    if (disabled) return;
    setQuery(""); setCursor(0); setOpen(true); onOpen();
  }
  function pick(agent: PickerAgent | undefined): void {
    if (!agent) return;
    onSelect(agent.sessionId); setOpen(false); trigger.current?.focus();
  }
  function onKey(event: KeyboardEvent<HTMLInputElement>): void {
    if (isImeComposing(event)) return;
    const n = flat.length;
    if (event.key === "ArrowDown") { if (n) setCursor(c => (c + 1) % n); }
    else if (event.key === "ArrowUp") { if (n) setCursor(c => (c - 1 + n) % n); }
    else if (event.key === "Enter") pick(flat[cursor]);
    else if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const groupLabel = (kind: string, label: string | null) => kind === "top" ? t("browser.owner.pickerSuggested") : kind === "independent" ? t("browser.owner.pickerIndependent") : kind === "chats" ? t("agentPicker.chats") : label;
  let index = 0;
  return <>
    <button ref={trigger} type="button" data-browser-agent-select={look} aria-label={look === "grant" ? label : t("browser.owner.select")} data-tip={pending ? undefined : title ?? chosen?.name ?? t("browser.owner.select")}
      aria-busy={pending || undefined} aria-description={!pending && disabled && look === "grant" ? title : undefined} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={() => (open ? setOpen(false) : show())}
      onKeyDown={event => { if (!isImeComposing(event) && (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") && !open) { event.preventDefault(); show(); } }}
      className={look === "grant"
        ? `press-solid flex h-6 min-w-0 shrink items-center gap-1 rounded-ctl px-2 text-meta font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 ${open ? "bg-accent text-on-accent" : "bg-accent-soft text-accent enabled:hover:bg-accent enabled:hover:text-on-accent"}`
        : "press flex max-w-36 min-w-0 items-center gap-1 rounded border border-border bg-background px-1.5 py-1 text-xs text-foreground enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"}>
      {look === "grant" && <Icon name="browserGrant" size="xs" className="shrink-0" />}
      {look !== "grant" && chosen && <EntityIcon entity={{ kind: "agent", id: chosen.sessionId, name: chosen.name }} />}
      <span className={`truncate ${chosen || look === "grant" ? "" : "text-subtle"}`}>{look === "grant" ? label : (chosen?.name ?? placeholder)}</span>
      <Icon name="expand" size="xs" className={`shrink-0 ${look === "grant" ? "" : "text-subtle"}`} />
    </button>
    {open && place && createPortal(
      <div ref={panel} data-browser-agent-picker className="float fixed z-[160] flex flex-col overflow-hidden"
        style={{ top: place.top, left: place.left, width: WIDTH, maxHeight: place.maxHeight }}>
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-2.5 py-1.5">
          <Icon name="search" size="xs" className="shrink-0 text-subtle" />
          <input autoFocus value={query} onChange={event => setQuery(event.target.value)} onKeyDown={onKey} spellCheck={false} autoComplete="off"
            role="combobox" aria-expanded aria-controls="browser-agent-picker-list" aria-activedescendant={flat[cursor] ? `browser-agent-option-${cursor}` : undefined}
            placeholder={t("browser.owner.pickerSearch")} aria-label={t("browser.owner.pickerSearch")}
            className="h-6 min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-subtle" />
        </div>
        {note}
        <div ref={list} id="browser-agent-picker-list" role="listbox" aria-label={t("browser.owner.select")} className="float-scroll min-h-0 flex-1 overflow-y-auto p-1">
          {error && <div role="alert" className="px-2.5 py-2 text-xs text-danger">
            <p>{error}</p><button type="button" data-browser-agent-retry="" disabled={loading} aria-busy={loading || undefined} className="press mt-2 rounded-sm underline disabled:cursor-default disabled:no-underline disabled:opacity-50" onClick={onOpen}>{t("browser.refusal.retry")}</button>
          </div>}
          {!error && !flat.length && !hiddenChats && <p role="status" className="px-2.5 py-2 text-xs text-subtle">{t(agents.length ? "browser.owner.pickerNoMatch" : loading ? "browser.owner.loadingAgents" : "browser.owner.noAgents")}</p>}
          {groups.map(group => <div key={group.key} role="group" aria-label={groupLabel(group.kind, group.label) ?? undefined}>
            <div className="truncate px-2.5 pt-1.5 pb-0.5 text-caption/[inherit] text-subtle">{group.kind === "project" ? <EntityMention entity={{ kind: "project", id: group.key.slice("project:".length), hostId }}>{groupLabel(group.kind, group.label)}</EntityMention> : groupLabel(group.kind, group.label)}</div>
            {group.agents.map(agent => {
              const i = index++;
              return <div key={agent.sessionId} id={`browser-agent-option-${i}`} data-picker-index={i} role="option" aria-selected={agent.sessionId === selected}
                onMouseEnter={() => setCursor(i)} onMouseDown={event => event.preventDefault()} onClick={() => pick(agent)}
                className={`press flex cursor-default items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs ${i === cursor ? "bg-surface-2" : ""}`}>
                {i < icons ? <EntityIcon entity={{ kind: "agent", id: agent.sessionId, name: agent.name }} /> : <span className="h-4 w-4 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1 truncate text-foreground" title={agent.name}>{agent.name}</span>
                {agent.sessionId === current && <span className="shrink-0 text-caption/[inherit] text-subtle">{t("browser.owner.pickerCurrent")}</span>}
                {group.kind === "top" && agent.projectName && <span className="flex max-w-28 min-w-0 shrink-0 items-center gap-1 text-caption/[inherit] text-subtle" data-browser-agent-project={agent.projectId ?? ""}>
                  {/* The project beside a recent agent keeps its own icon (docs/ui/identity.md B4). */}
                  {agent.projectId && i < icons && <EntityIcon entity={{ kind: "project", id: agent.projectId, hostId }} />}
                  <span className="min-w-0 truncate">{agent.projectName}</span>
                </span>}
                <span className="w-3 shrink-0 text-accent">{agent.sessionId === selected && <Icon name="checked" size="xs" />}</span>
              </div>;
            })}
          </div>)}
          {!error && hiddenChats > 0 && <p role="note" data-picker-hidden="" className="px-2.5 py-1.5 text-caption/[inherit] text-subtle">{t("agentPicker.hiddenChats", { n: hiddenChats })}</p>}
        </div>
      </div>, win.document.body
    )}
  </>;
}
