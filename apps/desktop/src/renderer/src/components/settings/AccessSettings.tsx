// One host's page (page "access", 混合设置; owner 2026-11-07: one 主机 entry, the list is page "hosts"): the host
// picked in Settings, named by the heading.
// - 这台电脑如何连接 (本机): the full host row (ConnectionSettings HostConnectionSection). Outside the host
//   frame: it works while the host is offline (that is when you connect / re-pair it).
// - The host's users and devices: other modules' `settings.section` items on page "access" (users,
//   remote-access). With full control only; otherwise your own user there (components/settings/MeOnHost).
// - 高级 (主机信息, 你的权限, listen / CORS, 诊断) is a sub-page; 跨主机 is on 协作 (one row here leads there);
//   全部设备 too. Owner and permissions are kept apart.
// - 新项目位置: where new projects go on the host (ProjectRootSection).
import { HeavyReadSection } from "./HeavyReadSection";
import { ProjectRootSection } from "./ProjectRootSection";
import type { ReactNode } from "react";
import { useApp } from "../../store";
import { openCrossHost } from "../../lib/peerLinksNav";
import { useSlot } from "../../modules/react";
import { useI18n } from "../../i18n";
import { useHostAccess } from "../../lib/hostAccess";
import { useHostOwnership } from "../../lib/hostOwnership";
import { useSettingsTarget } from "../../lib/settingsHost";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { useHostScope } from "../../lib/useHostScope";
import { SettingsSections } from "../../modules/Outlet";
import { SettingsHostFrame } from "../SettingsHostFrame";
import { Diagnostics, HostConnectionSection, ownerName } from "./ConnectionSettings";
import { Banner, EmptyState, Section, SubPageRow } from "./Form";
import { HostInfoSection, HostRightsSection } from "./HostSections";
import { MeHereSection, OwnDevicesSection } from "./MeOnHost";
import { OwnerDevicesBanner } from "./OwnerDevices";

/** Host cards that read through the host's API: on the Settings host (offline frame), each tagged. */
function HostCards({ hostId, children }: { hostId: string; children: ReactNode }) {
  const target = useSettingsTarget();
  // The page header's host switcher names (and picks) the host these cards show.
  return (
    <SettingsHostFrame key={hostId} target={target}>
      {children}
    </SettingsHostFrame>
  );
}

/** With full control there: manage it; otherwise one card saying who does. */
function ManagedBy({ hostId, what }: { hostId: string; what: "hosts" | "users" }) {
  const { t } = useI18n();
  const o = useHostOwnership(hostId);
  const access = useHostAccess(hostId);
  const host = useHostScope().host(hostId)?.label ?? hostId;
  const owner = ownerName(o.owner, t("host.own.ownerFallback"));
  return (
    <Section title={t(what === "hosts" ? "shell.access.peersTitle" : "shell.users.title")}>
      <EmptyState>{access.pending ? t("users.access.pendingSettings", { host }) : t(what === "hosts" ? "shell.access.managedBy" : "shell.users.managedBy", { owner })}</EmptyState>
    </Section>
  );
}

const ADVANCED_SECTIONS = ["remote-access.listen", "remote-access.cors"];
const ALL_DEVICES_SECTIONS = ["users.allDevices"];
// 用户 in full (long lists batch 2): its own sub-page; the card on the page shows five.
const ALL_USERS_SECTIONS = ["users.all"];
const NOT_ON_THE_PAGE = [...ADVANCED_SECTIONS, ...ALL_DEVICES_SECTIONS, ...ALL_USERS_SECTIONS];

export function AccessPage() {
  const { t } = useI18n();
  // Old links and settings search scroll to a card.
  useScrollToSettingsAnchor();
  const openSettings = useApp((s) => s.openSettings);
  const target = useSettingsTarget();
  const hostId = target.hostId;
  const access = useHostAccess(hostId);
  const o = useHostOwnership(hostId);
  const host = useHostScope().host(hostId)?.label ?? hostId;
  const peers = useSlot("settings.section").some((e) => e.item.id === "peers.crossHost" && e.mode === "show");
  return (
    <>
      <HostConnectionSection hostId={hostId} />
      <HostCards hostId={hostId}>
        {/* New owner devices (full control): announced on top until acknowledged. */}
        <OwnerDevicesBanner hostId={hostId} />
        {access.isOwner ? (
          <>
            {o.ownerRightsOnly && <Banner tone="info" className="mb-6">{t("shell.users.notOwner", { host, owner: ownerName(o.owner, t("host.own.ownerFallback")) })}</Banner>}
            <SettingsSections page="access" except={NOT_ON_THE_PAGE} />
          </>
        ) : (
          <>
            <ManagedBy hostId={hostId} what="users" />
            <MeHereSection hostId={hostId} />
            {!access.pending && <OwnDevicesSection hostId={hostId} />}
          </>
        )}
        {/* 新项目位置 (owner 2026-12-06): owner-editable, read-only for others; hidden without project-workspace-root. */}
        <ProjectRootSection hostId={hostId} />
      </HostCards>
      <Section>
        {/* 跨主机 is on 协作 (owner 2026-12-16): one row here leads there, on this host. */}
        {access.isOwner && peers && <SubPageRow title={t("shell.access.crossHost")} summary={t("shell.access.crossHostSummary")} onOpen={() => openCrossHost(hostId)} />}
        <SubPageRow title={t("shell.access.sub.advanced")} summary={t("shell.access.sub.advancedSummary")} onOpen={() => openSettings("access", { sub: "advanced" })} />
      </Section>
    </>
  );
}

/** 高级: whose host it is and what you can do there, its listen addresses and origins, diagnostics. */
export function AdvancedSubPage() {
  useScrollToSettingsAnchor();
  const hostId = useSettingsTarget().hostId;
  const access = useHostAccess(hostId);
  return (
    <>
      <HostInfoSection hostId={hostId} />
      <HostRightsSection hostId={hostId} />
      <HostCards hostId={hostId}>
        {access.isOwner && <SettingsSections page="access" only={ADVANCED_SECTIONS} />}
        <HeavyReadSection hostId={hostId} />
        <Diagnostics />
      </HostCards>
    </>
  );
}

/** 全部设备: every device of the host, with the user filter. */
export function UsersSubPage() {
  const hostId = useSettingsTarget().hostId;
  return <HostCards hostId={hostId}><SettingsSections page="access" only={ALL_USERS_SECTIONS} /></HostCards>;
}

export function DevicesSubPage() {
  const hostId = useSettingsTarget().hostId;
  return <HostCards hostId={hostId}><SettingsSections page="access" only={ALL_DEVICES_SECTIONS} /></HostCards>;
}
