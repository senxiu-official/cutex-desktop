// Parts of the r306 project rules card (./ProjectRulesCard): the rule list by level and one changed project in a
// preview. The words come from ./projectRulesModel (useRuleText); nothing here resolves rules.
import type { ReactNode } from "react";
import { ArrowRight, Plus, X } from "lucide-react";
import { Segmented, Select } from "../../components/settings/Form";
import { openMenuFrom, type MenuEntry } from "../../lib/contextMenu";
import { refKey, type PaProjectRef } from "../../lib/personalAssistants";
import { useUiPrefs } from "../../lib/prefs";
import { hostKey } from "../../lib/hostKeys";
import { paHostKeys } from "../../lib/paNames";
import { PA_DEFAULT_ROLE, PA_PROJECT_RULES_MAX, PA_ROLES, type PaProjectRule, type PaRole, type PaRuleEffect, type PaRuleScope } from "./phase1Contract";
import { scopeMenu } from "./scopePicker";
import type { PaHost } from "./paHooks";
import { newProjectRuleId, RULE_LEVELS, scopeKey, withEffect, type RuleText } from "./projectRulesModel";

export interface RemoteRuleChoices {
  hosts: readonly { instanceId: string; label: string }[];
  projects(instanceId: string): readonly { ref: PaProjectRef; name: string }[];
}

export function RuleEditor({ rules, memory, onChange, host, text, locked, remote }: {
  rules: readonly PaProjectRule[];
  memory: Readonly<Record<string, PaRole>>;
  onChange(rules: PaProjectRule[], memory: Record<string, PaRole>): void;
  /** The assistant's host (its projects; without `remote` host and project rules name only it). */
  host: PaHost | undefined;
  text: RuleText;
  locked: boolean;
  /**
   * r308 cross-host scope: the owner's other hosts a rule may name (cutex refuses one that is not an enrolled
   * same-owner pair: destination_scope_required) and the projects known on each. A folder of another host is the
   * sidebar folder resolved by that host's catalog (catalogInstanceId).
   */
  remote?: RemoteRuleChoices | null;
}) {
  const { t, scope } = text;
  const { sidebarSections } = useUiPrefs();
  const taken = new Set(rules.map((r) => scopeKey(r.scope)));
  const full = rules.length >= PA_PROJECT_RULES_MAX;
  const add = (s: PaRuleScope) => onChange([...rules, { id: newProjectRuleId(), scope: s, effect: "include", role: PA_DEFAULT_ROLE }], { ...memory });
  const openAdd = (el: HTMLElement) => {
    const instanceId = host?.instanceId ?? null;
    const own = paHostKeys().projects;
    const projects = instanceId && host ? host.projects.filter((p) => !own.has(hostKey(host.hostId, p.project_id))) : [];
    const projectItems: MenuEntry[] = projects.map((p) => {
      const s: PaRuleScope = { kind: "project", ref: { instanceId: instanceId!, projectId: p.project_id } };
      return { label: p.presentation.display_name || p.project_id, disabled: taken.has(scopeKey(s)), onSelect: () => add(s) };
    });
    const others = remote?.hosts ?? [];
    const entries = scopeMenu(t, {
      hosts: [...(instanceId ? [{ instanceId, label: host!.label }] : []), ...others],
      folders: sidebarSections,
      taken: (c) => taken.has(scopeKey(c.kind === "group" ? { kind: "folder", groupId: c.groupId } : c)),
      onPick: (c) => add(c.kind === "group" ? { kind: "folder", groupId: c.groupId } : c),
      full: full ? t("personal-assistants.scope.full", { n: PA_PROJECT_RULES_MAX }) : null,
    });
    const none = (label: string): MenuEntry[] => [{ label, disabled: true, onSelect: () => {} }];
    const pick = (label: string, s: PaRuleScope): MenuEntry => ({ label, disabled: taken.has(scopeKey(s)), onSelect: () => add(s) });
    const remoteEntries: MenuEntry[] = remote ? [
      {
        label: t("personal-assistants.prules.remoteFolders"), onSelect: () => {}, submenu: others.length ? others.map((h): MenuEntry => ({
          label: h.label, onSelect: () => {},
          submenu: sidebarSections.length ? sidebarSections.map((f) => pick(f.name, { kind: "folder", groupId: f.id, catalogInstanceId: h.instanceId })) : none(t("personal-assistants.pscope.noFolders")),
        })) : none(t("personal-assistants.prules.noRemoteHosts")),
      },
    ] : [];
    const remoteProjects: MenuEntry[] = remote ? [
      {
        label: t("personal-assistants.prules.remoteProjects"), onSelect: () => {}, submenu: others.length ? others.map((h): MenuEntry => {
          const list = remote.projects(h.instanceId);
          return { label: h.label, onSelect: () => {}, submenu: list.length ? list.map((p) => pick(p.name, { kind: "project", ref: p.ref })) : none(t("personal-assistants.prules.noProjects")) };
        }) : none(t("personal-assistants.prules.noRemoteHosts")),
      },
    ] : [];
    openMenuFrom(el, full ? entries : [...entries, ...remoteEntries, { label: t("personal-assistants.prules.level.project"), onSelect: () => {}, submenu: projectItems.length ? projectItems : none(t("personal-assistants.prules.noProjects")) }, ...remoteProjects]);
  };
  const roleOptions = PA_ROLES.map((r) => ({ value: r as PaRole | "", label: text.role(r) }));
  const setEffect = (id: string, effect: PaRuleEffect) => {
    const next = withEffect(rules, id, effect, memory);
    onChange(next.rules, next.memory);
  };
  const setRole = (id: string, role: PaRole) => onChange(rules.map((r) => (r.id === id ? { ...r, role } : r)), { ...memory });
  return (
    <div className="flex flex-col gap-2" data-pa-prules-editor="">
      {rules.length === 0 && <div className="text-caption/[inherit] text-subtle" data-pa-prules-none="">{t("personal-assistants.prules.none")}</div>}
      {RULE_LEVELS.map((level) => {
        const at = rules.filter((r) => r.scope.kind === level);
        if (!at.length) return null;
        return (
          <div key={level} data-pa-prules-level={level}>
            <h4 className="mb-1 text-caption/[inherit] font-semibold text-subtle">{t(`personal-assistants.prules.level.${level}`)}</h4>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {at.map((r) => (
                <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5" data-pa-prule={r.id} data-pa-prule-effect={r.effect}>
                  <Segmented<PaRuleEffect> value={r.effect} disabled={locked} label={scope(r.scope)}
                    options={[{ value: "include", label: t("personal-assistants.prules.include") }, { value: "exclude", label: t("personal-assistants.prules.exclude") }]}
                    onChange={(effect) => setEffect(r.id, effect)} />
                  <span className="min-w-28 flex-1">
                    <span className={`block truncate text-ui/[inherit] ${r.effect === "exclude" ? "text-muted" : ""}`}>{scope(r.scope)}</span>
                    {r.note && <span className="block truncate text-caption/[inherit] text-subtle" data-tip={r.note}>{r.note}</span>}
                  </span>
                  {r.effect === "include" && (
                    <span className={r.role ? "" : "rounded-md ring-1 ring-warn"} data-pa-prule-role={r.role ?? "missing"}>
                      <Select<PaRole | ""> value={r.role ?? ""} disabled={locked} label={scope(r.scope)} width="w-32" onChange={(v) => v && setRole(r.id, v)}
                        options={r.role ? roleOptions : [{ value: "", label: t("personal-assistants.prules.pickRole"), disabled: true }, ...roleOptions]} />
                    </span>
                  )}
                  <button type="button" className="press flex size-7 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-surface-2 hover:text-foreground disabled:opacity-50" disabled={locked} title={t("personal-assistants.prules.remove")} aria-label={t("personal-assistants.prules.remove")} onClick={() => onChange(rules.filter((x) => x.id !== r.id), { ...memory })}>
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div>
        <button type="button" className="press flex items-center gap-1 rounded-md px-1.5 py-1 text-ui/[inherit] text-accent disabled:text-subtle" disabled={locked} onClick={(e) => openAdd(e.currentTarget)} data-pa-prules-add="">
          <Plus size={13} aria-hidden />
          {t("personal-assistants.prules.add")}
        </button>
      </div>
    </div>
  );
}

/** One project whose result changes: name · host, before → after, and why (one line under it). */
export function ChangeRow({ at, before, after, why, text, lead, attr }: { at: PaProjectRef; before: string; after: string; why?: string | null; text: RuleText; lead?: ReactNode; attr?: Record<string, string> }) {
  const h = text.hostOf(at.instanceId);
  return (
    <li className="flex min-w-0 items-start gap-2 px-3 py-1.5" data-pa-prules-change={refKey(at)} {...attr}>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ui/[inherit]">
          {text.project(at)}
          <span className="text-subtle"> · {h?.label ?? at.instanceId}</span>
        </span>
        {why && <span className="block truncate text-caption/[inherit] text-subtle">{why}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-1 text-caption/[inherit]">
        <span className="text-muted">{before}</span>
        <ArrowRight size={12} className="text-subtle" aria-hidden />
        <span className="font-medium">{after}</span>
      </span>
    </li>
  );
}
