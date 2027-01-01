// One assistant's management tabs (plan 「桌面接入规格」 3–5) inside the 个人助理 surface (./TodayShelf ShelfManage): 定期任务
// (r296 recurring) · 笔记 (r296 owner views) · 设置 · 权限 · 历史. The surface draws the header (name, state, 打开对话, ⋯)
// and the tabs (owner 2026-11-29: the former page's header and tabs were the same thing twice). A disabled assistant
// or one whose session is gone keeps its settings and history. An offline host: everything stays readable, writes are
// disabled (drafts kept by the forms). Shown from an r296 list row, its detail (overlaps, exact capabilities) is read
// once on open. Which projects it manages and its role in each are both in 权限 (owner 2026-11-29: they were split
// over 设置 and 权限): ./ScopeAndRoles.
import { useEffect } from "react";
import { useSlot } from "../react";
import type { AssistantCardProps } from "../slots";
import { useI18n } from "../../i18n";
import { ensureDetail } from "../../lib/personalAssistantStore";
import { TargetHostContext } from "../../lib/targetHost";
import { sidebarOf, useApp } from "../../store";
import { AssistantSettings } from "./AssistantForm";
import { AuditList } from "./AuditList";
import { AssistantBrowserIdentities } from "../../components/AssistantBrowserIdentities";
import { CreationPolicyCard } from "./CreationPolicyCard";
import { ProjectRolesPolicyCard } from "./ProjectRolesPolicyCard";
import { ParityCard } from "./ParityCard";
import { GrantsCard } from "./GrantsCard";
import { QuotaScopeCard } from "./QuotaScopeCard";
import { ContactsCard } from "./ContactsCard";
import { Section, SubPageRow } from "../../components/settings/Form";
import { ShellSection } from "../../components/settings/SettingsShell";
import { RuntimeCard } from "./RuntimeCard";
import { ScopeAndRoles } from "./ScopeAndRoles";
import { TodaySettingsCard } from "./TodaySettings";
import { MemoryTab } from "./MemoryTab";
import { TemplatesCard } from "./TemplatesCard";
import { OwnSchedulesCard } from "./OwnSchedulesCard";
import { usePaTick, type PaHost, type PaRow } from "./paHooks";
import { PA_PARITY_FEATURE, PA_PROFILE_ACCESS_ALL_FEATURE } from "../../../../shared/personalAssistants";
import type { DetailTab, TemplateFocus } from "./detailTabs";

export function AssistantDetail({ row, hosts, refreshKey, tab, onTab, focus = null }: { row: PaRow; hosts: readonly PaHost[]; refreshKey: unknown; tab: DetailTab; onTab(tab: DetailTab): void; /** A 定期任务 to show first (an owner notice). */ focus?: TemplateFocus | null }) {
  const { t } = useI18n();
  const { hostId, assistant: a, view } = row;
  const host = hosts.find((h) => h.hostId === hostId);
  const readOnly = !host?.online;
  const fromList = !!view?.fromList;
  useEffect(() => {
    if (fromList && host?.online) void ensureDetail(hostId, a.id).catch(() => {});
  }, [fromList, host?.online, hostId, a.id]);
  const historyTick = usePaTick(hostId, a.id, "audit");
  // Its agent as the host lists it (avatar, display name); null while provisioning or when the session is gone.
  const session = useApp((s) => (a.sessionId ? sidebarOf(s, hostId)?.active.find((x) => x.cutexSessionId === a.sessionId) ?? null : null));
  // A 定期任务's request link: the surface's 请求 tab.
  const openRequest = () => onTab("requests");
  if (!view) return <div className="text-ui/[inherit] text-subtle" role="status">{t("personal-assistants.rail.loading")}</div>;
  return tab === "templates" ? (
    // 定期任务 (owner 2026-12-02): the tasks that wake the assistant itself, then its coordination requests to Directors.
    <>
      <ShellSection id="own-schedules" label={t("personal-assistants.nav.ownSchedules")}><OwnSchedulesCard hostId={hostId} assistant={a} readOnly={readOnly} /></ShellSection>
      <ShellSection id="director-requests" label={t("personal-assistants.nav.directorRequests")}><TemplatesCard hostId={hostId} assistant={a} host={host} readOnly={readOnly} onOpenRequest={openRequest} focus={focus} /></ShellSection>
    </>
  ) : tab === "notes" ? (
    <MemoryTab hostId={hostId} assistant={a} host={host} readOnly={readOnly} />
  ) : tab === "settings" ? (
    <>
      <TargetHostContext value={hostId}>
        <ShellSection id="basics" label={t("personal-assistants.nav.basics")}><AssistantSettings hostId={hostId} view={view} hosts={hosts} readOnly={readOnly} /></ShellSection>
        <ShellSection id="runtime" label={t("personal-assistants.runtime.title")}><RuntimeCard hostId={hostId} view={view} readOnly={readOnly} session={session} /></ShellSection>
        <ShellSection id="today" label={t("personal-assistants.todayView.title")}><TodaySettingsCard hostId={hostId} view={view} host={host} readOnly={readOnly} /></ShellSection>
      </TargetHostContext>
      <ShellSection id="creation" label={t("personal-assistants.creationPolicy.title")}><CreationPolicyCard hostId={hostId} view={view} host={host} readOnly={readOnly} /></ShellSection>
      <ShellSection id="project-roles" label={t("personal-assistants.projectRoles.title")}><ProjectRolesPolicyCard hostId={hostId} view={view} readOnly={readOnly} /></ShellSection>
      <ShellSection id="assistant-operations" label={t("personal-assistants.parity.title")}>
        <TargetHostContext value={hostId}>
          <ParityCard key={JSON.stringify([hostId, a.id])} hostId={hostId} assistant={view.assistant} supported={host?.featureSet?.has(PA_PARITY_FEATURE)} readOnly={readOnly} />
        </TargetHostContext>
      </ShellSection>
      {/* Module cards (assistant.settingsCard, contract 1.36 §33), e.g. 聊天气泡. */}
      <AssistantModuleCards hostId={hostId} assistantId={a.id} sessionId={a.sessionId} name={a.config.name} readOnly={readOnly} />
      {/* 联络 is set in its own tab (owner 2026-12-02: one place); this row opens it. */}
      <ShellSection id="contacts" label={t("personal-assistants.tab.contacts")}>
        <Section title={t("personal-assistants.tab.contacts")} info={t("personal-assistants.contacts.info")}>
          <SubPageRow title={t("personal-assistants.contacts.open")} onOpen={() => onTab("contacts")} />
        </Section>
      </ShellSection>
    </>
  ) : tab === "grants" ? (
    <>
      <ShellSection id="grants" label={t("personal-assistants.tab.grants")}><GrantsCard hostId={hostId} hostLabel={host?.label ?? hostId} view={view} readOnly={readOnly} /></ShellSection>
      <ShellSection id="projects" label={t("personal-assistants.nav.projects")}><ScopeAndRoles hostId={hostId} view={view} hosts={hosts} readOnly={readOnly} /></ShellSection>
      <ShellSection id="browser" label={t("paBrowser.title")}><AssistantBrowserIdentities hostId={hostId} assistantId={a.id} readOnly={readOnly} /></ShellSection>
      {host?.featureSet?.has(PA_PROFILE_ACCESS_ALL_FEATURE) && <ShellSection id="quota" label={t("personal-assistants.quotaScope.title")}><QuotaScopeCard hostId={hostId} view={view} host={host} readOnly={readOnly} /></ShellSection>}
    </>
  ) : tab === "contacts" ? (
    <ContactsCard hostId={hostId} host={host} hosts={hosts} assistant={a} readOnly={readOnly} />
  ) : tab === "history" ? (
    <AuditList hostId={hostId} assistantId={a.id} host={host} self={{ sessionId: a.sessionId, name: a.config.name }} refreshKey={`${String(refreshKey)}\n${historyTick}`} />
  ) : null;
}

/** The modules' cards on the 设置 tab (assistant.settingsCard, §33), by order, each under its own title. */
function AssistantModuleCards(props: AssistantCardProps) {
  const { t } = useI18n();
  const items = [...useSlot("assistant.settingsCard")].sort((x, y) => x.item.order - y.item.order);
  return (
    <>
      {items.map(({ item }) => (
        <ShellSection key={item.id} id={`module-${item.id}`} label={t(item.titleKey)}>
          <Section title={t(item.titleKey)} info={item.infoKey ? t(item.infoKey) : undefined}>
            <item.Body {...props} />
          </Section>
        </ShellSection>
      ))}
    </>
  );
}
