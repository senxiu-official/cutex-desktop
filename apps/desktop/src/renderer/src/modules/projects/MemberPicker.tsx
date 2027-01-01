// 添加成员 / 指定 or 更换 Director picker of the 项目 page (DESIGN §4.18; the agent tab is the one place
// members and the Director are managed). Search (name, note), filters (runtime, status, membership),
// sort, multi-select (add) or single pick (Director). The candidates come from the project host's
// sidebar model (lib/projectMembers: cutex's add_member / Director rules); the mutations are the
// page's (`onAdd` / `onPickDirector`).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import { useI18n } from "../../i18n";
import { btn } from "../../components/Button";
import { addMembers, checkMembers, memberResultText, type BatchControl, type CheckMembers, type MemberResult } from "./memberAddBatch";
import { directorPickerError } from "./rotationView";
import { ReasonButton } from "../../components/ReasonButton";
import { useOverlayState } from "../../lib/contextMenu";
import { isImeComposing } from "../../lib/ime";
import { useTrackOverlay } from "../../lib/openOverlays";
import { modelOf, profileOf, runtimeOf, type RuntimeFilter } from "../../lib/agentList";
import { rawIdTitle, useModelName } from "../../lib/modelDisplay";
import { cachedProfileList, loadProfileList } from "../../lib/profileSnapshot";
import { lastSeen } from "../../lib/offlineAgents";
import { relativeTime, STATUS_DOT, useSidebarModel } from "../../lib/sidebarView";
import { addCandidates, choosePickable, DEFAULT_PICKER_QUERY, directorChoices, filterCandidates, hiddenQuickChats, pickerBlock, type MemberCandidate, type MemberPickerQuery } from "../../lib/projectMembers";
import { useTargetHostId, useTargetIsFocus, useTargetSidebar } from "../../lib/targetHost";
import { useApp } from "../../store";
import { Avatar } from "../../components/Avatar";
import { rowStatusWords, type AgentRow } from "../../lib/sidebar";
import { Tag } from "../../components/Tag";
import { useOwnerWindow } from "../../lib/ownerContext";
import { EntityMention } from "../../components/EntityIcon";
import { tNodes } from "../../lib/textNodes";
import { Icon } from "@cutex-desktop/ui-icons";
import { dialogPanel, dialogScrim } from "../../lib/dialogShell";
import { Segmented, Select, Toggle } from "../../components/settings/Form";

export type PickerMode = "add" | "director";

const GRID = "grid grid-cols-[1rem_1.75rem_minmax(0,1fr)_minmax(0,8rem)_minmax(0,7rem)_3rem] items-center gap-x-3";

function PickRow({
  c,
  mode,
  checked,
  adding,
  last,
  profileModels,
  onToggle,
  onConfirm,
  onMove,
}: {
  c: MemberCandidate;
  mode: PickerMode;
  checked: boolean;
  adding: string | null;
  last: number;
  profileModels: ReadonlyMap<string, string | null>;
  onToggle(): void;
  /** Director mode passes the row it was pressed on (the selection state may not have caught up yet). */
  onConfirm(pick?: string): void;
  onMove(el: HTMLElement, delta: 1 | -1): void;
}) {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const modelName = useModelName();
  const s = c.row.session;
  const runtime = runtimeOf(s);
  const profile = profileOf(s) ?? (runtime === "claude" ? "Claude" : null);
  const model = modelOf(s, profileModels);
  const modelShown = modelName(model, null, profile);
  const operatorHint = c.operator ? t("projects.roles.operatorFirst") : undefined;
  const note = s.note?.trim();
  const blocked = !c.pickable || adding !== null;
  const why = adding ?? (c.pickable ? undefined : mode === "add"
    ? t("projects.picker.inProjectHint", { project: c.projectName ?? c.projectId ?? "" })
    : t("projects.picker.currentDirector"));
  return (
    <div
      role="option"
      aria-selected={checked}
      aria-disabled={blocked}
      tabIndex={0}
      data-pick-row
      title={operatorHint ?? why}
      onClick={() => !blocked && onToggle()}
      onDoubleClick={() => {
        if (blocked) return;
        if (mode === "director") onConfirm(c.row.id);
        else if (!checked) onToggle();
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === " ") {
          e.preventDefault();
          if (!blocked) onToggle();
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (mode === "director") {
            if (blocked) return;
            if (!checked) onToggle();
            onConfirm(c.row.id);
          } else onConfirm();
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          onMove(e.currentTarget, e.key === "ArrowDown" ? 1 : -1);
        }
      }}
      className={`${GRID} border-b border-border/60 px-4 py-2 outline-none last:border-b-0 focus-visible:bg-surface-2 ${blocked ? "cursor-not-allowed opacity-55" : "cursor-default"} ${checked ? "bg-accent/10" : blocked ? "" : "hover:bg-surface-2/60"}`}
    >
      <input
        type={mode === "add" ? "checkbox" : "radio"}
        tabIndex={-1}
        checked={checked}
        disabled={blocked}
        onChange={() => {}}
        aria-label={c.row.name}
        className="h-3.5 w-3.5 accent-[var(--accent)] disabled:opacity-30"
      />
      <Avatar name={c.row.name} initial={c.row.initial} color={c.row.color} avatar={s.avatar} seed={s.cutexSessionId} size={28} />
      <div className="min-w-0 leading-snug">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[c.row.status]}`} title={rowStatusWords(t, c.row)} />
          <span className="truncate text-ui/[inherit] font-medium" title={c.row.name}>
            {c.row.name}
          </span>
          {c.row.isDirector && (
            <Tag>
              <Icon name="director" size="xs" />
              {t("sidebar.director")}
            </Tag>
          )}
        </div>
        {operatorHint && <div className="text-xs text-warn-text">{operatorHint}</div>}
        {note && (
          <div className="truncate text-xs text-muted" title={note}>
            {note}
          </div>
        )}
      </div>
      <div className="min-w-0 text-xs leading-snug">
        <div className="truncate text-muted" title={profile ?? undefined}>
          {profile ?? "—"}
        </div>
        {model && (
          <div className="truncate text-caption/[inherit] text-subtle" title={rawIdTitle(model, modelShown) ?? model}>
            {modelShown}
          </div>
        )}
      </div>
      <div className="min-w-0 truncate text-xs">
        {mode === "director" ? (
          blocked && !operatorHint ? <span className="text-accent">{t("projects.picker.currentDirector")}</span> : null
        ) : c.projectId ? (
          <span className="text-warn" title={why}>
            {tNodes(t, "projects.picker.inProject", { project: <EntityMention entity={{ kind: "project", id: c.projectId, hostId }}>{c.projectName ?? c.projectId}</EntityMention> })}
          </span>
        ) : (
          <span className="text-subtle">{t("projects.picker.independent")}</span>
        )}
      </div>
      <div className="text-right text-caption/[inherit] text-subtle tabular-nums">{relativeTime(last)}</div>
    </div>
  );
}

export function MemberPicker({
  mode,
  project,
  initial = null,
  operators,
  onClose,
  onAddFirst,
  onRotate,
  handoff = false,
  onAdd,
  onCheck,
  onPickDirector,
}: {
  mode: PickerMode;
  project: ProjectSummary;
  /** Director mode: the member already chosen (its menu's 设为主管…). */
  initial?: string | null;
  operators?: ReadonlySet<string>;
  onClose(): void;
  /** Director mode without members: switch to 添加成员. */
  onAddFirst(): void;
  /**
   * Director mode with a Director: 更换主管's other way, 新建继任者 (the old Director writes a handoff note, a new agent
   * takes the seat; owner 2026-12-26 merged 轮换 into 更换主管); null = not offered.
   */
  onRotate: (() => void) | null;
  /** Director mode with a Director: offer 「先让 X 写交接」 (cutex owner-rotation-existing-v1). */
  handoff?: boolean;
  onAdd(id: string): Promise<unknown>;
  onCheck: CheckMembers;
  /** Assigns / switches the Director; `handoff`: after the old Director's handoff note. Resolves false when nothing was done. */
  onPickDirector(row: AgentRow, handoff?: boolean): Promise<boolean>;
}) {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const model = useSidebarModel();
  const hostId = useTargetHostId();
  const own = useTargetIsFocus();
  const sidebar = useTargetSidebar();
  const activity = useApp((s) => own ? s.activity : null);
  const overlay = useOverlayState();
  const overlayOpen = useRef(false);
  overlayOpen.current = !!(overlay.menu || overlay.dialog);
  useTrackOverlay(true);
  const [q, setQ] = useState<MemberPickerQuery>(DEFAULT_PICKER_QUERY);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(mode === "director" && initial ? [initial] : []));
  const [writeHandoff, setWriteHandoff] = useState(false);
  const [pending, setPending] = useState<"director" | { current: number; total: number } | null>(null);
  const busy = pending !== null;
  // The sidebar changes after each add. Keep the batch size independent of the remaining candidates.
  const batch = pending === "director" ? null : pending;
  const active = useRef<BatchControl | null>(null);
  const [stopping, setStopping] = useState(false);
  const [results, setResults] = useState(new Map<string, MemberResult>());
  const names = useRef(new Map<string, string>());
  const [checking, setChecking] = useState(false);
  const adding = !batch ? null : stopping ? t("projects.picker.stopping", batch) : t("projects.picker.adding", batch);
  useEffect(() => () => {
    if (active.current) {
      active.current.detached = true;
      active.current.wait.abort();
      active.current = null;
    }
  }, []);
  const stop = () => {
    const control = active.current;
    if (!control) return;
    if (control.stop) control.wait.abort(); // End the local wait only. The host may still finish.
    else {
      control.stop = true;
      setStopping(true);
    }
  };
  const [error, setError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState(() => cachedProfileList(hostId));
  useEffect(() => void loadProfileList(hostId).then(setProfiles, () => {}), [hostId]);
  const profileModels = useMemo(() => new Map((profiles?.profiles ?? []).flatMap((p) => [[p.id, p.model] as const, [p.name, p.model] as const])), [profiles]);

  const projectId = project.project_id;
  const directorId = project.director_cutex_session_id ?? null;
  const managed = useMemo(() => {
    const list = sidebar?.projects?.available_agents;
    return list ? new Set(list.map((a) => a.cutex_session_id)) : null;
  }, [sidebar]);
  const all = useMemo(() => {
    if (mode === "director") return directorChoices(model.groups, projectId, directorId, operators);
    return addCandidates(model.groups, projectId, managed).map((c) => {
      const outcome = results.get(c.row.id);
      if (!outcome || outcome.state === "failed" || outcome.state === "skipped") return c;
      return { ...c, pickable: false };
    });
  }, [mode, model.groups, projectId, managed, directorId, operators, results]);
  const lastOf = (row: AgentRow) => lastSeen(row, activity?.[row.id]?.at);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => filterCandidates(all, q, lastOf), [all, q, activity]);
  const hiddenChats = hiddenQuickChats(all, q);
  const choose = useMemo(() => choosePickable(all), [all]);
  const chosen = choose(selected);
  // A grant may arrive while the picker is open. Revoking it later must not reselect the old successor.
  useEffect(() => {
    if (mode === "director" && all.some((c) => c.operator && selected.has(c.row.id))) setSelected(new Set());
  }, [mode, all, selected]);
  // Why the step cannot act, by what blocks it (review P1-7: it asked to tick with nothing tickable).
  const block = pickerBlock(mode, all, rows, chosen.length);
  const blockText = adding ?? (checking ? t("projects.picker.checking") : !block ? null : t(block === "pickFirst" ? (mode === "add" ? "projects.picker.pickMembersFirst" : "projects.picker.pickDirectorFirst")
    : block === "nonePickable" ? (mode === "add" ? "projects.picker.blocked.nonePickableAdd" : "projects.picker.blocked.nonePickableDirector")
    : block === "noneVisible" ? (mode === "add" ? "projects.picker.blocked.noneAddable" : "projects.picker.blocked.noOtherMembers")
    : block === "noMembers" ? "projects.picker.blocked.noMembers" : block === "noCandidates" ? "projects.picker.blocked.noCandidates" : "projects.picker.blocked.filtered"));
  const set = (patch: Partial<MemberPickerQuery>) => setQ((prev) => ({ ...prev, ...patch }));

  // Esc closes — unless a menu / confirmation above the dialog takes it (capture phase).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || overlayOpen.current || isImeComposing(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!batch) onClose();
    };
    win.addEventListener("keydown", onKey, true);
    return () => win.removeEventListener("keydown", onKey, true);
  }, [onClose, batch, win]);

  const toggle = (id: string) => {
    if (mode === "director") setError(null);
    setSelected((prev) => {
      if (mode === "director") return new Set(prev.has(id) ? [] : [id]);
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const confirm = async (pick?: string) => {
    const ids = mode === "director" && pick ? [pick] : chosen;
    if (busy || active.current || checking || ids.length === 0) return;
    setError(null);
    try {
      if (mode === "add") {
        const control = { stop: false, wait: new AbortController(), detached: false };
        active.current = control;
        setStopping(false);
        for (const c of all) names.current.set(c.row.id, c.row.name);
        const batchResults = await addMembers(ids, onAdd, onCheck, control, (current) => setPending({ current, total: ids.length }));
        if (control.detached) return;
        const next = new Map([...results, ...batchResults]);
        if ([...next.values()].every((item) => item.state === "added")) return onClose();
        setResults(next);
        const refused = [...next].filter(([, item]) => item.state === "failed");
        // Unsent entries stay in the summary. Never mix them into a retry of refused entries.
        const retry = refused.length ? refused : [...next].filter(([, item]) => item.state === "skipped");
        setSelected(new Set(retry.map(([id]) => id)));
      } else {
        setPending("director");
        const c = all.find((x) => x.row.id === ids[0] && x.pickable);
        if (c && (await onPickDirector(c.row, handoff && writeHandoff))) onClose();
      }
    } catch (e) {
      setError(mode === "add" ? t("projects.picker.unknown") : directorPickerError(e, t));
    } finally {
      active.current = null;
      setPending(null);
    }
  };

  const recheck = async () => {
    if (checking || busy) return;
    setChecking(true);
    const present = await checkMembers(onCheck);
    if (present) setResults((previous) => {
      const next = new Map(previous);
      for (const [id, item] of previous) {
        if (item.state === "unknown" && present.has(id)) next.set(id, { state: "verified" });
      }
      return next;
    });
    setChecking(false);
  };

  const move = (el: HTMLElement, delta: 1 | -1) => {
    const list = [...(el.parentElement?.querySelectorAll<HTMLElement>("[data-pick-row]") ?? [])];
    const next = list[list.indexOf(el) + delta];
    if (next) next.focus();
    else if (delta === -1) searchRef.current?.focus();
  };
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      listRef.current?.querySelector<HTMLElement>("[data-pick-row]")?.focus();
    } else if (e.key === "Enter" && chosen.length > 0) {
      e.preventDefault();
      void confirm();
    }
  };

  const name = project.presentation.display_name;
  const title = mode === "add" ? t("projects.picker.addTitle", { project: name }) : t(directorId ? "projects.picker.changeTitle" : "projects.picker.directorTitle", { project: name });
  const unknown = [...results.values()].some((item) => item.state === "unknown");
  const rowHint = (id: string) => {
    const item = results.get(id);
    return adding ?? (item && item.state !== "skipped" && item.state !== "failed" ? memberResultText(t, item) : null);
  };
  const noMembers = mode === "director" && all.length === 0;
  // 更换: what happens to the old Director, said before the button (no second confirmation).
  const oldDirector = mode === "director" && directorId ? (all.find((c) => c.row.id === directorId)?.row.name ?? sidebar?.active.find((s) => s.cutexSessionId === directorId)?.displayName ?? directorId) : null;
  const successor = mode === "director" && chosen.length === 1 ? all.find((c) => c.row.id === chosen[0])?.row ?? null : null;

  return (
    <div {...dialogScrim({ onDismiss: () => void (!busy && onClose()) })}>
      <div role="dialog" aria-modal aria-label={title} className={dialogPanel({ width: null, scroll: false, className: "flex h-[min(80vh,42rem)] w-[50rem] flex-col overflow-hidden" })}>
        <header className="flex items-center gap-3 border-b border-border px-4 py-2.5">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
          {mode === "director" && directorId && onRotate && (
            <Segmented<"member" | "new"> value="member" onChange={(v) => v === "new" && onRotate()} label={t("projects.changeDirectorHow")}
              options={[{ value: "member", label: t("projects.changeDirectorFromMembers") }, { value: "new", label: t("projects.changeDirectorNew") }]} />
          )}
          <ReasonButton reason={adding} title={t("projects.picker.close")} aria-label={t("projects.picker.close")} onClick={onClose} className="shrink-0 rounded-md p-1 text-subtle hover:bg-surface-2 hover:text-foreground aria-disabled:opacity-40">
            <Icon name="close" size="md" />
          </ReasonButton>
        </header>
        {/* 新建成员 first (owner 2026-12-09: a new user thought members had to exist as agents before they could be added). */}
        {mode === "add" && (
          <div className="flex items-center gap-3 border-b border-border px-4 py-2">
            <ReasonButton reason={adding} data-member-picker-new="" onClick={() => { onClose(); useApp.getState().openPage("agent-config.newAgent", { project: project.project_id, host: hostId }); }}
              className={btn({ size: "sm" })}>
              <Icon name="add" />{t("projects.newMember")}
            </ReasonButton>
            <span className="min-w-0 truncate text-xs text-subtle">{t("projects.newMemberHint")}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
          <label className="flex min-w-40 flex-1 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 focus-within:border-accent">
            <Icon name="search" className="shrink-0 text-subtle" />
            <input
              ref={searchRef}
              autoFocus
              value={q.query}
              onChange={(e) => set({ query: e.target.value })}
              onKeyDown={onSearchKey}
              placeholder={t("projects.picker.search")}
              aria-label={t("projects.picker.search")}
              className="min-w-0 flex-1 bg-transparent text-ui/[inherit] outline-none placeholder:text-subtle"
            />
          </label>
          <Select width="w-auto" value={q.status} onChange={(status) => set({ status })} label={t("projects.picker.status.all")}
            options={(["all", "online", "offline"] as const).map((v) => ({ value: v, label: t(`projects.picker.status.${v}`) }))} />
          {mode === "add" && (
            <Select width="w-auto" value={q.membership} onChange={(membership) => set({ membership })} label={t("projects.picker.membership.all")}
            options={(["all", "independent", "elsewhere"] as const).map((v) => ({ value: v, label: t(`projects.picker.membership.${v}`) }))} />
          )}
          <Select width="w-auto" value={q.sort} onChange={(sort) => set({ sort })} label={t("projects.picker.sort.recent")}
            options={(["recent", "name", "project"] as const).map((v) => ({ value: v, label: t(`projects.picker.sort.${v}`) }))} />
          <Segmented<RuntimeFilter> value={q.runtime} onChange={(runtime) => set({ runtime })} label={t("projects.picker.runtime")} options={(["all", "codex", "claude"] as const).map((r) => ({ value: r, label: t(`agents.runtime.${r}`) }))} />
        </div>
        <div ref={listRef} role="listbox" aria-multiselectable={mode === "add"} aria-label={title} className="min-h-0 flex-1 overflow-y-auto">
          {noMembers ? (
            <div className="px-4 py-10 text-center text-sm text-subtle">
              <p>{t("projects.picker.noMembers")}</p>
              <button onClick={onAddFirst} className="mt-2 text-accent hover:underline">
                {t("projects.picker.addFirst")}<Icon name="go" size="sm" inline className="ml-1" />
              </button>
            </div>
          ) : rows.length === 0 && !hiddenChats ? (
            <p className="px-4 py-10 text-center text-sm text-subtle">{t(all.length === 0 ? "projects.picker.empty" : "projects.picker.noMatch")}</p>
          ) : (
            rows.map((c) => <PickRow key={c.row.id} c={c} mode={mode} checked={selected.has(c.row.id)} adding={rowHint(c.row.id)} last={lastOf(c.row)} profileModels={profileModels} onToggle={() => toggle(c.row.id)} onConfirm={(pick) => void confirm(pick)} onMove={move} />)
          )}
          {!noMembers && hiddenChats > 0 && (
            <p role="note" data-picker-hidden="" className="px-4 py-2 text-xs text-subtle">
              {t("agentPicker.hiddenChats", { n: hiddenChats })}
            </p>
          )}
        </div>
        {!batch && results.size > 0 && (
          <div className="max-h-32 shrink-0 overflow-y-auto border-t border-border px-4 py-2 text-xs" tabIndex={0} role="alert">
            {[...results].map(([id, item]) => (
              <div key={id} data-member-result={item.state} className={item.state === "failed" ? "text-danger-text" : item.state === "unknown" ? "text-warn-text" : "text-muted"}>
                {t("projects.picker.failed", { name: names.current.get(id) ?? id, error: memberResultText(t, item) })}
              </div>
            ))}
            {unknown && <button type="button" className={btn({ size: "sm" })} disabled={checking} onClick={() => void recheck()}>
              {checking ? t("projects.picker.checking") : t("projects.picker.recheck")}
            </button>}
          </div>
        )}
        {error && (
          <div role="alert" className="max-h-24 overflow-y-auto border-t border-border bg-danger/10 px-4 py-2 text-xs text-danger">
            {error}
          </div>
        )}
        {oldDirector && successor && (
          <div className="space-y-1 border-t border-border px-4 py-2 text-xs text-muted" data-director-change-effects="">
            <div className="font-medium text-foreground">{t("projects.changeDirectorEffects", { from: oldDirector, to: successor.name })}</div>
            <ul className="list-disc space-y-0.5 pl-4">
              <li>{t("projects.changeDirectorStays", { from: oldDirector })}</li>
              {!handoff && <li>{t("projects.changeDirectorNoHandoff", { from: oldDirector })}</li>}
              <li>{t("projects.changeDirectorDelegations", { from: oldDirector })}</li>
            </ul>
            {handoff && (
              <label className="flex w-fit cursor-pointer items-center gap-2 pt-0.5 text-ui text-foreground">
                <Toggle size="sm" checked={writeHandoff} label={t("projects.changeDirectorHandoff", { from: oldDirector })} onChange={setWriteHandoff} data-director-handoff="" />
                {t("projects.changeDirectorHandoff", { from: oldDirector })}
              </label>
            )}
          </div>
        )}
        <footer className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2">
          <span role={mode === "add" ? "status" : undefined} className={`min-w-0 flex-1 text-xs text-muted ${batch ? "min-w-40 text-balance" : "truncate"}`}>
            {adding ?? (chosen.length > 0 && mode === "add" ? t("projects.picker.selected", { count: chosen.length }) : t(mode === "add" ? "projects.picker.addHint" : "projects.picker.directorHint"))}
          </span>
          {batch && (
            <button type="button" className={btn({ size: "sm" })} onClick={stop} data-member-picker-stop="">
              {stopping ? t("projects.picker.endWait") : t("projects.picker.stop")}
            </button>
          )}
          <ReasonButton reason={adding} onClick={onClose} className={btn({ variant: "ghost", size: "sm" })}>
            {t("projects.picker.cancel")}
          </ReasonButton>
          <ReasonButton disabled={pending === "director"} reason={blockText} onBlocked={block === "noMembers" || (block === "noneVisible" && mode === "director") ? onAddFirst : undefined}
            onClick={() => void confirm()} className={btn({ variant: "primary", size: "sm" })} data-member-picker-confirm="">
            {mode === "add" ? t("projects.picker.add", { count: batch?.total ?? chosen.length }) : directorId ? t(handoff && writeHandoff ? "projects.changeDirectorStart" : "projects.switchDirectorOk") : t("projects.picker.confirmDirector")}
          </ReasonButton>
        </footer>
      </div>
    </div>
  );
}
