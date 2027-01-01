// Core shell: the settings pages of this machine (应用组 except 对话), 运行时 and the 系统 group (模块,
// 键盘快捷键, 关于); step 3: Settings itself as the `shell.settings` page (Aside = its nav) and the
// sidebar footer ⚙ 设置. v1.2: the "bar" status surface; 状态 keeps the generic placement table (the
// capsule's own geometry is a section of the `status-capsule` module on the same page).
import { Blocks, Cpu, Info, Keyboard, Monitor, PanelBottom, PanelLeft, PanelRight, Palette, Settings as SettingsIcon, ShieldCheck, SlidersHorizontal, SquareStack, UserRound } from "lucide-react";
import { Settings, SettingsNav } from "../../components/Settings";
import { ICONS } from "@cutex-desktop/ui-icons";
import { openSideColumn } from "../../lib/sideActions";
import { useOutdatedAgentCount } from "../../lib/runtimePackagesView";
import { defineModule } from "../slots";
import { getUiPrefs, setUiPref } from "../../lib/prefs";
import { AVATAR_SUB, AVATAR_SUB_ANCHORS, HEADWEAR_SUB, HEADWEAR_SUB_ANCHORS } from "../../lib/portraitSettingsNav";
import { ABOUT_SEARCH, APPEARANCE_SEARCH, GENERAL_SEARCH, SHORTCUTS_SEARCH, SIDEBAR_SEARCH, SIDES_SEARCH, COMPOSER_SEARCH, ME_SEARCH, ACCESS_SEARCH } from "./settingsSearch";
import { toggleSettingsFromNav, useSettingsBadge, useSettingsShelfOpen, useSettingsTitle } from "./settingsNav";
import { lazyPage } from "../../lib/lazyPage";

// Loaded on first open (lib/lazyPage).
const QueueOrderSection = lazyPage(() => import("../../components/settings/AppSettings").then((m) => m.QueueOrderSection));
const ImageBusySection = lazyPage(() => import("../../components/settings/AppSettings").then((m) => m.ImageBusySection));
const ConversationWidthSection = lazyPage(() => import("../../components/WorkSurfaceSettings").then((m) => m.ConversationWidthSection));
const ComposerPage = lazyPage(() => import("../../components/settings/AppSettings").then((m) => m.ComposerPage));
const GutterSection = lazyPage(() => import("../../components/settings/SidesSettings").then((m) => m.GutterSection));
const OnlineDesktopsSubPage = lazyPage(() => import("../../components/settings/OnlineDesktops").then((m) => m.OnlineDesktopsSubPage));
const MyDevicesSubPage = lazyPage(() => import("../../components/settings/MyDevices").then((m) => m.MyDevicesSubPage));
const SidesDefaultsSubPage = lazyPage(() => import("../../components/settings/SidesSettings").then((m) => m.SidesDefaultsSubPage));
const ShelfOnlySection = lazyPage(() => import("../../components/settings/PanelPages").then((m) => m.ShelfOnlySection));
const QuickNavPage = lazyPage(() => import("../../components/settings/QuickNavPage").then((m) => m.QuickNavPage));
const GeneralPage = lazyPage(() => import("../../components/settings/AppSettings").then((m) => m.GeneralPage));
const AppearancePage = lazyPage(() => import("../../components/settings/AppearanceSettings").then((m) => m.AppearancePage));
const AvatarSubPage = lazyPage(() => import("../../components/settings/AvatarSubPage").then((m) => m.AvatarSubPage));
const HeadwearSubPage = lazyPage(() => import("../../components/settings/AvatarSubPage").then((m) => m.HeadwearSubPage));
const SidebarPage = lazyPage(() => import("../../components/settings/AppSettings").then((m) => m.SidebarPage));
const SidesPage = lazyPage(() => import("../../components/settings/SidesSettings").then((m) => m.SidesPage));
const TrayPage = lazyPage(() => import("../../components/settings/PanelPages").then((m) => m.TrayPage));
const DesktopPage = lazyPage(() => import("../../components/settings/PanelPages").then((m) => m.DesktopPage));
const MePage = lazyPage(() => import("../../components/settings/MeSettings").then((m) => m.MePage));
const MeAccessSubPage = lazyPage(() => import("../../components/settings/MeSettings").then((m) => m.AccessSubPage));
const OwnDevicesSubPage = lazyPage(() => import("../../components/settings/MeOnHost").then((m) => m.OwnDevicesSubPage));
const PairedSubPage = lazyPage(() => import("../../components/settings/RemoteAccess").then((m) => m.PairedSubPage));
const UsersAllSubPage = lazyPage(() => import("../../components/settings/AccessSettings").then((m) => m.UsersSubPage));
const AccessPage = lazyPage(() => import("../../components/settings/AccessSettings").then((m) => m.AccessPage));
const AdvancedSubPage = lazyPage(() => import("../../components/settings/AccessSettings").then((m) => m.AdvancedSubPage));
const DevicesSubPage = lazyPage(() => import("../../components/settings/AccessSettings").then((m) => m.DevicesSubPage));
const RuntimePage = lazyPage(() => import("./RuntimePage").then((m) => m.RuntimePage));
const ModulesPage = lazyPage(() => import("./ModulesPage").then((m) => m.ModulesPage));
const ShortcutsPage = lazyPage(() => import("../../components/settings/AppSettings").then((m) => m.ShortcutsPage));
const AboutPage = lazyPage(() => import("../../components/settings/AppSettings").then((m) => m.AboutPage));

/** 通用 (更新与诊断): a desktop update. */
/** 智能体程序 (page `runtime`): agents on an old runtime package. */
function useRuntimeBadge() {
  return useOutdatedAgentCount() > 0 ? { dot: true } : null;
}

export default defineModule({
  id: "shell",
  titleKey: "shell.title",
  descriptionKey: "shell.description",
  required: true,
  contributes: {
    // v1.2: the status row above the input is the "bar" status surface (core; the items' Bars draw it).
    "conversation.statusSurface": [{ id: "shell.statusBar", surface: "bar", intents: ["view", "edit"] }],
    "nav.primary": [{ id: "shell.settings", area: "footer", order: 100, icon: SettingsIcon, titleKey: "sidebar.settings", target: { run: toggleSettingsFromNav }, useActive: useSettingsShelfOpen, useBadge: useSettingsBadge }],
    "main.page": [{ id: "shell.settings", Page: Settings, Aside: SettingsNav, useTitle: useSettingsTitle }],
    // 在主界面调整 (renderer-internal): the region goes into edit state while the Settings Shelf shows its
    // page beside it (owner 2026-10-21; before: a compact panel with the same cards).
    "customize.region": [
      // The panel adjusts the full sidebar: the avatar rail expands for it.
      { id: "shell.sidebar", region: "sidebar", titleKey: "customize.sidebar.title", settingsPage: "sidebar", side: "right", reveal: () => getUiPrefs().sidebarRail && setUiPref("sidebarRail", false) },
      { id: "shell.composer", region: "composer", titleKey: "customize.composer.title", settingsPage: "conversation", side: "above" },
      { id: "shell.sides", region: "sides", titleKey: "customize.sides.title", settingsPage: "sides", side: "left", reveal: openSideColumn },
    ],
    // 排队顺序 sits on 协作 next to 消息投递 (agent-bus, 350): a host rule about the order messages reach agents.
    "settings.section": [
      { id: "shell.queueOrder", page: "collab", order: 360, titleKey: "queue.orderSection", keywords: ["queue.ownerMayPassAsks"], Section: QueueOrderSection },
      // 运行中的图片消息 (image-input-steering, r264): a host rule for busy sends with images, after 排队顺序.
      { id: "shell.imageBusy", page: "collab", order: 365, titleKey: "queue.imageBusy.section", keywords: ["queue.imageBusy", "queue.imageBusy.steer"], Section: ImageBusySection },
      // 会话 (design 006 v1, 「合面板」): its width (was 外观), the input area (was its own page 输入区, alias
      // `composer`), the margins (was 右侧栏与留白) and one line on 只看 Shelf; side chat (400 / 410) follows.
      { id: "shell.convWidth", page: "conversation", order: 100, titleKey: "settings.panel.convWidth", keywords: ["workSurface.single", "appearance.readingWidth", "workspace.sideBySide", "workspace.threeColumns"], Section: ConversationWidthSection },
      { id: "shell.composer", page: "conversation", order: 200, titleKey: "shell.composer", ...COMPOSER_SEARCH, Section: ComposerPage },
      { id: "shell.gutter", page: "conversation", order: 300, titleKey: "shell.sides.gutter", keywords: ["shell.sides.quickBarPlace", "shell.sides.gutterDocked", "shell.sides.gutterDockWidth"], Section: GutterSection },
      { id: "shell.shelfOnly", page: "conversation", order: 500, titleKey: "settings.panel.shelfOnly", keywords: ["settings.panel.shelfOnlyHint"], Section: ShelfOnlySection },
    ],
    "settings.page": [
      // 快捷导航 (owner 2026-12-28): on top of the nav and what ⚙ opens (lib/openSettings); the list is lib/settingsIntents.
      { id: "shell.quicknav", page: "quicknav", group: "app", order: 10, icon: ICONS.quickNav, titleKey: "quickNav.title", source: null, hintKey: "quickNav.hint", Page: QuickNavPage },
      // 应用（本机）
      { id: "shell.general", page: "general", group: "app", order: 100, icon: SlidersHorizontal, titleKey: "shell.general", source: "local",  hintKey: "settings.pageHint.general", Page: GeneralPage, ...GENERAL_SEARCH },
      { id: "shell.appearance", page: "appearance", group: "app", order: 200, icon: Palette, titleKey: "shell.appearance", source: null, hintKey: "settings.pageHint.appearance", Page: AppearancePage, ...APPEARANCE_SEARCH,
        // 头像 and 头饰 (owner 2026-11-28): the avatar galleries on two sub-pages (lib/portraitSettingsNav); old anchors land there.
        subPages: {
          [AVATAR_SUB]: { titleKey: "avatarPage.title", hintKey: "avatarPage.hint", Page: AvatarSubPage, anchors: AVATAR_SUB_ANCHORS },
          [HEADWEAR_SUB]: { titleKey: "appearance.headwear", hintKey: "avatarPage.headwearHint", Page: HeadwearSubPage, anchors: HEADWEAR_SUB_ANCHORS },
        } },
      // By screen region, left to right (owner 2026-10-18): 左侧栏 · 对话 (conversation module, 300) · 输入区 · 状态 · 右侧栏与留白.
      { id: "shell.sidebar", page: "sidebar", group: "app", order: 250, icon: PanelLeft, titleKey: "settings.panel.sidebar", source: "local",  hintKey: "settings.pageHint.sidebar", Page: SidebarPage, ...SIDEBAR_SEARCH },
      { id: "shell.sides", page: "sides", group: "app", order: 450, icon: PanelRight, titleKey: "settings.panel.shelf", source: "local", hintKey: "settings.pageHint.sides", Page: SidesPage, ...SIDES_SEARCH,
        subPages: { defaults: { titleKey: "shell.sides.defaults", hintKey: "shell.sides.defaultsHint", Page: SidesDefaultsSubPage, anchors: ["defaults-all"] } } },
      // 面板 (design 006 v1): 托盘 and 桌面, whose rows were in 外观 → 窗口与卡片 (the nav shows the panel pages as their own group).
      { id: "shell.tray", page: "tray", group: "app", order: 460, icon: PanelBottom, titleKey: "settings.panel.tray", source: "local",  hintKey: "settings.pageHint.tray", Page: TrayPage, keywords: ["pane.tray.mode", "pane.tray.orb", "pane.tray.edge"] },
      { id: "shell.desktop", page: "desktop", group: "app", order: 470, icon: Monitor, titleKey: "settings.panel.desktop", source: "local",  hintKey: "settings.pageHint.desktop", Page: DesktopPage, keywords: ["workSurface.desk"] },
      // 连接 → 你 (local, every connection): 「你」 (name, picture, person identity) and the hosts you can
      // access with your role / permissions there (components/settings/MeSettings.tsx).
      { id: "shell.me", page: "me", group: "connection", order: 50, icon: UserRound, titleKey: "me.title", hintKey: "settings.pageHint.me", source: "local", Page: MePage, ...ME_SEARCH,
        // 我的设备 in full (long lists batch 1, docs/ui/long-list.md §0).
        subPages: { devices: { titleKey: "shell.me.devices.label", hintKey: "shell.me.devices.hint", Page: MyDevicesSubPage, anchors: ["my-devices-all"] },
          // 你在各主机上 in full (long lists batch 2, docs/ui/long-list.md §0): the card shows five hosts.
          access: { titleKey: "me.access.title", hintKey: "me.access.hint", Page: MeAccessSubPage, anchors: ["access-all"] } } },
      // One host's page (混合设置 on the Settings host; owner 2026-11-07): opened from 主机 (page "hosts"), no nav
      // row of its own. Its connection, devices and users; 高级 is a sub-page (跨机协作 moved to 协作 › 跨主机, 2026-12-16). 接入 / 用户 fold
      // into it (lib/settingsNav settingsTab). Anchors of the cards that moved stay valid (subPages).
      {
        id: "shell.access",
        page: "access",
        group: "connection",
        order: 200,
        icon: ShieldCheck,
        titleKey: "shell.access.title",
        source: null,
        hostPart: true,
        navParent: "hosts",
        hostTitle: true,
        backLink: { page: "hosts", labelKey: "shell.access.back" },
        hintKey: "settings.pageHint.access",
        subPages: {
          advanced: { titleKey: "shell.access.sub.advanced", hintKey: "shell.access.sub.advancedHint", Page: AdvancedSubPage, anchors: ["hostInfo", "hostRights", "diagnostics", "remote-access.listen", "remote-access.cors", "heavyRead"] },
          devices: { titleKey: "shell.access.sub.devices", Page: DevicesSubPage, anchors: ["users-all-devices"] },
          // 在线的桌面 in full (long lists batch 1): the card on the host page shows five.
          desktops: { titleKey: "remoteClose.list", hintKey: "remoteClose.listHint", Page: OnlineDesktopsSubPage, anchors: ["online-desktops-all"] },
          // Long lists batch 2 (docs/ui/long-list.md §0): a member's own devices in full; the card shows five.
          "own-devices": { titleKey: "users.own.title", hintKey: "users.own.hint", Page: OwnDevicesSubPage, anchors: ["users-own-devices-all"] },
          paired: { titleKey: "remote.pair.devices", hintKey: "remote.pair.hint", Page: PairedSubPage, anchors: ["remote-access.pairing-all"] },
          users: { titleKey: "users.list", hintKey: "users.pageHint", Page: UsersAllSubPage, anchors: ["users-all"] },
        },
        Page: AccessPage,
        ...ACCESS_SEARCH,
      },
      // Agent: its sections 升级 agent (runtime-packages), 已安装的运行时 (runtimes); versions are on 后端更新 (header link).
      { id: "shell.runtime", page: "runtime", group: "agents", order: 500, icon: Cpu, titleKey: "shell.runtime", hintKey: "settings.pageHint.runtime", keywords: ["shell.runtime.oldName"], source: "host", useBadge: useRuntimeBadge, Page: RuntimePage, headerLink: { page: "backend", labelKey: "shell.runtime.backendLink" } },
      // 系统
      { id: "shell.modules", page: "modules", group: "system", order: 100, icon: Blocks, titleKey: "modules.title", source: "local", hintKey: "settings.pageHint.modules", keywords: ["modules.previousTitle", "modules.setup.features"], Page: ModulesPage },
      { id: "shell.shortcuts", page: "shortcuts", group: "system", order: 200, icon: Keyboard, titleKey: "shell.shortcuts", source: "local", hintKey: "settings.pageHint.shortcuts", Page: ShortcutsPage, ...SHORTCUTS_SEARCH },
      { id: "shell.about", page: "about", group: "system", order: 300, icon: Info, titleKey: "shell.about", hintKey: "settings.pageHint.about", source: null, Page: AboutPage, ...ABOUT_SEARCH },
    ],
  },
});
