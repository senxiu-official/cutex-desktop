// 侧栏视图 editor (owner 2026-12-26, lib/sidebarViews): the name, the projects (every host of the view scope, grouped by
// host, with a search) and what else the view shows. A project the view lists but this device cannot list right now
// (archived, on a host not connected) stays checked, greyed, and can be removed. 删除 is click-twice (medium risk).
import { useMemo, useState } from "react";
import { useI18n, type MessageKey } from "../i18n";
import { closeDialog } from "../lib/contextMenu";
import { isImeComposing } from "../lib/ime";
import { VIEW_TOGGLES, type SidebarView, type SidebarViewResult, type ViewProjectOption, type ViewToggle } from "../lib/sidebarViews";
import { btn, btnFace, btnShape } from "./Button";
import { ArmedButton } from "./ArmedButton";
import { Toggle } from "./settings/Form";

const TOGGLE_LABEL: Record<ViewToggle, MessageKey> = {
  sections: "sidebarViews.showSections",
  assistants: "sidebarViews.showAssistants",
  independent: "sidebarViews.showIndependent",
  chats: "sidebarViews.showChats",
};

export function SidebarViewDialog({ initial, isNew, projects, resolve }: { initial: SidebarView; isNew: boolean; projects: ViewProjectOption[]; resolve(value: SidebarViewResult): void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<SidebarView>(initial);
  const [query, setQuery] = useState("");
  const done = (v: SidebarViewResult) => {
    closeDialog();
    resolve(v);
  };
  const name = draft.name.trim();
  const save = () => {
    if (name) done({ view: { ...draft, name } });
  };
  const chosen = new Set(draft.projects);
  const toggle = (key: string, on: boolean) => setDraft((d) => ({ ...d, projects: on ? [...d.projects.filter((p) => p !== key), key] : d.projects.filter((p) => p !== key) }));
  // Listed projects by host (the scope's order), then what the view names that is not listed now.
  const byHost = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = new Map<string, ViewProjectOption[]>();
    for (const p of projects) {
      if (p.gone) continue;
      if (q && !p.name.toLowerCase().includes(q)) continue;
      const h = p.host ?? "";
      out.set(h, [...(out.get(h) ?? []), p]);
    }
    return [...out];
  }, [projects, query]);
  const known = new Set(projects.filter((p) => !p.gone).map((p) => p.key));
  const lastSeen = new Map(projects.filter((p) => p.gone).map((p) => [p.key, p]));
  // Not listed now: the name and host last seen here, else the project id.
  const goneLabel = (k: string) => { const p = lastSeen.get(k); return p ? (p.host ? `${p.name} · ${p.host}` : p.name) : (JSON.parse(k)[1] as string); };
  const missing = draft.projects.filter((k) => !known.has(k));
  const row = (key: string, label: string, gone: boolean) => (
    <label key={key} data-view-project={key} data-view-project-gone={gone ? "" : undefined}
      className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-ui hover:bg-hover ${gone ? "text-subtle" : ""}`}>
      <input type="checkbox" checked={chosen.has(key)} onChange={(e) => toggle(key, e.target.checked)} className="shrink-0 accent-[var(--accent)]" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {gone && <span className="shrink-0 text-caption text-subtle">{t("sidebarViews.projectGone")}</span>}
    </label>
  );
  return (
    <div
      aria-label={isNew ? t("sidebarViews.newTitle") : t("sidebarViews.editTitle", { name: initial.name })}
      className="space-y-3"
      data-sidebar-view-dialog=""
      onKeyDown={(e) => {
        if (isImeComposing(e)) return;
        if (e.key === "Escape") done(null);
        else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
      }}
    >
      <h2 className="truncate text-sm font-medium">{isNew ? t("sidebarViews.newTitle") : t("sidebarViews.editTitle", { name: initial.name })}</h2>
      <div>
        <p className="mb-1.5 text-xs text-muted">{t("sidebarViews.name")}</p>
        <input autoFocus value={draft.name} maxLength={40} data-view-name="" placeholder={t("sidebarViews.namePlaceholder")}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          onKeyDown={(e) => { if (e.key === "Enter" && !isImeComposing(e)) { e.preventDefault(); save(); } }}
          className="w-full rounded-md border border-border bg-background px-2.5 py-1 text-ui outline-none placeholder:text-subtle focus:border-accent" />
      </div>
      <div>
        <div className="mb-1.5 flex items-baseline gap-2">
          <p className="text-xs text-muted">{t("sidebarViews.projects")}</p>
          <span className="text-caption text-subtle tabular-nums" data-view-count="">{t("sidebarViews.chosen", { n: draft.projects.length })}</span>
        </div>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("sidebarViews.searchProjects")} aria-label={t("sidebarViews.searchProjects")}
          className="mb-1.5 w-full rounded-md border border-border bg-background px-2.5 py-1 text-ui outline-none placeholder:text-subtle focus:border-accent" />
        <div className="max-h-64 overflow-y-auto rounded-md border border-border p-1" data-view-projects="">
          {byHost.map(([host, list]) => (
            <div key={host || "-"}>
              {host && <p className="px-2 pt-1.5 pb-0.5 text-caption font-medium text-subtle">{host}</p>}
              {list.map((p) => row(p.key, p.name, false))}
            </div>
          ))}
          {missing.length > 0 && !query.trim() && (
            <div>
              <p className="px-2 pt-1.5 pb-0.5 text-caption font-medium text-subtle">{t("sidebarViews.notListed")}</p>
              {missing.map((k) => row(k, goneLabel(k), true))}
            </div>
          )}
          {byHost.length === 0 && (missing.length === 0 || query.trim()) && <p className="px-2 py-6 text-center text-xs text-subtle">{query.trim() ? t("sidebar.noMatch") : t("sidebarViews.noProjects")}</p>}
        </div>
      </div>
      <div className="space-y-1">
        {VIEW_TOGGLES.map((k) => (
          <div key={k} className="flex items-center justify-between gap-3 px-0.5 py-0.5 text-ui">
            <span className="min-w-0">{t(TOGGLE_LABEL[k])}</span>
            <Toggle size="sm" checked={draft[k]} label={t(TOGGLE_LABEL[k])} data-view-toggle={k} onChange={(v) => setDraft((d) => ({ ...d, [k]: v }))} />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 pt-1">
        {!isNew && (
          <ArmedButton shape={btnShape({ size: "sm" })} idle={btnFace({ variant: "ghost", danger: "hover" })} hint={t("sidebarViews.deleteArmed")} testId="sidebar-view-delete" hintPlacement="below" onConfirm={() => done({ remove: true })}>
            {t("sidebarViews.delete")}
          </ArmedButton>
        )}
        <span className="flex-1" />
        <button type="button" onClick={() => done(null)} className={btn({ variant: "ghost", size: "sm" })}>{t("dialog.cancel")}</button>
        <button type="button" disabled={!name} data-tip={name ? undefined : t("sidebarViews.nameRequired")} onClick={save} className={btn({ variant: "primary", size: "sm" })}>{t("settings.save")}</button>
      </div>
    </div>
  );
}
