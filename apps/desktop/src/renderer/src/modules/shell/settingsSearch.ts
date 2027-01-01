// Settings search declarations of the shell's pages (SettingsPageItem.keywords / sections): the cards
// each page component renders (with id={settingsAnchorId(anchor)}) and the row labels inside them.
import type { MessageKey } from "../../i18n";
import { USERS_FEATURE } from "../../../../shared/users";
import { PAIRING_FEATURE } from "../../lib/remoteAccess";
import { SHORTCUT_GROUPS } from "../../lib/shortcuts";
import type { SettingsPageItem } from "../slots";

type Search = Pick<SettingsPageItem, "keywords" | "sections">;

export const GENERAL_SEARCH: Search = {
  sections: [
    { anchor: "language", titleKey: "shell.general.language", keywords: ["shell.language", "shell.dateFormat", "shell.numberFormat"] },
    { anchor: "terms", titleKey: "terms.title", keywords: ["terms.singular", "terms.plural", "terms.sidebarLabel", "terms.sidebarHidden"] },
    { anchor: "window", titleKey: "shell.general.window", keywords: ["shell.openAtLogin", "shell.openAtLogin.hidden", "shell.closeWindow", "shell.closeWindow.tray", "remoteClose.allow", "desk.setting"] },
    { anchor: "performance", titleKey: "shell.perf.title", keywords: ["shell.perf.mode", "shell.perf.save", "shell.perf.smooth", "shell.perf.keywords", "shell.keep.title", "shell.keep.custom", "shell.keep.budget", "shell.sides.keepMounted"] },
  ],
};

/** 你: 「你」 (name, picture, person identity) and 你能访问的主机. */
export const ME_SEARCH: Search = {
  keywords: ["identity.section", "identity.name", "identity.picture", "identity.person.fingerprint", "identity.person.useElsewhere", "me.access.title"],
  sections: [
    { anchor: "settings-sync", titleKey: "settingsSync.title", keywords: ["settingsSync.memoryHost", "settingsSync.previousHostName", "layoutMemory.hint"] },
    { anchor: "identity", titleKey: "identity.section", keywords: ["identity.name", "identity.picture", "identity.person.fingerprint", "identity.person.useElsewhere", "identity.person.copyKey", "identity.person.pasteKey", "identity.person.export", "identity.person.import"] },
    { anchor: "access", titleKey: "me.access.title", keywords: ["me.access.send", "me.access.readOnly", "me.access.allProjects", "me.access.role.pending", "me.access.device.root", "me.access.issue.remember"] },
    // 你 › 我的设备 (long lists batch 1): the card on 你 shows five; this sub-page holds them all.
    { anchor: "my-devices-all", titleKey: "shell.me.devices.label", keywords: ["shell.me.devices.hint", "users.revoke"] },
    // Sub-pages' full lists, each by its own name (review e86a1cf04 P2-5).
    { anchor: "access-all", titleKey: "me.access.allTitle", keywords: ["me.access.title", "me.access.hint"] },
  ],
};

/**
 * 访问管理: on a member's connection 你在这台主机上 and 你的设备 (MeOnHost); the owner's parts (人, 设备,
 * 别的主机, 接入方式) are the users / peers / remote-access modules' settings.section items.
 */
export const ACCESS_SEARCH: Search = {
  sections: [
    { anchor: "hostConnection", titleKey: "shell.access.connection", keywords: ["host.connect", "host.disconnect", "host.reconnect", "host.test", "host.edit", "host.repair", "host.color", "host.autoConnect", "host.remove"] },
    // A member's own user and devices (MeOnHost); the owner finds 已登录设备 in the users module's cards.
    { anchor: "users-me", titleKey: "users.me.title", keywords: ["me.access.role.pending", "me.access.device.root"] },
    { anchor: "users-own-devices", titleKey: "users.own.title", keywords: ["users.devices", "users.own.hint", "users.revoke"], access: "member" },
    { anchor: "users-own-devices-all", titleKey: "users.own.allTitle", keywords: ["users.own.title", "users.devices"], access: "member" },
    // 已配对的设备和客户端 in full (the remote-access card shows five), where the host pairs devices the old way: a host
    // with user management lists devices under 用户 and draws nothing here (review 5e8bb1fa5 P2-5).
    { anchor: "remote-access.pairing-all", titleKey: "remote.pair.allTitle", keywords: ["remote.pair.devices", "remote.pair.hint"], requires: { capabilities: [PAIRING_FEATURE] }, hiddenWith: { capabilities: [USERS_FEATURE] }, access: "owner" },
    { anchor: "projectRoot", titleKey: "shell.access.projectRoot.card", keywords: ["shell.access.projectRoot.label", "shell.access.projectRoot.change", "shell.access.projectRoot.searchTerms"], requires: { capabilities: ["project-workspace-root"] } },
    // 高级 (a sub-page).
    { anchor: "hostInfo", titleKey: "host.info.title", keywords: ["host.info.owner", "host.info.version", "host.info.system"] },
    { anchor: "hostRights", titleKey: "host.rights.title", keywords: ["host.own.role.rights", "host.own.role.member", "host.own.toMember", "host.rights.manageUsers"] },
    { anchor: "diagnostics", titleKey: "connection.diagnostics", keywords: ["host.daemonHostId", "connection.features"] },
  ],
};

export const APPEARANCE_SEARCH: Search = {
  sections: [
    { anchor: "colors", titleKey: "appearance.colors", keywords: ["shell.theme", "shell.theme.dark", "shell.theme.light", "appearance.lightPalette", "appearance.darkPalette", "appearance.accent", "appearance.accent.pink", "shell.contrast"] },
    { anchor: "icon-packs", titleKey: "iconPacks.title", keywords: ["iconPacks.mine", "iconPacks.drop"] },
    { anchor: "app-icon", titleKey: "appearance.appIcon", keywords: ["appearance.appIcon.style"] },
    {
      anchor: "fonts",
      titleKey: "appearance.fonts",
      keywords: ["appearance.uiFont", "appearance.cjkFont", "appearance.chatFont", "appearance.chatCjkFont", "appearance.chatFontSize", "appearance.monoFont", "appearance.monoFontSize", "appearance.monoCjkFont"],
    },
    { anchor: "layout", titleKey: "appearance.layout", keywords: ["appearance.zoom", "appearance.density", "appearance.projectIconStyle", "appearance.projectIconStyle.tint", "appearance.projectIconStyle.line", "appearance.nameGrouping", "appearance.nameReading"] },
    // 窗口与卡片 (design 006 v1: what stays here is the whole window's; the panels' rows are on their 面板 pages).
    { anchor: "work-surface", titleKey: "workSurface.title", keywords: ["workSurface.material", "workSurface.width", "workSurface.edge", /* 贴边显示's old name (窗格铺满时占满整个窗口) still finds it */ "workSurface.fill", "foretell.setting", "workSurface.dropPreview", "orientation.setting", "orientation.position", "orientation.split"] },
    { anchor: "portraits", titleKey: "avatarStyle.title", keywords: ["appearance.portraits", "appearance.portraits.selectAll", "appearance.portraits.replaceAll", "appearance.portraits.reassign", "info.avatar.packs", "avatarStyle.kind.portrait", "avatarStyle.kind.emoji", "avatarStyle.kind.letter", "avatarStyle.bulk.replaceAll", "avatarStyle.bulk.reassign"] },
    // 外观's 头像 card; portraits / headwear are on the 头像 / 头饰 sub-pages (lib/portraitSettingsNav): a result opens it at the card.
    { anchor: "avatar", titleKey: "avatarPage.title", keywords: ["avatarPage.styleRow", "settings.ia.avatars", "appearance.agentAvatar", "appearance.avatarTint", "appearance.headwear.operators", "appearance.headwear.seasonal", "avatarStyle.title", "portraitLib.title", "appearance.headwear"] },
    { anchor: "portrait-library", titleKey: "portraitLib.title", keywords: ["portraitLib.download", "portraitLib.check"] },
    { anchor: "portraits-bulk", titleKey: "avatarStyle.bulk.title", keywords: ["avatarStyle.bulk.replaceAll", "avatarStyle.bulk.reassign", "avatarStyle.bulk.repair"] },
    { anchor: "fontPack", titleKey: "appearance.fontPack", keywords: ["appearance.fontPack.import", "appearance.fonts"] },
    { anchor: "headwear", titleKey: "appearance.headwear", keywords: ["appearance.headwear.maid", "appearance.headwear.crown", "appearance.headwear.mianguan", "appearance.headwear.detective", "appearance.headwear.graduation", "appearance.headwear.chef", "appearance.headwear.wizard", "appearance.headwear.halo", "appearance.headwear.cat-ears", "appearance.headwear.headphones", "appearance.headwear.none"] },
  ],
};

export const SIDEBAR_SEARCH: Search = {
  sections: [
    { anchor: "projects", titleKey: "appearance.sidebar.projects", keywords: ["appearance.projectGrouping", "appearance.noOnlineProjects", "appearance.olderProjects", "appearance.sectionCollapsed", "appearance.projectOrderReset"] },
    { anchor: "agentRows", titleKey: "appearance.sidebar.agentRows", keywords: ["appearance.sidebarLayout", "appearance.runningAgents", "appearance.statusChips", "appearance.rowPreview"] },
    { anchor: "sidebarStyle", titleKey: "appearance.sidebar.style", keywords: ["appearance.projectSeparation", "appearance.systemRows", "appearance.systemRows.line", "appearance.systemRows.band", "appearance.sidebarBottom", "appearance.sidebarBottom.merged", "appearance.sidebarBottom.compact", "appearance.sidebarWidth"] },
  ],
};

export const SIDES_SEARCH: Search = {
  sections: [
    {
      anchor: "sides",
      titleKey: "shell.sides.rightPane",
      // Design 006 v1 Q5: 右栏布局 / 竖条里页按钮位置 / 右栏收起时 / 点击当前页图标 are gone (lib/prefs drops them).
      keywords: ["pane.width", "shelf.single", "shell.sides.mode", "shell.sides.narrow", "shell.sides.restore", "shell.sides.reset"],
    },
    { anchor: "shelf-place", titleKey: "settings.panel.shelfPlace", keywords: ["workSurface.pageOpen", "workSurface.wsRails", "workSurface.shelfRail", "workSurface.shelfRailAlways", "workSurface.shelfRailLabels", "settings.panel.pageWidth"] },
    { anchor: "open", titleKey: "shell.sides.openSection", keywords: ["shell.sides.preview", "shell.sides.peekTarget", "shell.sides.defaults"] },
    // 留白 is on 会话 now (shell.gutter section item).
  ],
};

export const COMPOSER_SEARCH: Search = {
  sections: [
    { anchor: "send", titleKey: "shell.composer.send", keywords: ["settings.sendKeys", "settings.multilineEnter", "conversation.delegationSteerKeys"] },
    { anchor: "atMention", titleKey: "settings.atMention", keywords: ["settings.atMentionOrder", "settings.atMentionOrder.agents", "settings.atMentionOrder.profiles"] },
    { anchor: "queuePanel", titleKey: "queue.panelFold", keywords: ["queue.panelFold.open", "queue.panelFold.auto", "queue.sectionStrip"] },
    { anchor: "aboveInput", titleKey: "shell.status.aboveInput", keywords: ["appearance.needsYouStrip", "shell.statusRow.items", "settings.panel.status"] },
    { anchor: "inputBar", titleKey: "shell.composer.inputBar", keywords: ["composer.profileAvatar"] },
  ],
};


/** One card per shortcut group (ShortcutsPage renders them with these anchors). */
function shortcutAnchor(group: string): string {
  return `shortcuts-${group}`;
}

export const SHORTCUTS_SEARCH: Search = {
  keywords: ["settings.sendKeys"],
  sections: [{ anchor: "alt-overlay", titleKey: "altOverlay.title", keywords: ["altOverlay.trigger", "altOverlay.density", "altOverlay.terminal", "altOverlay.command", "altOverlay.tap", "altOverlay.hold"] }, { anchor: "gestures", titleKey: "gestures.title", keywords: ["gestures.group.title", "gestures.page.title", "gestures.launcher.title", "gestures.tab.title", "gestures.strip.title", "gestures.input.middle", "gestures.input.longPress", "gestures.legend.beside", "gestures.legend.background"] }, ...SHORTCUT_GROUPS.map((g) => ({ anchor: shortcutAnchor(g.id), titleKey: g.title, keywords: [...new Set<MessageKey>(g.items.map((s) => s.desc))] }))],
};

export const ABOUT_SEARCH: Search = {
  keywords: ["shell.about.native", "shell.about.desktop", "shell.about.desktopBuild"],
  sections: [{ anchor: "uninstall", titleKey: "uninstall.about.label" }],
};
