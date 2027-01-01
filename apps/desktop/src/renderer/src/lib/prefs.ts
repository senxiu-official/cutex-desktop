// Desktop-local UI preferences (localStorage), shared between components via useSyncExternalStore.
import { layoutStore } from "./userLayout";
import type { SidebarLocal } from "./userLayoutModel";
import { migrateNavPins } from "./navPins";
import { migrateTurnBarPins, type TurnBarPins } from "./turnBarPins";
import { DEFAULT_PORTRAIT_THEMES, isPortraitThemeKey, migratePortraitThemes } from "../../../shared/portraitDefaults";
import { useSyncExternalStore } from "react";
import type { SendKeyPreset } from "./sendKeys";
import type { AtMentionOrder } from "@cutex-desktop/cutex-client/mentions";
import type { CreateHostDefault } from "./hostPick";
import { DEFAULT_CAPSULE_CORNER, DEFAULT_CAPSULE_EDGE, migrateCapsuleAnchor, type CapsuleCorner, type CapsuleEdge } from "./capsuleLayout";
import { DEFAULT_OLDER_PROJECTS_AFTER, migrateOlderProjectsAfter, type OlderProjectsAfter } from "./rosterTiers";
import { NAME_GROUPINGS, NAME_READINGS, type NameGrouping, type NameReading } from "@cutex-desktop/cutex-client/nameOrder";
import { DEFAULT_FOLD_LINES, migrateFoldLines, type FoldLines } from "./messageFold";
import { DEFAULT_REASONING_VIEW, migrateReasoningView, REASONING_VIEW_REV, type ReasoningView } from "./reasoningView";
import type { TurnSummaryMode } from "./turnSummary";
import { DEFAULT_QUOTA_VIEW, migrateGaugeChoices, migrateQuotaView, type GaugeChoice, type QuotaView } from "./quota";
import { migrateSections, type SectionCollapsedShows, type SidebarSection } from "./sidebarSections";
import { activeView, migrateViews, toggleViewTarget, type SidebarView } from "./sidebarViews";
import { readAssistantsGroupPrefs, type AssistantsGroupPrefs } from "./sidebarAssistants";
import { migrateRemarks, withRemark } from "./projectRemarks";
import { migrateIcons, withIcon, type ProjectIconChoice } from "./projectIcons";
import { migrateStandaloneFilters, readStandaloneFilter, type StandaloneFilter } from "./standaloneFilter";
import { clampDockPref, DOCK_WIDTH_DEFAULT } from "./gutterDock";
import { DEFAULT_PROJECT_SEPARATION, migrateProjectSeparation, PROJECT_SEPARATION_REV, type ProjectSeparation } from "./projectSeparation";
import { DEFAULT_STATUS_CHIPS, migrateStatusChips, type StatusChips } from "./statusChips";
import { claimList, dropLegacy, hostKey, keyFocus, onKeyFocus, parseHostKey, projectList, registerHostKeyed, writeList } from "./hostKeys";
import type { CurrentPageClick } from "./sideLaneClick";
import { migrateLauncherPins } from "./sideLaunchers";
import { DEFAULT_SIDE_PREVIEW, migrateSidePreview, SIDE_PREVIEW_REV, type SidePreview } from "./sidePreviewPref";
import { DEFAULT_QUEUE_PANEL_FOLD, migrateQueuePanelFold, type QueuePanelFold } from "./queueChips";
import { DEFAULT_RUNNING_AGENTS, migrateRunningAgents, RUNNING_AGENTS_REV, type RunningAgents } from "./runningAgentsPref";
import { normalizeAvatarThemes, type AvatarThemeId } from "./avatarThemes";
import { onProfileLooksNoted, patchProfileLook, profileLookOf, profileLooksApi, profileLooksSynced } from "./profileLooks";
import { AGENT_AVATAR_DEFAULT_REV, migrateAgentAvatarDefault, type AgentAvatarDefault } from "./avatarDefault";
import { migrateAgentIconStyle, type AgentIconStylePref } from "./agentIconStylePref";
import { DEFAULT_DIRECTOR_HEADWEAR, migrateDirectorHeadwear, type DirectorHeadwear } from "./directorHeadwear";
import { migrateImageHistoryHintDone } from "./imageHistoryHint";
import { migrateMultiWindow, takeLegacyDesksFlag } from "./multiWindowPref";
import { isRetiredKind, withoutRetiredKeys } from "./retiredModules";
import { migrateServicePins, type ServicePin } from "./servicePinList";
import { cleanKeepCustom, KEEP_PAGE_RANGE, KEEP_TIER_PREFS, type KeepCustom, type KeepTierPref } from "./keepAlivePolicy";

export type ProjectIconStyle = "tint" | "line";
/**
 * 系统行样式 (UiPrefs.systemRows): plain (无线, the default since 2026-11-18: the same layout as a folder header, no line),
 * a grey dashed line, or a grey band.
 */
export type SystemRowStyle = "plain" | "line" | "band";
export const SYSTEM_ROW_STYLES: readonly SystemRowStyle[] = ["plain", "line", "band"];
/**
 * 1: the old default 虚线 became 无线 (owner 2026-11-18: no long line on any header). A stored "line" from before is
 * that old default (the pref was saved whole), so it moves once; choosing 虚线 again later sticks.
 */
/** 2 (owner 2026-12-02 「底部这几个特殊分组…和普通类别行不一样」): an earlier 虚线 / 灰底条 goes back to 无线 once; picking one again sticks. */
export const SYSTEM_ROWS_REV = 2;

/**
 * 侧栏底部 (UiPrefs.sidebarBottom, owner 2026-12-05): the system rows under the folders — 未分组, 更早的项目, each
 * host's 独立智能体, 快速对话 — each on its own row (separate), merged (更早的项目 at the bottom of 未分组; the hosts'
 * 独立智能体 under one row, grouped by host) or one compact row of icons and numbers that opens a group in place.
 */
export type SidebarBottom = "separate" | "merged" | "compact";
export const SIDEBAR_BOTTOMS: readonly SidebarBottom[] = ["separate", "merged", "compact"];
export const readSidebarBottom = (v: unknown): SidebarBottom => (v === "separate" || v === "compact" ? v : "merged");

export function migrateSystemRows(stored: unknown, rev: unknown): SystemRowStyle {
  if ((stored === "band" || stored === "line") && typeof rev === "number" && rev >= SYSTEM_ROWS_REV) return stored;
  return "plain";
}
export type { AgentAvatarDefault };

/** 头像底色 (UiPrefs.avatarTint). */
export type AvatarTint = "none" | "provider";
/** Where the conversation's quick bar sits (UiPrefs.quickBarPlace). */
export type QuickBarPlace = "historyTop" | "historyBottom" | "composer";
export const QUICK_BAR_PLACES: readonly QuickBarPlace[] = ["historyTop", "historyBottom", "composer"];
/** A stored place, or ★ historyTop (absent / unknown: the place before the setting existed). */
export function readQuickBarPlace(v: unknown): QuickBarPlace {
  return QUICK_BAR_PLACES.includes(v as QuickBarPlace) ? (v as QuickBarPlace) : "historyTop";
}
export const AVATAR_TINTS: readonly AvatarTint[] = ["none", "provider"];

/** 会话中的表格 (UiPrefs.chatTables). */
export const CHAT_TABLES = ["capped", "expanded"] as const;
export type ChatTables = (typeof CHAT_TABLES)[number];

/** How a page's title-bar tabs show (UiPrefs.pageHeadTabs). */
export const PAGE_HEAD_TABS = ["auto", "icons", "text", "both"] as const;
export type PageHeadTabs = (typeof PAGE_HEAD_TABS)[number];

export interface UiPrefs {
  altOverlayTrigger: "default" | "double" | "custom" | "off";
  altOverlayDensity: "light" | "medium" | "full";
  altOverlayTerminal: boolean;
  /** Refresh open file / working-tree diff previews after completed agent patches. */
  viewerAutoRefresh: boolean;
  /** Per-gauge choices in the composer quota popover, keyed by gauge display name ("Claude 7d") and
   *  shared across all Profiles (owner 2026-10-28: the ring / the countdown managed per gauge). */
  quotaGauges: Record<string, GaugeChoice>;
  /** The reset-countdown default for gauges without an explicit choice: the removed global switch's
   *  value (off stays off), so the old setting seeds the new per-gauge ones. */
  quotaResetDefault: boolean;
  /** One Profile's window gauges whose resets are < 10 min apart share one composer ring (the
   *  popover's bottom switch turns merging off). */
  quotaMerge: boolean;
  /** A desktop notification when a 5h-style window with an agent working on it is forecast to run out within
   *  30 minutes (design 052 §5 item 4; once per window). Off by default until the owner decides (052 §8 Q2). */
  quotaRunOutAlert: boolean;
  /** The profile chip in the composer starts with the profile picture (lib/profileAvatar). */
  composerProfileAvatar: boolean;
  /** Quota gauges in the composer chip + popover show what is left (default) or what is used.
   *  The context ring always shows used. */
  quotaView: QuotaView;
  /** Left sidebar shown. Collapsing it (Ctrl/⌘+B, the title bar toggle) hides it (`sidebarRail`); false only in prefs stored before the rail (migrated on load). */
  sidebarOpen: boolean;
  /** The left sidebar collapsed — fully hidden with the left-edge pop-out (Ctrl/⌘+B, owner 2026-10-28; the key keeps its rail name; device-local). */
  sidebarRail: boolean;
  /** Agent-bus messages: one-line collapsible (compact) or always the full bubble. */
  agentMessages: "compact" | "full";
  /** Folded table groups, "<table>:<group key>" (DataTable foldPrefix, e.g. "services:<projectId>"; "" = no project). */
  foldedGroups: string[];
  /** Pinned models per host id, then profile name (composer model picker; lib/models); absent =
   *  first few of the catalog. Two hosts with a same-named profile keep their own pins. */
  modelPins: Record<string, Record<string, string[]>>;
  /** Manual catalog order by host and stable account ID. Legacy picker pins remain available on reset. */
  modelOrders?: Record<string, Record<string, { name: string; ids: string[]; count: number }>>;
  /** Models recently picked in the composer, newest first, per host then Profile (lib/modelMenu; study 2026-11-28). */
  modelRecent: Record<string, Record<string, string[]>>;
  /** Last working directory used for a new independent agent (prefill). */
  lastAgentCwd: string;
  /** Same, per SSH host id (a path on that host; the local one never prefills a remote form). */
  remoteAgentCwd: Record<string, string>;
  /** Composer send shortcuts preset (lib/sendKeys). */
  sendKeys: SendKeyPreset;
  /** 委托进行中允许插话快捷键: during a delegation turn the steer / interrupt-and-send shortcuts work
   *  as usual (off: they queue; the send menu still offers 加入此委托 / 打断委托; lib/delegationTurn). */
  delegationSteerKeys: boolean;
  /** 「多行时 Enter 换行（Ctrl+Enter 发送）」 (lib/sendKeys; owner 2026-11-24, default off). */
  multilineEnterNewline: boolean;
  /** 「@ 列表顺序」: which group a plain `@` lists first, agents or profiles (owner 2026-11-28; paths stay last; `p@` / `m@` unchanged). */
  atMentionOrder: AtMentionOrder;
  /** 悬停时显示分区名: hovering the queue frame's rail shows the section name as a strip (lib/railStrip). */
  queueSectionStrip: boolean;
  /** 「接下来」面板: "open" (★ 始终展开, owner 2026-10-16) = never collapses by itself, only the chevron
   *  folds it (remembered per agent); "auto" = starts as its chip line when several kinds wait or the
   *  window is short (lib/queueChips autoCompact). */
  queuePanelFold: QueuePanelFold;
  /** Capsule corner (lib/capsuleLayout); collapsed and open share it. */
  capsuleCorner: CapsuleCorner;
  /** Against the window edge, or the text column edge. */
  capsuleEdge: CapsuleEdge;
  /** Reasoning steps in the timeline: open, folded to their row, or left out (lib/reasoningView). */
  reasoningView: ReasoningView;
  /** Which default `reasoningView` was saved under (lib/reasoningView migration). */
  reasoningViewRev: number;
  /** Capsule panel expanded. Only the pill toggles it (no auto-collapse); remembered across agents. */
  capsuleOpen: boolean;
  /** Sections folded inside the open capsule (header only): `conversation.status` item ids,
   *  remembered across agents. (Where each status item shows is a module-host placement override,
   *  lib/statusItems.) */
  capsuleFoldedItems: string[];
  /** Show the status capsule even when nothing is running (an empty one-line capsule). */
  capsuleAlways: boolean;
  /** Turns a conversation renders before 显示更早 (0 = all). */
  timelineTurns: number;
  /** 会话开场: the `timeline.intro` opening above a conversation's first turn (§19.3). */
  timelineIntro: boolean;
  /** 显示我的头像 (owner 2026-11-30): your name and picture on the line above your own messages, like a shared user's. */
  showMyAvatar: boolean;
  /** Handled interactions (questions answered, approvals decided) stay as one timeline row
   *  (lib/interactionLog; this run only — cutex keeps no handled requests yet). */
  timelineInteractions: boolean;
  /** 智能体互动单独显示 (owner 2026-11-29): agent interactions (lib/interactionTools) stand outside the folded work
   *  group as their own row. Off: today's grouping. */
  timelineSplitInteractions: boolean;
  /** Sidebar project order set by dragging (project ids); empty = automatic (live agents first). */
  projectOrder: string[];
  /** Profile order set on Settings → Profiles (lib/profileOrder; profile ids, per host); empty = cutex's
   *  order. Listed profiles come first everywhere profiles are picked, the rest keep cutex's order. */
  profileOrder: string[];
  /** Sidebar groups (project id / "__independent__") whose 「在线空闲 +N」 fold is expanded (design 060 §5;
   *  was 「其余 N 个」, before that the old 离线 / 在线空闲 folds), and 「更早的项目」 folders that are open.
   *  Collapsed by default. */
  restOpen: string[];
  /** Sidebar groups whose 「离线 +N」 fold is expanded. Collapsed by default. */
  offlineFoldOpen: string[];
  /** Projects quiet for this many days fold into 「更早的项目」 at the bottom (lib/rosterTiers; "off" = never). */
  olderProjectsAfter: OlderProjectsAfter;
  /** How names are listed (design 060 §5.1, lib/rosterOrder): by first letter or by script; null = the UI language's default. */
  nameGrouping: NameGrouping | null;
  /** How Han names are read when sorting: Chinese, Korean or Japanese; null = the UI language's default. */
  nameReading: NameReading | null;
  /**
   * The page tabs of a page's own title bar (项目, 个人助理; components/PageHeadRow, owner 2026-12-11): "auto" = names
   * with icons while they fit, icons when short of room (as before); "icons" / "text" / "both" = always that look;
   * every one folds into one 「› 概览 ⌄」 crumb when even that does not fit.
   */
  pageHeadTabs: PageHeadTabs;
  /** Conversation header 启动 / 停止运行时 button: every conversation, independent agents only, or none. */
  runtimeButton: "all" | "independent" | "off";
  /** Long-message folding (lib/messageFold): the user's own messages taller than `foldLines`
   *  visual lines show clipped with 展开全部. */
  foldLong: boolean;
  foldLines: FoldLines;
  /** Older agent replies fold the same way (the latest reply never does). */
  foldOlderReplies: boolean;
  /** Sidebar v2 (lib/sidebarLayout): 全部分组 (projects without online agents fold to one row) or
   *  星标展开 (starred projects in full, every other one row under 其他项目). */
  projectGrouping: ProjectGrouping;
  /** 全部分组: projects with no online agent fold to one row (a click expands it), or stay expanded. */
  noOnlineProjects: NoOnlineProjects;
  /** Running agents that need nothing: compact rows (★), full rows, or one 运行中 row of avatars (lib/runningAgentsPref). */
  runningAgents: RunningAgents;
  /** Which `runningAgents` default was saved under (lib/runningAgentsPref migration). */
  runningAgentsRev: number;
  /** Sidebar groups the owner folded by their header (project ids, "__independent__", "__other__", "__chats__"). */
  foldedProjects: string[];
  /** Starred projects (sidebar group ids, incl. "__independent__"): on top, never collapsed. */
  starredProjects: string[];
  /** Sidebar project sections (lib/sidebarSections): named, ordered, foldable; members are project
   *  host keys. Global across view scopes (not a HOST_LISTS entry: members are always host keys). */
  sidebarSections: SidebarSection[];
  /** 侧栏视图 (lib/sidebarViews): named presets of a few projects. Synced with the sidebar layout like the sections. */
  sidebarViews: SidebarView[];
  /** The view this device shows; null = 全部. Per device, never synced. */
  sidebarView: string | null;
  /** The view Mod+Shift+A goes back to from 全部. Per device. */
  sidebarViewLast: string | null;
  /** The 个人助理 group at the top of the sidebar (lib/sidebarAssistants): the owner's label / colour / icon. */
  sidebarAssistantsGroup: AssistantsGroupPrefs;
  /** 本机备注 per project (lib/projectRemarks): hostKey(hostId, projectId) → one-line note. Always host
   *  keys, global across view scopes (not a HOST_LISTS entry). */
  projectRemarks: Record<string, string>;
  /** 归档项目 + 主管: hostKey(hostId, projectId) → the Director session id archived with it, so a
   *  later restore can offer 「同时恢复主管」 when cutex no longer names it (lib/projectArchive). */
  projectDirectors: Record<string, string>;
  /** 项目图标 per project (lib/projectIcons): hostKey(hostId, projectId) → emoji / lucide choice;
   *  absent = the daemon's letter badge. Device-local until cutex gains a presentation icon field.
   *  Always host keys, global across view scopes (not a HOST_LISTS entry). */
  projectIcons: Record<string, ProjectIconChoice>;
  /** The 独立智能体 groups' filter (lib/standaloneFilter): hostKey(hostId, groupId) → "owner" / "pa:<assistant id>";
   *  absent = 全部. Always host keys, global across view scopes (not a HOST_LISTS entry). */
  standaloneFilters: Record<string, string>;
  /** A folded section lists nothing but its header summary, or still the projects that need you. */
  sectionCollapsedShows: SectionCollapsedShows;
  /** 项目颜色: where a project's colour shows besides its icon (lib/projectSeparation). */
  projectSeparation: ProjectSeparation;
  /** Migration marker for the projectSeparation default change (lib/projectSeparation PROJECT_SEPARATION_REV). */
  projectSeparationRev: number;
  /** 项目图标样式 (Settings → 左侧栏): a soft tint tile, or the glyph / letters alone in the same box (components/ProjectBadge). */
  projectIconStyle: ProjectIconStyle;
  /**
   * 系统行样式 (Settings → 左侧栏, owner 2026-11-06): how the sidebar's automatic rows — 独立智能体, 快速对话 and
   * the top-level 「更早的项目」 — set themselves apart from the owner's folders: a grey dashed line (line) or a
   * grey band (band). Folders and 「更早的项目」 inside a folder are not affected.
   */
  systemRows: SystemRowStyle;
  systemRowsRev: number;
  /** 侧栏底部 (Settings → 左侧栏, owner 2026-12-05): separate / merged (default) / compact (readSidebarBottom). */
  sidebarBottom: SidebarBottom;
  /** 状态标签: agent rows' status chips as text, icon only, or automatic by row width (lib/statusChips). */
  statusChips: StatusChips;
  /** 「需要你」 chips above the composer (done / needs-you / error agents of every project). */
  needsYouStrip: boolean;
  /** 自己发起的运行中智能体头像转圈 (owner 2026-12-21): the avatar's spinning ring for a running turn the owner started (hosts that say so). */
  ownerRunRing: boolean;
  /** Title bar: agent line + a second line with cwd · branch · diff. */
  titleTwoLines: boolean;
  /** Latest message as a second line under the agent name: never, Director rows only, every row. */
  rowPreview: RowPreview;
  /** 1: IM-style rows (2026-10-20) made 「每行」 the default; an older stored default (Director only) moved with it. */
  rowPreviewRev: number;
  /** 1: 「Profile 在前」 became the default (owner 2026-12-11); a value stored before is not an explicit choice. */
  atMentionOrderRev: number;
  /** 默认头像 of agents without their own avatar: a bundled emoji picked from the id (lib/agentEmoji), the
   *  initial, or (★ "important") the emoji for important agents only and a Profile-coloured dot in list
   *  rows for the rest (lib/avatarDefault). */
  agentAvatarDefault: AgentAvatarDefault;
  /** Which `agentAvatarDefault` default was saved under (lib/avatarDefault migration). */
  agentAvatarDefaultRev: number;
  /** 头像底色 (docs/design/040 §3.1): pictures (uploaded, Director, portraits) as they are with a hairline edge
   *  (none), or on a 16 % backdrop of the Profile's provider colour with a provider ring (provider). Emoji /
   *  letters keep their Profile-colour circle either way. */
  avatarTint: AvatarTint;
  /** 图标风格 (lib/agentIconStyle, owner 2026-11-29): the agent-role icons while a term says maid; "auto" = maid then. */
  agentIconStyle: AgentIconStylePref;
  /** 主管头饰 (lib/directorHeadwear, owner 2026-10-24): what a project Director wears on its avatar (≥ 28 px), or none. */
  directorHeadwear: DirectorHeadwear;
  /** 副主管也戴 (lib/directorHeadwear, 2026-10-25): a project's Operator wears the companion of the Director's style. */
  operatorHeadwear: boolean;
  /** 节日头饰 (lib/directorHeadwear, 2026-10-25): the Director wears a Christmas hat / a New Year bow in their windows. */
  seasonalHeadwear: boolean;
  /** 拟人头像 (lib/portraitPacks, lib/portraitThemes): the enabled themes as `<pack>/<theme>`; new agents and agents
   *  without an avatar of their own wear a picture of these for their model family. Empty = 不用 (default: today's look). */
  portraitPacks: string[];
  /** 头像主题 per Profile (lib/avatarThemes): hostKey(host id, profile id) → ticked themes (canonical,
   *  never empty); absent = by model family. Only for hosts without cutex `profile-avatar` (a syncing
   *  host stores the choice itself; local entries are uploaded once). Always host keys. */
  avatarThemes: Record<string, AvatarThemeId[]>;
  /** Image file links in messages: an inline thumbnail (read through cutex fs/file) or the link only. */
  messageImages: "thumbnail" | "link";
  /** 会话中的表格 (owner 2026-12-15): Markdown tables in messages keep streamdown's height cap (each truncated one has
   *  its own 展开 / 收起, components/MarkdownTableToggles) or all show in full (only a horizontal scroll stays). */
  chatTables: ChatTables;
  /** 轮尾摘要 under a finished turn's last reply (lib/turnSummary): collapsed, the latest one expanded, or off. */
  turnSummary: TurnSummaryMode;
  /** Conversations whose one-time image-heavy history hint was dismissed (cutex session ids). */
  imageHistoryHintDone: string[];
  /** The one-time notice after opening at least three desk windows was acknowledged. */
  deskPerformanceHintDone: boolean;
  // ── 会话两侧 (Settings → 侧栏, docs/desktop-modules.md §18.12) ──
  /** Shelf 与会话: side by side with the text centred in its own pane (push), or over the conversation (float). The old 让位 ("yield") migrates to push (owner 2026-10-21). */
  sideMode: SideMode;
  // 右栏布局 / 竖条里页按钮位置 / 右栏收起时 / 点击当前页图标 (sidePageBar, sidePillAnchor, sideLaneWhenHidden,
  // sideCurrentPageClick) are gone (design 006 v1 Q5, owner 2026-10-22): step-3 right-column options that did nothing
  // since the Shelves have a Rail; load() drops stored values (the next save forgets them).
  /** Window too narrow for both: the side as a drawer over the conversation, or closed automatically. */
  sideNarrow: "overlay" | "auto-collapse";
  /** Opening a file: replace the unpinned preview tab (★, lead 2026-10-12; Ctrl/⌘ / middle click keeps it), new tabs for
   *  conversation links only, or always a new tab. The old default "links-new-tab" migrates once (sidePreviewRev). */
  sidePreview: SidePreview;
  /** Which `sidePreview` default was saved under (lib/sidePreviewPref migration). */
  sidePreviewRev: number;
  /** Restore the right side's layout on start. */
  sideRestore: boolean;
  /** keepAlive "hidden" instances kept mounted off screen (LRU, 1–12, ★4; lib/sideKeep, §18.13). */
  sideKeepHidden: number;
  /** Instances components may hold mounted at once (keepMounted, 1–8, ★4; apart from the LRU, §18.13). */
  sideKeepMounted: number;
  /** Title-bar launchers the owner pinned (true) / unpinned (false), by component id (§18.3); absent = the component's `launcher.pin`. */
  sideLauncherPins: Record<string, boolean>;
  /** Empty Shelf launch tiles the owner hid (true) / showed (false), by launcher kind; absent = lib/shelfTiles' default. */
  shelfTilesHidden: Record<string, boolean>;
  /** 侧栏布局 (design 040 §4, step 14): 花名册 (the roster, default) or 现在 / 全部 (components/SidebarNowAll). */
  sidebarLayout: SidebarLayout;
  /** 现在 / 全部: the 「现在」 half's height (px), dragged at the divider. */
  sidebarNowHeight: number;
  /** Sidebar top entries in the first screen, in pin order (lib/navPins); null = the defaults. Per device, not per host. */
  navPins: string[] | null;
  /** 操作栏 pins of the reply row and the user bubble, in pin order (lib/turnBarPins); a missing bar = its defaults. Synced with the
   * person's sidebar layout like `navPins` (lib/userLayoutModel, design 056); this device's own list until then. */
  turnBarPins: TurnBarPins;
  /** Where a reference card opens (two sides, §19; host pending): left when it fits, always right, always left. */
  peekTarget: "auto" | "right" | "left";
  /** Gutter items shown docked when the gutter is wide enough (two sides, §19; host pending). */
  gutterDocked: string[];
  /** 会话两侧 → 组件默认位置: the owner's default page group per component kind (absent = the declared `placement.home`). */
  sideHomes: Record<string, string>;
  /** Width of the docked gutter lists (px, 200–480, ★260; lib/gutterDock, dragged on the list's inner edge). */
  gutterDockWidth: number;
  /**
   * Where the conversation's quick bar (the gutter's top entries: 搜索 / 备忘 / 变量 / 书签 / 批注) sits (owner 2026-12-17):
   * the history's top left (★, as before), its bottom left, or the composer's top left beside 🔔. Absent / unknown = ★.
   */
  quickBarPlace: QuickBarPlace;
  /** Host marks (dot / chip, multi-host RFC §8.2) also in a one-host scope (★ Q7 off; lib/hostScope showHostMarks). */
  hostMarksSingle: boolean;
  /** Host marks also on this machine (local host) entries in the sidebar; off: only other hosts are marked. */
  hostMarkLocal: boolean;
  /** Host of the last agent / project created from a form (★ RFC Q10, after the selected agent's host); "" = none. */
  lastCreateHost: string;
  /** Default host of create forms in a multi-host scope: "local" = this machine first (★, owner 2026-10-14), "context" = the selected agent's / last creation's host first. */
  createHostDefault: CreateHostDefault;
  /** 性能 (Settings → 通用, owner 2026-10-23; lib/perfMode): "save" 节省资源 = looping animations rest while the window is not in front, rarely used pages load on first open; "smooth" 流畅优先 = the loops keep running, those pages load right after start when idle. */
  perfMode: PerfMode;
  /** 后台页面保留 (Settings → 通用 → 性能, owner 2026-12-06; lib/keepAlivePolicy): 自动 by this machine's memory, or a tier. */
  keepAliveTier: KeepTierPref;
  /** Its 自定义 lines (per class pages / idle minutes, the heavy pages' budget); a line left out follows the tier. */
  keepAliveCustom: KeepCustom;
  /** 置顶 services on the Services page (owner 2026-12-06, lib/servicePinList): hostKey(hostId, slug) in the owner's order,
   *  with the last name seen. Always host keys, global across view scopes (not a HOST_LISTS entry); never sent to cutex. */
  servicePins: ServicePin[];
  /** 打开方式 「每次新开」 per service (owner 2026-12-09, lib/serviceTabReuse): hostKey(hostId, slug) of the services whose
   *  opens always make a new tab; every other service reuses its tab. Desktop-only, like servicePins. */
  serviceOpenNew: string[];
}

export type PerfMode = "save" | "smooth";
export const PERF_MODES: readonly PerfMode[] = ["save", "smooth"];

export type SideMode = "push" | "float";

export type RowPreview = "off" | "director" | "all";
export type SidebarLayout = "roster" | "now-all";
export const SIDEBAR_LAYOUTS: readonly SidebarLayout[] = ["roster", "now-all"];
/** 「现在」's height: default and bounds (px). */
export const NOW_HEIGHT = { def: 300, min: 120, max: 1200 } as const;
export const clampNowHeight = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.round(Math.min(NOW_HEIGHT.max, Math.max(NOW_HEIGHT.min, v))) : NOW_HEIGHT.def);

export type ProjectGrouping = "all" | "starred";
export type NoOnlineProjects = "collapse" | "expand";
export type { RunningAgents };

const KEY = "cutex-desktop.ui";
const ROW_PREVIEW_REV = 1;
const AT_MENTION_ORDER_REV = 1;
/** Before rev 1 every write stored the default "agents"; only "profiles" was ever a choice, and it stays. */
export function migrateAtMentionOrder(value: unknown, rev: unknown): AtMentionOrder {
  if (value === "agents" && typeof rev === "number" && rev >= AT_MENTION_ORDER_REV) return "agents";
  return "profiles";
}
const BASE_DEFAULTS: Omit<UiPrefs, "imageHistoryHintDone"> = { altOverlayTrigger: "default", altOverlayDensity: "medium", altOverlayTerminal: false, deskPerformanceHintDone: false, viewerAutoRefresh: true, quotaGauges: {}, quotaResetDefault: true, quotaMerge: true, quotaRunOutAlert: true, composerProfileAvatar: true, quotaView: DEFAULT_QUOTA_VIEW, sidebarOpen: true, sidebarRail: false, agentMessages: "compact", foldedGroups: [], modelPins: {}, modelRecent: {}, lastAgentCwd: "", remoteAgentCwd: {}, sendKeys: "queueFirst", multilineEnterNewline: false, atMentionOrder: "profiles", atMentionOrderRev: AT_MENTION_ORDER_REV, delegationSteerKeys: false, capsuleCorner: DEFAULT_CAPSULE_CORNER, capsuleEdge: DEFAULT_CAPSULE_EDGE, reasoningView: DEFAULT_REASONING_VIEW, reasoningViewRev: REASONING_VIEW_REV, capsuleOpen: false, capsuleFoldedItems: [], timelineTurns: 30, timelineInteractions: true, timelineSplitInteractions: true, timelineIntro: true, showMyAvatar: false, capsuleAlways: false, projectOrder: [], profileOrder: [], restOpen: [], olderProjectsAfter: DEFAULT_OLDER_PROJECTS_AFTER, nameGrouping: null, nameReading: null, pageHeadTabs: "auto", runtimeButton: "all", foldLong: true, foldLines: DEFAULT_FOLD_LINES, foldOlderReplies: false, projectGrouping: "all", noOnlineProjects: "collapse", runningAgents: DEFAULT_RUNNING_AGENTS, runningAgentsRev: RUNNING_AGENTS_REV, offlineFoldOpen: [], foldedProjects: [], starredProjects: [], sidebarSections: [], sidebarViews: [], sidebarView: null, sidebarViewLast: null, sidebarAssistantsGroup: {}, projectRemarks: {}, projectDirectors: {}, projectIcons: {}, standaloneFilters: {}, sectionCollapsedShows: "summary", projectSeparation: DEFAULT_PROJECT_SEPARATION, projectSeparationRev: PROJECT_SEPARATION_REV, projectIconStyle: "tint", systemRows: "plain", systemRowsRev: SYSTEM_ROWS_REV, sidebarBottom: "merged", statusChips: DEFAULT_STATUS_CHIPS, needsYouStrip: true, ownerRunRing: true, titleTwoLines: true, rowPreview: "all", rowPreviewRev: ROW_PREVIEW_REV, agentAvatarDefault: "important", agentAvatarDefaultRev: AGENT_AVATAR_DEFAULT_REV, avatarTint: "none", agentIconStyle: "auto", directorHeadwear: DEFAULT_DIRECTOR_HEADWEAR, operatorHeadwear: true, seasonalHeadwear: true, portraitPacks: [...DEFAULT_PORTRAIT_THEMES], avatarThemes: {}, messageImages: "thumbnail", chatTables: "capped", turnSummary: "collapsed", sideMode: "push", sideNarrow: "overlay", sidePreview: DEFAULT_SIDE_PREVIEW, sidePreviewRev: SIDE_PREVIEW_REV, sideRestore: true, sideKeepHidden: 4, sideKeepMounted: 4, sideLauncherPins: {}, shelfTilesHidden: {}, sidebarLayout: "roster", sidebarNowHeight: NOW_HEIGHT.def, navPins: null, turnBarPins: {}, peekTarget: "auto", gutterDocked: [], sideHomes: {}, gutterDockWidth: DOCK_WIDTH_DEFAULT, quickBarPlace: "historyTop", hostMarksSingle: false, hostMarkLocal: false, queueSectionStrip: true, queuePanelFold: DEFAULT_QUEUE_PANEL_FOLD, lastCreateHost: "", createHostDefault: "local", perfMode: "save", keepAliveTier: "auto", keepAliveCustom: {}, servicePins: [], serviceOpenNew: [] };
const DEFAULTS: UiPrefs = { ...BASE_DEFAULTS, imageHistoryHintDone: [] };
const listeners = new Set<() => void>();
/**
 * Lists of agent / project / group ids: stored under host keys (lib/hostKeys), shown as the focus
 * host's bare ids. `foldedGroups` entries are `<table>:<group>` (claimed by any id segment).
 */
const HOST_LISTS = ["projectOrder", "profileOrder", "restOpen", "offlineFoldOpen", "foldedProjects", "starredProjects", "foldedGroups"] as const;
export type HostList = (typeof HOST_LISTS)[number];
const isHostList = (key: keyof UiPrefs): key is HostList => (HOST_LISTS as readonly string[]).includes(key);
// 多窗口 moved to main (desktop-prefs.json; lib/multiWindowPref): the renderer's old value — the P6 pref stored here, or
// the P1–P3.5 local flag before it — is read once, handed to main at start (startMultiWindowPref) and dropped here.
const legacy = readLegacyMultiWindow();
/** What is persisted (host keys); `current` is its projection onto the focus host. */
let stored: UiPrefs = load();
let current: UiPrefs = project(stored);
if (takeLegacyDesksFlag() || legacy.stored) persist(stored);

/** The renderer's old 多窗口 value (read at load; main adopts it at most once). */
export function legacyMultiWindow(): boolean {
  return legacy.on;
}

function readLegacyMultiWindow(): { on: boolean; stored: boolean } {
  try {
    const raw = (JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}) as { multiWindow?: unknown };
    return { on: migrateMultiWindow(raw.multiWindow), stored: "multiWindow" in raw };
  } catch {
    return { on: migrateMultiWindow(undefined), stored: false };
  }
}

function project(prefs: UiPrefs): UiPrefs {
  const out = { ...prefs };
  for (const key of HOST_LISTS) out[key] = projectList(prefs[key]);
  return out;
}

function effective(): UiPrefs { return { ...stored, ...layoutStore()?.local() }; }
export function getLocalLayoutPrefs() { return { sidebarSections: stored.sidebarSections, sidebarViews: stored.sidebarViews, starredProjects: stored.starredProjects, projectOrder: stored.projectOrder, foldedProjects: stored.foldedProjects, navPins: stored.navPins, turnBarPins: stored.turnBarPins }; }
export function refreshLayoutPrefs(): void {
  current = project(effective());
  for (const l of listeners) l();
}
function persist(next: UiPrefs): void {
  const layout = layoutStore();
  const before = effective();
  const pins = layout?.local()?.pinned ?? [];
  layout?.edit({ ...before, pinned: pins }, { ...before, ...Object.fromEntries(Object.keys(next).filter(k => JSON.stringify(next[k as keyof UiPrefs]) !== JSON.stringify(stored[k as keyof UiPrefs])).map(k => [k, next[k as keyof UiPrefs]])), pinned: pins } as SidebarLocal);
  stored = next;
  current = project(effective());
  try {
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // not persisted
  }
  for (const l of listeners) l();
}

function rewriteLists(update: (list: readonly string[], key: HostList) => readonly string[]): void {
  let next: UiPrefs | null = null;
  for (const key of HOST_LISTS) {
    const list = stored[key];
    const value = update(list, key);
    if (value !== list) next = { ...(next ?? stored), [key]: [...value] };
  }
  if (next) persist(next);
}

registerHostKeyed({
  claim: (hostId, ids) => rewriteLists((list, key) => claimList(list, hostId, key === "foldedGroups" ? (entry) => entry.split(":").some((part) => ids.has(part)) : (entry) => ids.has(entry))),
  dropLegacy: () => rewriteLists((list) => dropLegacy(list)),
});
onKeyFocus(() => {
  current = project(effective());
  for (const l of listeners) l();
});

function migrateSideHomes(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([k, v]) => k && k.length <= 128 && typeof v === "string" && v && v.length <= 64));
}

/**
 * 消息预览 (rowPreview): the IM-style rows show every agent's last message by default (a missing value). A stored
 * value is kept: an upgrade never widens what the rows show. "director" saved before rowPreviewRev may have been the
 * old default or a choice; which one is not known, so it stays (public-release defaults audit, 2026-12-21).
 */
export function migrateRowPreview(value: unknown, _rev: unknown): RowPreview {
  if (value === "off" || value === "all" || value === "director") return value;
  return "all";
}

/** Shelf 与会话: 让位 ("yield", removed 2026-10-21 — the reading column centres in its own pane) and anything unknown → 并排. */
export function migrateSideMode(value: unknown): SideMode {
  return value === "float" ? "float" : "push";
}

/**
 * The sidebar's collapsed form is hidden (owner 2026-10-28): a sidebar stored hidden comes back collapsed
 * (the work row only docks the sidebar while `sidebarOpen`).
 */
export function migrateSidebarRail(stored: { sidebarOpen?: unknown; sidebarRail?: unknown }): { sidebarOpen: boolean; sidebarRail: boolean } {
  if (stored.sidebarOpen === false) return { sidebarOpen: true, sidebarRail: true };
  return { sidebarOpen: true, sidebarRail: stored.sidebarRail === true };
}

/** Ctrl/⌘+B and the title bar toggle: the full sidebar ↔ hidden. */
/** §24.13 (lib/workspaces): the sidebar hidden automatically (two workspaces short of width) takes the toggle itself. */
let sidebarRailToggleHook: ((prefRail: boolean) => boolean) | null = null;
export function setSidebarRailToggleHook(hook: ((prefRail: boolean) => boolean) | null): void {
  sidebarRailToggleHook = hook;
}

/** Multi-window P3 (lib/windowSidebar): in a desk window the toggle is that desk's own (true = handled there). */
let sidebarRailWindowHook: (() => boolean) | null = null;
export function setSidebarRailWindowHook(hook: (() => boolean) | null): void {
  sidebarRailWindowHook = hook;
}

export function toggleSidebarRail(): void {
  if (sidebarRailWindowHook?.()) return;
  const prefs = getUiPrefs();
  if (prefs.sidebarOpen && sidebarRailToggleHook?.(prefs.sidebarRail)) return;
  if (!prefs.sidebarOpen) {
    persist({ ...stored, sidebarOpen: true, sidebarRail: false });
    return;
  }
  setUiPref("sidebarRail", !prefs.sidebarRail);
}

/**
 * Stored prefs no longer read (design 006 v1 Q5: the step-3 right column's options; design 060: the project hover flyout,
 * the 「最近 +N」 fold; owner 2026-11-27: 教学模式, callouts are normal message rendering); load() leaves them out.
 */
export const DROPPED_PREFS = ["sidePageBar", "sidePillAnchor", "sideLaneWhenHidden", "sideCurrentPageClick", "projectHoverPreview", "projectHoverDelay", "recentOpen", "teachingMode"] as const;

/** The sidebar's folds before design 060 B (离线 N, N 个空闲, 在线空闲不收起); load() turns them into `restOpen`. */
export const ROSTER_V1_PREFS = ["offlineAgents", "offlineOpen", "foldIdleAgents", "idleOpen", "idleUnfolded"] as const;

/**
 * `restOpen` from the stored prefs: kept when present; else the groups whose 离线 list was expanded or that
 * were set to 「在线空闲不收起」 (the owner wanted those agents listed) start with 「其余」 expanded.
 */
export function migrateRestOpen(stored: Record<string, unknown>): string[] {
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  if (Array.isArray(stored.restOpen)) return list(stored.restOpen);
  return [...new Set([...list(stored.offlineOpen), ...list(stored.idleUnfolded)])];
}

function load(): UiPrefs {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<UiPrefs> & { capsuleAnchor?: unknown; projectHeaderTint?: unknown; multiWindow?: unknown; quotaShowReset?: unknown } & Partial<Record<(typeof DROPPED_PREFS)[number] | (typeof ROSTER_V1_PREFS)[number], unknown>>;
    // projectHeaderTint (项目标题着色, removed 2026-10-18) only feeds the projectSeparation migration. The
    // DROPPED_PREFS are left out (design 006 v1 Q5). multiWindow moved to main (readLegacyMultiWindow).
    const { capsuleAnchor, projectHeaderTint, sidePageBar: _a, sidePillAnchor: _b, sideLaneWhenHidden: _c, sideCurrentPageClick: _d, projectHoverPreview: _hp, projectHoverDelay: _hd, recentOpen: _ro, teachingMode: _tm, multiWindow: _mw, quotaShowReset: _oldResetSwitch, offlineAgents: _oa, offlineOpen: _oo, foldIdleAgents: _fi, idleOpen: _io, idleUnfolded: _iu, ...rest } = stored;
    const anchor = stored.capsuleCorner ? null : migrateCapsuleAnchor(capsuleAnchor);
    return {
      ...DEFAULTS,
      ...rest,
      altOverlayTrigger: stored.altOverlayTrigger === "custom" || stored.altOverlayTrigger === "double" || stored.altOverlayTrigger === "off" ? stored.altOverlayTrigger : "default",
      altOverlayDensity: stored.altOverlayDensity === "light" || stored.altOverlayDensity === "full" ? stored.altOverlayDensity : "medium",
      altOverlayTerminal: stored.altOverlayTerminal === true,
      ...(anchor && { capsuleCorner: anchor.corner, capsuleEdge: anchor.edge }),
      quotaView: migrateQuotaView(stored.quotaView),
      // quotaGauges / quotaResetDefault replace the removed global 「显示重置时间」 switch: an owner who
      // had it off keeps every gauge's countdown off until they turn one on (owner 2026-10-28).
      quotaGauges: migrateGaugeChoices(stored.quotaGauges),
      quotaResetDefault: typeof stored.quotaResetDefault === "boolean" ? stored.quotaResetDefault : stored.quotaShowReset !== false,
      quotaMerge: stored.quotaMerge !== false,
      restOpen: migrateRestOpen(stored as Record<string, unknown>),
      olderProjectsAfter: migrateOlderProjectsAfter(stored.olderProjectsAfter),
      nameGrouping: (NAME_GROUPINGS as readonly unknown[]).includes(stored.nameGrouping) ? (stored.nameGrouping as NameGrouping) : null,
      nameReading: (NAME_READINGS as readonly unknown[]).includes(stored.nameReading) ? (stored.nameReading as NameReading) : null,
      pageHeadTabs: (PAGE_HEAD_TABS as readonly unknown[]).includes(stored.pageHeadTabs) ? (stored.pageHeadTabs as PageHeadTabs) : "auto",
      chatTables: stored.chatTables === "expanded" ? "expanded" : "capped",
      quotaRunOutAlert: stored.quotaRunOutAlert !== false,
      foldLines: migrateFoldLines(stored.foldLines),
      reasoningView: migrateReasoningView(stored.reasoningView, stored.reasoningViewRev),
      reasoningViewRev: REASONING_VIEW_REV,
      sidebarSections: migrateSections(stored.sidebarSections),
      sidebarViews: migrateViews(stored.sidebarViews),
      sidebarView: typeof stored.sidebarView === "string" ? stored.sidebarView : null,
      sidebarViewLast: typeof stored.sidebarViewLast === "string" ? stored.sidebarViewLast : null,
      sidebarAssistantsGroup: readAssistantsGroupPrefs(stored.sidebarAssistantsGroup),
      projectRemarks: migrateRemarks(stored.projectRemarks),
      projectDirectors: migrateProjectDirectors(stored.projectDirectors),
      projectIcons: migrateIcons(stored.projectIcons),
      standaloneFilters: migrateStandaloneFilters(stored.standaloneFilters),
      sectionCollapsedShows: stored.sectionCollapsedShows === "attention" ? "attention" : "summary",
      viewerAutoRefresh: stored.viewerAutoRefresh !== false,
      timelineIntro: stored.timelineIntro !== false,
      showMyAvatar: stored.showMyAvatar === true,
      timelineInteractions: stored.timelineInteractions !== false,
      timelineSplitInteractions: stored.timelineSplitInteractions !== false,
      gutterDockWidth: clampDockPref(stored.gutterDockWidth),
      quickBarPlace: readQuickBarPlace(stored.quickBarPlace),
      projectSeparation: migrateProjectSeparation(stored.projectSeparation, stored.projectSeparationRev, projectHeaderTint),
      projectSeparationRev: PROJECT_SEPARATION_REV,
      projectIconStyle: stored.projectIconStyle === "line" ? "line" : "tint",
      systemRows: migrateSystemRows(stored.systemRows, stored.systemRowsRev),
      systemRowsRev: SYSTEM_ROWS_REV,
      sidebarBottom: readSidebarBottom(stored.sidebarBottom),
      statusChips: migrateStatusChips(stored.statusChips),
      sideLauncherPins: withoutRetiredKeys(migrateLauncherPins(stored.sideLauncherPins)),
      shelfTilesHidden: withoutRetiredKeys(migrateLauncherPins(stored.shelfTilesHidden)),
      sideHomes: migrateSideHomes(stored.sideHomes),
      navPins: migrateNavPins(stored.navPins)?.filter((id) => !isRetiredKind(id)) ?? null,
      turnBarPins: migrateTurnBarPins(stored.turnBarPins),
      sidebarLayout: stored.sidebarLayout === "now-all" ? "now-all" : "roster",
      atMentionOrder: migrateAtMentionOrder(stored.atMentionOrder, stored.atMentionOrderRev),
      atMentionOrderRev: AT_MENTION_ORDER_REV,
      sidebarNowHeight: clampNowHeight(stored.sidebarNowHeight),
      sidePreview: migrateSidePreview(stored.sidePreview, stored.sidePreviewRev),
      sidePreviewRev: SIDE_PREVIEW_REV,
      runningAgents: migrateRunningAgents(stored.runningAgents, stored.runningAgentsRev),
      runningAgentsRev: RUNNING_AGENTS_REV,
      agentAvatarDefault: migrateAgentAvatarDefault(stored.agentAvatarDefault, stored.agentAvatarDefaultRev),
      agentAvatarDefaultRev: AGENT_AVATAR_DEFAULT_REV,
      avatarTint: stored.avatarTint === "provider" ? "provider" : "none",
      agentIconStyle: migrateAgentIconStyle(stored.agentIconStyle),
      directorHeadwear: migrateDirectorHeadwear(stored.directorHeadwear),
      operatorHeadwear: stored.operatorHeadwear !== false,
      seasonalHeadwear: stored.seasonalHeadwear !== false,
      imageHistoryHintDone: migrateImageHistoryHintDone(stored.imageHistoryHintDone),
      deskPerformanceHintDone: stored.deskPerformanceHintDone === true,
      portraitPacks: Array.isArray(stored.portraitPacks) ? migratePortraitThemes(stored.portraitPacks.filter(isPortraitThemeKey)).slice(0, 200) : stored.agentAvatarDefault === "letter" ? [] : [...DEFAULT_PORTRAIT_THEMES],
      avatarThemes: migrateAvatarThemes(stored.avatarThemes),
      queuePanelFold: migrateQueuePanelFold(stored.queuePanelFold),
      sideMode: migrateSideMode(stored.sideMode),
      ...migrateSidebarRail(stored),
      rowPreview: migrateRowPreview(stored.rowPreview, stored.rowPreviewRev),
      rowPreviewRev: ROW_PREVIEW_REV,
      perfMode: stored.perfMode === "smooth" ? "smooth" : "save",
      keepAliveTier: (KEEP_TIER_PREFS as readonly unknown[]).includes(stored.keepAliveTier) ? (stored.keepAliveTier as KeepTierPref) : "auto",
      keepAliveCustom: migrateKeepCustom(stored.keepAliveCustom, stored.sideKeepHidden),
      servicePins: migrateServicePins(stored.servicePins),
      serviceOpenNew: Array.isArray(stored.serviceOpenNew) ? [...new Set(stored.serviceOpenNew.filter((k: unknown): k is string => typeof k === "string" && k.length > 0 && k.length <= 600))].slice(0, 500) : [],
    };
  } catch {
    return DEFAULTS;
  }
}

/**
 * 后台页面保留 → 自定义 as stored; before it existed, an explicitly chosen 隐藏时保持加载 count (sideKeepHidden other than
 * its default 4; the default itself cannot be told from a choice, so it keeps the tier) becomes the 原生模块 line.
 */
export function migrateKeepCustom(stored: unknown, sideKeepHidden: unknown): KeepCustom {
  if (stored !== undefined) return cleanKeepCustom(stored);
  if (typeof sideKeepHidden === "number" && Number.isFinite(sideKeepHidden) && Math.round(sideKeepHidden) !== 4) {
    const [lo, hi] = KEEP_PAGE_RANGE.native;
    return { classes: { native: { pages: Math.min(hi, Math.max(lo, Math.round(sideKeepHidden))) } } };
  }
  return {};
}

export function setUiPref<K extends keyof UiPrefs>(key: K, value: UiPrefs[K]): void {
  // Host-scoped id lists: the value is the focus host's list (what getUiPrefs shows).
  persist({ ...effective(), [key]: isHostList(key) ? writeList(effective()[key], value as string[], keyFocus()) : value });
}

/** The default of a pref (a settings row's 恢复默认 and 「改过」 mark). */
export function uiPrefDefault<K extends keyof UiPrefs>(key: K): UiPrefs[K] {
  return DEFAULTS[key];
}

export function getUiPrefs(): UiPrefs {
  return current;
}

/** Called after every pref change (shell code outside React: lib/perfMode). Returns the unsubscribe. */
export function subscribeUiPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useUiPrefs(): UiPrefs {
  return useSyncExternalStore(
    subscribeUiPrefs,
    () => current,
    // The same cached snapshot serves server-rendered tests (renderToStaticMarkup).
    () => current,
  );
}

export function toggleFolded(key: string): void {
  const folded = getUiPrefs().foldedGroups;
  setUiPref("foldedGroups", folded.includes(key) ? folded.filter((k) => k !== key) : [...folded, key]);
}

/** Adds / removes `id` in a string-list pref of `hostId` (default: the focus host). */
function toggleIn(key: "offlineFoldOpen" | "restOpen" | "foldedProjects" | "starredProjects", id: string, hostId = keyFocus()): void {
  const list = projectList(effective()[key], hostId);
  persist({ ...effective(), [key]: writeList(effective()[key], list.includes(id) ? list.filter((k) => k !== id) : [...list, id], hostId) });
}

/**
 * A host-keyed list pref as host keys over several hosts (multi-host sidebar), in stored order; a
 * legacy bare id (not claimed yet) stands for that id on each of them.
 */
export function hostListKeys(key: HostList, hostIds: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of effective()[key]) {
    const parsed = parseHostKey(entry);
    if (parsed) {
      if (hostIds.includes(parsed[0])) out.push(entry);
    } else for (const hostId of hostIds) out.push(hostKey(hostId, entry));
  }
  return [...new Set(out)];
}

/** Replace the entries of `hostIds` in a host-keyed list pref with `keys` (host keys, in order); other hosts' stay. */
export function setHostListKeys(key: HostList, hostIds: readonly string[], keys: readonly string[]): void {
  const others = effective()[key].filter((entry) => {
    const parsed = parseHostKey(entry);
    return parsed ? !hostIds.includes(parsed[0]) : !keys.some((k) => parseHostKey(k)?.[1] === entry);
  });
  persist({ ...effective(), [key]: [...others, ...keys] });
}

/** Folds / unfolds a sidebar group by its header (`foldedProjects`); `hostId`: the group's host. */
export function toggleProjectFolded(groupId: string, hostId?: string): void {
  toggleIn("foldedProjects", groupId, hostId);
}

/** Expands / collapses a sidebar group's 「在线空闲 +N」 fold (`restOpen`); `hostId`: the group's host. */
export function toggleRestOpen(groupId: string, hostId?: string): void {
  toggleIn("restOpen", groupId, hostId);
}

/** Expands / collapses a sidebar group's 「离线 +N」 fold (`offlineFoldOpen`); `hostId`: the group's host. */
export function toggleOfflineFoldOpen(groupId: string, hostId?: string): void {
  toggleIn("offlineFoldOpen", groupId, hostId);
}

/** Stars / unstars a project (sidebar group id); `hostId`: the project's host. */
export function toggleStarred(groupId: string, hostId?: string): void {
  toggleIn("starredProjects", groupId, hostId);
}

/** The 个人助理 group's label / look: `null` = back to the term and the default look (恢复默认). */
export function setAssistantsGroup(next: AssistantsGroupPrefs | null): void {
  persist({ ...effective(), sidebarAssistantsGroup: next ? readAssistantsGroupPrefs(next) : {} });
}

/** Rewrites the sidebar views (lib/sidebarViews helpers take the current list, return the next). A deleted active view falls back to 全部. */
export function updateViews(update: (views: readonly SidebarView[]) => SidebarView[]): void {
  const now = effective();
  const views = update(now.sidebarViews);
  persist({ ...now, sidebarViews: views, sidebarView: activeView(views, now.sidebarView)?.id ?? null });
}

/** Shows view `id` on this device (null = 全部); the view left behind becomes the one Mod+Shift+A returns to. */
export function showSidebarView(id: string | null): void {
  const now = effective();
  const next = activeView(now.sidebarViews, id)?.id ?? null;
  const left = activeView(now.sidebarViews, now.sidebarView)?.id ?? null;
  persist({ ...now, sidebarView: next, sidebarViewLast: next ?? left ?? now.sidebarViewLast });
}

/** Mod+Shift+A: a view ⇄ 全部 (lib/sidebarViews toggleViewTarget). */
export function toggleSidebarView(): void {
  const now = effective();
  const target = toggleViewTarget(now.sidebarViews, now.sidebarView, now.sidebarViewLast);
  persist({ ...now, sidebarView: target.active, sidebarViewLast: target.last });
}

/** Rewrites the sidebar sections (lib/sidebarSections helpers take the current list, return the next). */
export function updateSections(update: (sections: readonly SidebarSection[]) => SidebarSection[]): void {
  persist({ ...effective(), sidebarSections: update(effective().sidebarSections) });
}

/** Host keys with known themes only; a single id (before the multi-select) becomes `[id]`, "all" every theme. */
function migrateAvatarThemes(value: unknown): Record<string, AvatarThemeId[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, AvatarThemeId[]> = {};
  for (const [key, themes] of Object.entries(value as Record<string, unknown>)) {
    const ids = parseHostKey(key) ? normalizeAvatarThemes(themes) : null;
    if (ids) out[key] = ids;
  }
  return out;
}

/** This device's 头像主题 for a Profile of `hostId` (older hosts; the one-time import source). */
export function localAvatarThemes(hostId: string, profileId: string): AvatarThemeId[] | null {
  return current.avatarThemes[hostKey(hostId, profileId)] ?? null;
}

/**
 * The owner's 头像主题 for a Profile of `hostId` (hosts-list id): the host's choice when it stores
 * looks (cutex `profile-avatar`; ids this desktop has no pictures for are left out), else this
 * device's; null = by model family.
 */
export function avatarThemesOverride(hostId: string, profileId: string): AvatarThemeId[] | null {
  if (!profileLooksSynced(hostId)) return localAvatarThemes(hostId, profileId);
  return normalizeAvatarThemes(profileLookOf(hostId, profileId)?.appearance.avatarThemes ?? null);
}

/** Single-theme view for the old one-of picker: the theme when exactly one is ticked, else null. */
export function avatarThemeOverride(hostId: string, profileId: string): AvatarThemeId | null {
  const themes = avatarThemesOverride(hostId, profileId);
  return themes?.length === 1 ? themes[0]! : null;
}

/**
 * Sets (one theme or several; an empty list = automatic) / clears (null = automatic, by model family)
 * a Profile's 头像主题: on the host when it stores looks (in the background, shown at once), else on
 * this device.
 */
export function setAvatarThemeOverride(hostId: string, profileId: string, theme: AvatarThemeId | readonly AvatarThemeId[] | null): void {
  const themes = normalizeAvatarThemes(theme);
  if (profileLooksSynced(hostId)) {
    void writeHostThemes(hostId, profileId, themes);
    return;
  }
  setLocalThemes(hostId, profileId, themes);
}

function setLocalThemes(hostId: string, profileId: string, themes: AvatarThemeId[] | null): void {
  const key = hostKey(hostId, profileId);
  if ((stored.avatarThemes[key] ?? null)?.join() === themes?.join()) return;
  const next = { ...stored.avatarThemes };
  if (themes) next[key] = themes;
  else delete next[key];
  persist({ ...stored, avatarThemes: next });
}

async function writeHostThemes(hostId: string, profileId: string, themes: AvatarThemeId[] | null): Promise<boolean> {
  const api = profileLooksApi(hostId);
  if (!api) return false;
  const before = profileLookOf(hostId, profileId)?.appearance.avatarThemes ?? null;
  patchProfileLook(hostId, profileId, { appearance: { avatarThemes: themes } });
  try {
    const detail = await api.patchProfile(profileId, { avatarThemes: themes });
    patchProfileLook(hostId, profileId, { appearance: { avatarThemes: detail.appearance.avatarThemes ?? null } });
    return true;
  } catch {
    patchProfileLook(hostId, profileId, { appearance: { avatarThemes: before } });
    return false;
  }
}

/** One-time per host and run: upload this device's 头像主题 of Profiles a syncing host has none for, then drop the local entry. */
export async function importLocalAvatarThemes(hostId: string, looks: readonly { id: string; appearance: { avatarThemes?: string[] | null } }[]): Promise<void> {
  if (!profileLooksSynced(hostId)) return;
  for (const look of looks) {
    const themes = look.id ? localAvatarThemes(hostId, look.id) : null;
    if (!themes || look.appearance.avatarThemes) continue;
    if (await writeHostThemes(hostId, look.id, themes)) setLocalThemes(hostId, look.id, null);
  }
}

const themesImported = new Set<string>();
onProfileLooksNoted((hostId, looks) => {
  if (themesImported.has(hostId) || !profileLooksSynced(hostId)) return;
  const prefix = hostKey(hostId, "").slice(0, -3); // `["<host>",` of this host's keys
  if (!Object.keys(stored.avatarThemes).some((key) => key.startsWith(prefix))) return;
  themesImported.add(hostId);
  void importLocalAvatarThemes(hostId, looks);
});

/** Host keys with a non-empty session id only. */
function migrateProjectDirectors(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((e): e is [string, string] => !!parseHostKey(e[0]) && typeof e[1] === "string" && !!e[1]));
}

/** Remembers (id) / forgets (null) the Director archived with `projectId` on `hostId`. */
export function setProjectDirector(hostId: string, projectId: string, sessionId: string | null): void {
  const key = hostKey(hostId, projectId);
  if ((stored.projectDirectors[key] ?? null) === sessionId) return;
  const next = { ...stored.projectDirectors };
  if (sessionId) next[key] = sessionId;
  else delete next[key];
  persist({ ...stored, projectDirectors: next });
}

/** Sets / clears (empty) the 本机备注 of `projectId` on `hostId` (lib/projectRemarks sanitises it). */
export function setProjectRemark(hostId: string, projectId: string, text: string): void {
  const next = withRemark(stored.projectRemarks, hostId, projectId, text);
  if (next !== stored.projectRemarks) persist({ ...stored, projectRemarks: next });
}

/** Picks a 独立智能体 group's filter (全部 clears it). `groupId`: the group's id on `hostId`. */
export function setStandaloneFilter(hostId: string, groupId: string, filter: StandaloneFilter): void {
  const key = hostKey(hostId, groupId);
  const value = readStandaloneFilter(filter);
  if ((stored.standaloneFilters?.[key] ?? "all") === value) return;
  const next = { ...stored.standaloneFilters };
  if (value === "all") delete next[key];
  else next[key] = value;
  persist({ ...stored, standaloneFilters: next });
}

/** Sets / clears (null) the 项目图标 of `projectId` on `hostId` (lib/projectIcons sanitises it). */
export function setProjectIcon(hostId: string, projectId: string, icon: ProjectIconChoice | null): void {
  const next = withIcon(stored.projectIcons, hostId, projectId, icon);
  if (next !== stored.projectIcons) persist({ ...stored, projectIcons: next });
}
