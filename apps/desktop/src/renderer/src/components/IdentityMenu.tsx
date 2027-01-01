// Sidebar bottom left: who you are on the focus host — `[avatar] name` (+ 只读 / 等主人分配 when this
// connection cannot do everything a user can; lib/identity roleWords) — and a menu: 设置, 用量 ▸, 语言 ▸, 外观 ▸, 帮助与文档, 检查更新, 打开日志文件夹, 退出 Cutex.
// Name / picture are 「你」 (lib/identityPrefs, Settings → 用户), published to hosts with cutex
// `users-self-profile`; without a local one, what the host has for you (`/v2/capabilities` `user`:
// displayName / avatar, set from another desktop of yours; on an older host a member's cutex name);
// the initials' color is the cutex user color where it can be read (the owner: `/v2/users`), else a
// neutral grey. Narrow sidebar: the avatar only (tooltip).
import { showFolderResult } from "../lib/openFolder";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { api, bridge } from "../bridge";
import { useI18n, type MessageKey } from "../i18n";
import { openMenuAbove, openMenuFrom, useMenuOwner, type MenuEntry } from "../lib/contextMenu";
import { identityInitials } from "../lib/identity";
import { useIdentity, useShellInfo, type Identity } from "../lib/identityView";
import { LANGUAGES, isTraditionalLocale, traditionalRegionOf, traditionalLocale } from "../lib/languages";
import { applyTheme, loadTheme, type ThemePref } from "../lib/theme";
import { updateButtonVisible, useUpdateStatus } from "../lib/update";
import { openSettingsFromNav } from "../lib/openSettings";
import { prepareUsage } from "../lib/usagePreparation";
import { useApp } from "../store";
import { Avatar } from "./Avatar";
import { HostMark } from "./HostMark";
import type { HostLook } from "../lib/hostScope";
import { setHostConnected, useHostScope } from "../lib/useHostScope";
import { hostUnreachable, unreachableDot } from "../lib/hostReach";
import { UsageFlyout } from "./UsageFlyout";
import { bindingLabel } from "../lib/keybindings";
import { useOwnerDocument } from "../lib/ownerContext";
import { useSlot } from "../modules/react";

const MENU_OWNER = "identity";

/** The identity menu with the unreachable hosts' rows under its header (who you are stays first). */
function withHosts(entries: MenuEntry[], hosts: MenuEntry[]): MenuEntry[] {
  return hosts.length ? [...entries.slice(0, 2), ...hosts, ...entries.slice(2)] : entries;
}

/** The switcher's rows for unreachable hosts: each 「name  连不上 · 重连」 (未连接 · 连接 when switched off), then 主机设置. */
function hostEntries(t: ReturnType<typeof useI18n>["t"], hosts: readonly HostLook[]): MenuEntry[] {
  if (!hosts.length) return [];
  return [
    ...hosts.map((h): MenuEntry => ({
      label: `${h.label} · ${t(h.connected ? "sidebar.hostOffline" : "sidebar.hostDisconnected")}`,
      labelNode: (
        <span className="flex min-w-0 items-center gap-1.5" data-host-unreachable={h.id}>
          <HostMark host={h} className="min-w-0 shrink" />
          <span className="shrink-0 text-xs text-subtle">{t(h.connected ? "sidebar.hostOffline" : "sidebar.hostDisconnected")}</span>
        </span>
      ),
      hint: t(h.connected ? "sidebar.hostReconnect" : "sidebar.hostConnect"),
      onSelect: () => void (h.connected ? api.reconnectHost(h.id).catch(() => {}) : setHostConnected(h.id, true)),
    })),
    { label: t("identity.hostSettings"), icon: <Icon name="service" />, onSelect: () => useApp.getState().openSettings("hosts") },
    "separator",
  ];
}
function IdentityAvatar({ identity, size }: { identity: Identity; size: number }) {
  return <Avatar name={identity.name} initial={identityInitials(identity.name)} color={identity.color} picture={identity.picture} size={size} />;
}

/** The identity menu's entries, shared by the sidebar footer button and the title-bar chip (the theme is read when it opens). */
function identityEntries({ t, locale, setLocale, identity, connected, shell, update, moduleRows }: {
  t: ReturnType<typeof useI18n>["t"]; locale: ReturnType<typeof useI18n>["locale"]; setLocale: ReturnType<typeof useI18n>["setLocale"];
  identity: Identity; connected: boolean; shell: ReturnType<typeof useShellInfo>; update: ReturnType<typeof useUpdateStatus>;
  /** `identity.menu` (§29): modules' rows, read as the menu opens. */
  moduleRows: readonly { entries(): MenuEntry[] }[];
}): MenuEntry[] {
  const theme = loadTheme();
  const role = t(identity.words.line);
  const title = identity.role === "owner" ? identity.name : `${identity.name} · ${role}`;
  const checked = (on: boolean) => (on ? <Icon name="checked" /> : null);
  const build = update?.current?.commit ? [update.current.commit.slice(0, 7), update.channel].filter(Boolean).join(" · ") : update?.channel;
  const checking = update?.state === "checking";
  const updateUsable = !!update && (update.state !== "unsupported" || update.retryable === true);
  return [
    {
      // The header itself opens 设置 → 你 (你的名字和头像), instead of a separate menu item.
      label: title,
      title: t("identity.edit"),
      // 待确认: what it means, as the row's ⓘ (040 §2 menu notes; was a native title on the role line).
      info: identity.role === "pending" ? t("identity.pendingHint") : undefined,
      labelNode: (
        <div className="flex min-w-0 items-center gap-2.5">
          <IdentityAvatar identity={identity} size={32} />
          <div className="min-w-0">
            <div className="truncate text-ui font-medium">{identity.name}</div>
            <div className="truncate text-xs text-subtle">
              {role}
            </div>
          </div>
        </div>
      ),
      onSelect: () => useApp.getState().openSettings("me"),
    },
    "separator",
    { label: t("sidebar.settings"), icon: <Icon name="settings" />, hint: bindingLabel("settings"), onSelect: openSettingsFromNav },
    // Profiles and their quota are the host owner's.
    connected && identity.role === "owner" && { label: t("identity.usage"), icon: <Icon name="usage" />, flyout: <UsageFlyout />, onSelect() {} },
    {
      label: t("identity.language"),
      icon: <Icon name="language" />,
      hint: LANGUAGES.find((l) => l.value === (isTraditionalLocale(locale) ? "zh-Hant-CN" : locale))?.label,
      submenu: LANGUAGES.map((l) => l.value === "zh-Hant-CN" ? {
        label: l.label,
        icon: checked(isTraditionalLocale(locale)),
        submenu: (["CN", "HK", "MO", "TW"] as const).map((region) => ({ label: t(`shell.language.traditional.${region}` as MessageKey), icon: checked(traditionalRegionOf(locale) === region), onSelect: () => setLocale(traditionalLocale(region)) })),
        onSelect() {},
      } : { label: l.label, icon: checked(l.value === locale), onSelect: () => setLocale(l.value) }),
      onSelect() {},
    },
    {
      label: t("shell.appearance"),
      icon: <Icon name="appearance" />,
      submenu: (["light", "dark", "system"] as ThemePref[]).map((v) => ({ label: t(`shell.theme.${v}` as MessageKey), icon: checked(v === theme), onSelect: () => applyTheme(v) })),
      onSelect() {},
    },
    ...moduleRows.flatMap((row) => {
      try {
        return row.entries();
      } catch {
        return [];
      }
    }),
    "separator",
    shell?.quickstart && { label: t("identity.help"), icon: <Icon name="toolNotebook" />, onSelect: () => void bridge.shell?.openQuickstart?.() },
    bridge.update && {
      label: checking ? t("identity.checking") : t("identity.checkUpdate"),
      icon: <Icon name="refresh" />,
      hint: build ?? undefined,
      disabled: !updateUsable || checking,
      title: update?.state === "unsupported" ? (update.reason ?? undefined) : undefined,
      onSelect: () => void bridge.update?.check(),
    },
    bridge.shell && { label: t("identity.openLogs"), icon: <Icon name="folderOpen" />, onSelect: () => showFolderResult(bridge.shell?.openLogs()) },
    "separator",
    bridge.shell?.quit && { label: t("identity.quit"), icon: <Icon name="toolPlanExit" />, onSelect: () => void bridge.shell?.quit?.() },
  ];
}

export function IdentityButton() {
  const doc = useOwnerDocument();
  const { t, locale, setLocale } = useI18n();
  const identity = useIdentity();
  const connected = useApp((s) => s.daemon.kind === "connected");
  const shell = useShellInfo();
  const update = useUpdateStatus();
  const ref = useRef<HTMLButtonElement>(null);
  const open = useMenuOwner() === MENU_OWNER;
  // Back on the button when the menu closes with nothing else focused (Esc, a keyboard pick).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open && (doc.activeElement === doc.body || doc.activeElement === null)) ref.current?.focus();
    wasOpen.current = open;
  }, [open, doc]);

  const role = t(identity.words.line);
  const suffix = identity.words.suffix ? t(identity.words.suffix) : null;
  const title = identity.role === "owner" ? identity.name : `${identity.name} · ${role}`;

  const moduleRows = useSlot("identity.menu").map((e) => e.item);
  // Hosts of the view that cannot be reached: their 连不上 · 重连 lives here, not in the 花名册 (owner 2026-11-17).
  const unreachable = useHostScope().hostsInScope.filter(hostUnreachable);
  const entries = () => withHosts(identityEntries({ t, locale, setLocale, identity, connected, shell, update, moduleRows }), hostEntries(t, unreachable));
  // Red: a host that should be connected is not; grey: only hosts switched off (⏻).
  const tone = unreachableDot(unreachable);
  const dot = tone === null ? null : tone === "danger" ? "bg-danger" : "bg-subtle";

  return (
    <button
      ref={ref}
      data-tip={title}
      aria-label={[`${t("identity.menu")}: ${title}`, dot && t("identity.hostsUnreachable")].filter(Boolean).join(" · ")}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={(e) => {
        // 用量 ▸ paints from the cached profile list: start (or join) its refresh before the hover.
        if (connected && identity.role === "owner") {
          const host = useApp.getState().hosts?.active ?? "local";
          void prepareUsage(host).catch(() => {});
        }
        const footer = e.currentTarget.closest("footer");
        openMenuAbove(e.currentTarget, entries(), { owner: MENU_OWNER, minWidth: Math.max(224, footer ? footer.getBoundingClientRect().width - 16 : 0) });
      }}
      className={`[app-region:no-drag] press relative flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/50 group-data-[tight]/footer:flex-none ${open ? "bg-surface-2" : ""}`}
    >
      <IdentityAvatar identity={identity} size={20} />
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5 group-data-[tight]/footer:hidden">
        <span className="min-w-0 truncate text-ui/[inherit] text-foreground">{identity.name}</span>
        {suffix && <span className="shrink-0 text-caption/[inherit] text-subtle">{suffix}</span>}
      </span>
      <Icon name="expandAll" size="xs" className="shrink-0 text-subtle group-data-[tight]/footer:hidden" />
      {dot && <span data-host-unreachable-dot="" role="img" aria-label={t("identity.hostsUnreachable")} className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${dot}`} />}
    </button>
  );
}

/**
 * The title bar's far-right identity chip while the sidebar is hidden (owner 2026-10-28, folded sidebar ④):
 * the account avatar, the update hint as its dot (red for a failed update), and the same menu as the sidebar
 * footer's identity button (设置, 用量, 语言, 外观, 检查更新…).
 */
export function IdentityChip() {
  const { t, locale, setLocale } = useI18n();
  const identity = useIdentity();
  const connected = useApp((s) => s.daemon.kind === "connected");
  const shell = useShellInfo();
  const update = useUpdateStatus();
  const open = useMenuOwner() === MENU_OWNER;
  const title = identity.role === "owner" ? identity.name : `${identity.name} · ${t(identity.words.line)}`;
  const hint = update && updateButtonVisible(update);
  const moduleRows = useSlot("identity.menu").map((e) => e.item);
  const unreachable = useHostScope().hostsInScope.filter(hostUnreachable);
  return (
    <button
      data-titlebar-identity=""
      data-tip={title}
      aria-label={`${t("identity.menu")}: ${title}`}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={(e) => {
        if (connected && identity.role === "owner") {
          const host = useApp.getState().hosts?.active ?? "local";
          void prepareUsage(host).catch(() => {});
        }
        openMenuFrom(e.currentTarget, withHosts(identityEntries({ t, locale, setLocale, identity, connected, shell, update, moduleRows }), hostEntries(t, unreachable)), { owner: MENU_OWNER });
      }}
      className={`[app-region:no-drag] press-avatar relative ml-0.5 flex shrink-0 items-center rounded-full p-0.5 hover:bg-surface-2 ${open ? "bg-surface-2" : ""}`}
    >
      <IdentityAvatar identity={identity} size={20} />
      {hint && <span aria-hidden className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-[var(--win)] ${update!.state === "error" ? "bg-danger" : "bg-accent"}`} />}
      {unreachable.length > 0 && <span data-host-unreachable-dot="" role="img" aria-label={t("identity.hostsUnreachable")} className={`absolute -top-0.5 -right-0.5 size-1.5 rounded-full ${unreachableDot(unreachable) === "danger" ? "bg-danger" : "bg-subtle"}`} />}
    </button>
  );
}
