// 项目议程's switch (design §七): one per project, kept on the project's host (choice inherit / on / off, the release
// default, what applies, a revision); only the owner changes it. Shown in 项目 › 设置 (AgendaSwitch) and in Settings ›
// 项目议程 for every project of every connected host (AgendaSwitchesPage). The four states read apart: on / off by the
// owner, off as the trial default, a host without the capability (a sentence, the capability name beside it), unknown (offline, a read error code).
import { useMemo, useState } from "react";
import { create } from "zustand";
import { ListPreview } from "../../components/ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../../components/ListSubPage";
import { ListPager } from "../../components/ListPager";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { AGENDA_SETTINGS_PAGE } from "./ids";
import { Button } from "../../components/Button";
import { NeedsHostCapability, Section, SettingRow, Toggle } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { useHostData, useHostsData } from "../../lib/useHostScope";
import { useApp } from "../../store";
import { withCode } from "../../lib/unknownCode";
import { showShelfToast } from "../../lib/shelves";
import { PROJECT_AGENDAS_FEATURE, type AgendaChoice } from "../../../../shared/agendas";
import type { ProjectTabProps } from "../slots";
import { switchState, type SwitchState } from "./model";
import { setChoice, useAgendaSettings } from "./store";

function stateText(t: ReturnType<typeof useI18n>["t"], s: SwitchState): string {
  switch (s.kind) {
    case "on": return t(s.byDefault ? "agenda.switch.onDefault" : "agenda.switch.on");
    case "off": return t(s.byDefault ? "agenda.switch.offDefault" : "agenda.switch.off");
    case "absent": return t("agenda.switch.absent");
    case "unknown": return t("agenda.switch.unknown", { code: s.code ?? "offline" });
  }
}

/** One project's switch row (its host's capability decides whether there is a switch at all). */
function SwitchRow({ hostId, projectId, label, connected, capability }: { hostId: string; projectId: string; label: string; connected: boolean; capability: boolean }) {
  const { t } = useI18n();
  const read = useAgendaSettings(hostId, projectId, connected && capability);
  const [busy, setBusy] = useState(false);
  const s = switchState(read?.value, { capability, code: !connected ? "offline" : read?.status === "error" ? read.code : read?.status === "loading" ? "loading" : null });
  const value = read?.value;
  const canChange = !!value && value.canChange && !busy;
  const change = async (choice: AgendaChoice) => {
    setBusy(true);
    const r = await setChoice(hostId, projectId, choice);
    setBusy(false);
    if (!r.ok) showShelfToast(t("agenda.actionFailed", { message: withCode(t, r.message, r.code) }));
  };
  const hint = (
    <span className="flex flex-wrap items-center gap-x-2" data-agenda-switch-state={s.kind} data-agenda-switch-default={"byDefault" in s && s.byDefault ? "" : undefined}>
      {s.kind === "absent" ? <NeedsHostCapability text={stateText(t, s)} capability={PROJECT_AGENDAS_FEATURE} /> : <span className={s.kind === "unknown" ? "font-mono" : ""}>{stateText(t, s)}</span>}
      {value && !value.canChange && <span>{t("agenda.switch.ownerOnly")}</span>}
    </span>
  );
  return (
    <SettingRow agents="now" source="host" label={label} hint={hint} readOnly={!canChange && s.kind !== "on" && s.kind !== "off"}>
      <span className="flex items-center gap-2">
        {value && value.choice !== "inherit" && value.canChange && <Button size="sm" disabled={busy} onClick={() => void change("inherit")} data-agenda-follow-default="">{t("agenda.switch.followDefault")}</Button>}
        {(s.kind === "on" || s.kind === "off") && <Toggle label={label} checked={s.kind === "on"} disabled={!canChange} onChange={(on) => void change(on ? "on" : "off")} />}
      </span>
    </SettingRow>
  );
}

/** 项目 › 设置 › 项目议程 (a part of 设置, the `agenda-settings` tab). Also the 议程 tab while the project has it off. */
export function AgendaSwitch({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const host = useHostData(hostId);
  const connected = host?.daemon.kind === "connected";
  return (
    <Section title={t("agenda.switch.title")} info={t("agenda.switch.info")} id="agenda-switch">
      <SwitchRow hostId={hostId} projectId={projectId} label={t("agenda.switch.label")} connected={connected} capability={!!host?.features.has(PROJECT_AGENDAS_FEATURE)} />
    </Section>
  );
}

/** Every connected host with its label, whether it has agendas, and its projects (not archived), in sidebar order. */
function useAgendaHosts() {
  const ids = useApp((s) => s.hosts?.hosts.map((h) => h.id).join("\n") ?? "");
  const labels = useApp((s) => s.hosts?.hosts);
  const hostIds = useMemo(() => (ids ? ids.split("\n") : []), [ids]);
  return useHostsData(hostIds).map((d) => ({
    data: d,
    label: labels?.find((h) => h.id === d.hostId)?.label ?? d.hostId,
    capability: d.features.has(PROJECT_AGENDAS_FEATURE),
    projects: (d.sidebar?.projects?.projects ?? []).filter((p) => (p as { lifecycle?: string }).lifecycle !== "archived"),
  }));
}

/** The host 「全部（M）›」 was opened from (the sub-page's starting range). */
const useAllFrom = create<{ hostId: string | null }>(() => ({ hostId: null }));

/** Settings › 项目议程: every connected host's projects, each with its switch; a host without the capability says so
 *  (NeedsHostCapability). Long lists batch 2 (owner 2026-12-19): five projects a host, in sidebar order, and 「全部（M）›」 to
 *  the sub-page. */
export function AgendaSwitchesPage() {
  const { t } = useI18n();
  const hosts = useAgendaHosts();
  if (!hosts.length) return <p className="text-sm text-subtle">{t("agenda.page.noHosts")}</p>;
  const openAll = (hostId: string) => {
    useAllFrom.setState({ hostId });
    useApp.getState().openSettings(AGENDA_SETTINGS_PAGE as never, { sub: "projects" });
  };
  return (
    <div data-agenda-switches="">
      {hosts.map(({ data: d, label, capability, projects }) => (
        <Section key={d.hostId} title={label} id={`agenda-host-${d.hostId}`}>
          {!capability && <p className="py-2 text-xs text-subtle" data-agenda-host-absent={d.hostId}><NeedsHostCapability text={t("agenda.switch.absent")} capability={PROJECT_AGENDAS_FEATURE} /></p>}
          {capability && projects.length === 0 && <p className="py-2 text-xs text-subtle">{t("agenda.page.noProjects")}</p>}
          {capability && projects.length > 0 && (
            <ListPreview total={projects.length} shown={Math.min(projects.length, ON_PAGE)} basis={t("list.order.sidebar")} none={t("agenda.page.noProjects")}
              summary={t("agenda.page.summary", { n: projects.length })} onAll={() => openAll(d.hostId)}>
              {projects.slice(0, ON_PAGE).map((p) => (
                <SwitchRow key={p.project_id} hostId={d.hostId} projectId={p.project_id} label={p.presentation.display_name || p.project_id} connected={d.daemon.kind === "connected"} capability />
              ))}
            </ListPreview>
          )}
        </Section>
      ))}
    </div>
  );
}

/** Settings › 项目议程 › 全部项目: one host's projects (a range per host that has agendas), filtered and paged. */
export function AgendaProjectsSubPage() {
  const { t } = useI18n();
  useScrollToSettingsAnchor();
  const hosts = useAgendaHosts().filter((h) => h.capability);
  const from = useAllFrom((s) => s.hostId);
  const [picked, setPicked] = useState<string | null>(null);
  const host = hosts.find((h) => h.data.hostId === (picked ?? from)) ?? hosts[0];
  const paged = usePagedList(host?.projects ?? [], { id: "agenda.projects", scope: host?.data.hostId ?? "", text: (p) => [p.presentation.display_name, p.project_id] });
  if (!host) return <p className="text-sm text-subtle">{t("agenda.page.noHosts")}</p>;
  return (
    <ListSubPage<string> id={settingsAnchorId("agenda-projects-all")} query={paged.query} onQuery={paged.setQuery} placeholder={t("agenda.page.filter")}
      scopes={hosts.length > 1 ? { value: host.data.hostId, options: hosts.map((h) => ({ value: h.data.hostId, label: h.label, n: h.projects.length })), onChange: setPicked } : undefined}
      order={t("list.order.sidebar")} view={paged.view}
      empty={paged.matched.length ? undefined : <ListSubPageEmpty filtered={!!paged.query.trim()}>{t("agenda.page.noProjects")}</ListSubPageEmpty>}
      pager={<ListPager list={paged} />}>
      {paged.rows.map((p) => (
        <SwitchRow key={p.project_id} hostId={host.data.hostId} projectId={p.project_id} label={p.presentation.display_name || p.project_id} connected={host.data.daemon.kind === "connected"} capability />
      ))}
    </ListSubPage>
  );
}
