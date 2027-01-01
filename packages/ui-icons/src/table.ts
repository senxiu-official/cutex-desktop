// The icon vocabulary (owner + Director 2026-12-03, icon audit): ONE icon per meaning, shared by the desktop renderer
// and cutex-mobile. Pick an icon here by what it means — `ICONS.delegation`, `ICONS.close` — never a lucide name
// chosen on the spot; a new meaning adds a line here. Custom drawings that lucide does not have (the Maid / agent
// marks, host marks, gesture inputs) are built with lucide's `createLucideIcon` next to their component and are not
// listed here. Decisions that settled a split: 委托 = ArrowLeftRight (the nav's), 记忆 = BookMarked.
//
// Families (owner 2026-12-03): a collection / entry icon is derived from its single-item icon — lucide's own plural or
// stacked form of the same glyph, else stackOf / frameOf (derived.tsx) — so 成果 and 成果库, 服务 and 所有服务, 项目 and
// 全部项目 read as one family at a glance. FAMILIES below is the only place a collection icon is chosen.
import {
  Activity, AlarmClock, FilePen, ArrowRight, ClipboardList, Circle, CircleDashed, CircleDot, CircleSlash, File, FileStack, UsersRound, AppWindow, Archive, ArchiveRestore, ArrowLeftRight, ArrowUp, Bell, BellOff, BellRing,
  BookMarked, Check, Cog, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsDownUp, ChevronsUpDown, CircleAlert,
  CircleCheck, CircleHelp, CircleX, Copy, CornerDownLeft, Download, Ellipsis, ExternalLink, Eye, EyeOff, FileText,
  Cpu, Folder, FolderGit2, FolderKanban, Folders, FolderOpen, Globe, History, Image, Hourglass, Inbox, Info, Library, ListChecks, ListFilter, LoaderCircle,
  Crown, LayoutGrid, Link2, Lock, LockOpen, MessageCircleHeart, MessageCircleQuestion, MessageSquare, MessageSquareText, Minus, Moon, NotebookPen, PanelRight, Paperclip, Pause, Pencil,
  Pin, PinOff, Play, Plug, Plus, RefreshCw, RotateCcw, Search, Server, Settings, ShieldAlert, ShieldCheck,
  SlidersHorizontal, Square, Star, StickyNote, TextSearch, Trash2, TriangleAlert, Undo2, Upload, UserPlus, UserRound, Users,
  Compass, Workflow, Wrench, X, BookOpen, Signpost, Box, CirclePause, CircleStop, Code, LogOut, ScrollText, Sparkles, SquareTerminal, Terminal,
  Shapes, ArrowDown, ArrowDownLeft, ArrowDownToLine, ArrowDownUp, ArrowLeftToLine, ArrowUpRight, AtSign, BadgeCheck, BatteryWarning, Bookmark, Boxes, Brain, CalendarCheck, CalendarClock, CalendarDays, Camera, ChartColumn, CircleArrowUp, Cloud, Columns2, Combine, CornerDownRight, CornerUpLeft, Database, Expand, FileArchive, FileClock, FileCode, FileDiff, FileImage, Fingerprint, FolderPlus, Gauge, GitFork, GripVertical, Hand, HardDrive, Headphones, Hash, ImageOff, ImagePlus, KeyRound, Laptop, Layers, LayoutDashboard, Lightbulb, List, ListTodo, LocateFixed, MailCheck, Maximize2, MessageCircle, MessageSquarePlus, MessageSquareQuote, MessagesSquare, Minimize2, Monitor, MonitorSmartphone, Palette, PanelLeft, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, PawPrint, PencilLine, Power, Presentation, Puzzle, QrCode, Repeat, Replace, RotateCw, Rows3, SearchCheck, Send, Share2, Shield, ShieldQuestion, ShieldX, Shrink, Smartphone, Smile, Split, Table2, Target, TextQuote, Ticket, ToggleLeft, ToggleRight, Type, UnfoldVertical, UserMinus, UserX, Volume2, VolumeX, WandSparkles, WifiOff, Zap, type LucideIcon,
  CopyPlus, RefreshCcwDot, ArrowRightToLine, GitBranch, Languages, PanelBottom, IdCard, Scale, SquareUserRound, Mic, PhoneOff,
} from "lucide-react";
import { frameOf, stackOf } from "./derived";
import { ChatPhone, OpenAiBlossom } from "./custom";

/**
 * Single item -> collection. `all` is lucide's plural of the same glyph where it has one (FileStack, UsersRound),
 * else the glyph stacked or framed. Keys: the single meaning; the table gets `<key>` and `<key>s`.
 */
export const FAMILIES = {
  artifact: { one: FileText, all: FileStack, how: "lucide" },
  service: { one: Server, all: stackOf(Server, "Server"), how: "stack" },
  project: { one: FolderKanban, all: stackOf(FolderKanban, "FolderKanban"), how: "stack" },
  delegation: { one: ArrowLeftRight, all: frameOf(ArrowLeftRight, "ArrowLeftRight"), how: "frame" },
  member: { one: UserRound, all: UsersRound, how: "lucide" },
  note: { one: StickyNote, all: stackOf(StickyNote, "StickyNote"), how: "stack" },
  memory: { one: BookMarked, all: stackOf(BookMarked, "BookMarked"), how: "stack" },
} as const satisfies Record<string, { one: LucideIcon; all: LucideIcon; how: "lucide" | "stack" | "frame" }>;

/** Options shown side by side in the preview for the owner's pick (not part of the table). */
export const FAMILY_ALTERNATIVES: Record<keyof typeof FAMILIES, { label: string; one: LucideIcon; all: LucideIcon }[]> = {
  artifact: [{ label: "Library（现导航）", one: Library, all: frameOf(Library, "Library") }, { label: "文件叠层", one: File, all: stackOf(File, "File") }],
  service: [{ label: "加框", one: Server, all: frameOf(Server, "Server") }],
  project: [{ label: "Folder / Folders", one: Folder, all: Folders }, { label: "加框", one: FolderKanban, all: frameOf(FolderKanban, "FolderKanban") }],
  delegation: [{ label: "叠层", one: ArrowLeftRight, all: stackOf(ArrowLeftRight, "ArrowLeftRight") }],
  member: [{ label: "叠层", one: UserRound, all: stackOf(UserRound, "UserRound") }],
  note: [{ label: "加框", one: StickyNote, all: frameOf(StickyNote, "StickyNote") }, { label: "NotebookPen（现列表）", one: StickyNote, all: NotebookPen }],
  memory: [{ label: "加框", one: BookMarked, all: frameOf(BookMarked, "BookMarked") }],
};

/** Doing something: buttons and menu items. */
const ACTIONS = {
  close: X,
  add: Plus,
  remove: Minus,
  delete: Trash2,
  archive: Archive,
  unarchive: ArchiveRestore,
  copy: Copy,
  edit: Pencil,
  search: Search,
  filter: ListFilter,
  more: Ellipsis,
  refresh: RefreshCw,
  retry: RotateCcw,
  undo: Undo2,
  openExternal: ExternalLink,
  openWindow: AppWindow,
  openSide: PanelRight,
  pin: Pin,
  unpin: PinOff,
  star: Star,
  send: ArrowUp,
  stop: Square,
  pause: Pause,
  /** A state that is paused (自动休眠已暂停), not the pause action: the bare bars read as empty boxes at xs. */
  paused: CirclePause,
  /** Keep a tab playing after it leaves the screen (正在播放 · 后台播放, owner 2026-11-10); on / off is aria-pressed. */
  backgroundPlay: Headphones,
  /** 语音对话 with an agent (the composer's call button, the call bar). */
  voiceCall: Mic,
  /** 结束通话. */
  voiceEnd: PhoneOff,
  // A service's kind (服务, owner 2026-12-06): the leading icon of every service row and card.
  serviceWeb: Globe,
  serviceWorker: Cpu,
  serviceStatic: FileText,
  serviceExternal: Link2,
  serviceIntegration: Plug,
  serviceContainer: Box,
  serviceOther: CircleHelp,
  play: Play,
  download: Download,
  upload: Upload,
  attach: Paperclip,
  settings: Settings,
  options: SlidersHorizontal,
  show: Eye,
  hide: EyeOff,
  lock: Lock,
  unlock: LockOpen,
  // ── Batch 3 (2026-12-16): meanings that were direct lucide imports, used at two or more places ──
  /** Add / pick an image (cover, avatar, attachment). */
  addImage: ImagePlus,
  /** Take a photo / screenshot. */
  camera: Camera,
  /** Change the model of many agents at once (批量换模型). */
  changeModel: Replace,
  /** Clear a project's Director (清除主管). */
  clearDirector: UserX,
  /** Pick a colour (颜色). */
  color: Palette,
  /** Copy an item's ID (复制 ID). */
  copyId: Hash,
  /** Copy an item's name (复制名称). */
  copyName: Type,
  /** Detach a member from a project (移出项目). */
  detach: UserMinus,
  /** A Director's rotation (主管轮换; owner 2026-12-16: not the 委托 arrows). */
  rotation: RefreshCcwDot,
  /** Copy a setting or account to another host (复制到另一台主机). */
  copyToHost: CopyPlus,
  /** Convert between units or currencies (转换). */
  convert: Replace,
  /** Rewind and edit a sent message (回退并编辑). */
  editResend: PencilLine,
  /** Make a pane take the whole row, the others folded to strips (独占), and its undo. */
  exclusive: Columns2,
  /** Leave fullscreen (退出全屏). */
  exitFullscreen: Shrink,
  /** Fork an agent into a new one from this turn (分叉). */
  fork: GitFork,
  /** Show only this on screen (全屏). */
  fullscreen: Expand,
  /** Fold away the panel on the left edge. */
  hideLeftPanel: PanelLeftClose,
  /** Fold away the panel on the right edge. */
  hideRightPanel: PanelRightClose,
  /** Jump to the source of something (a note's turn, a memo's conversation, a quoted turn). */
  jump: ArrowUpRight,
  /** Show where something already is (在树中定位, 已在 Shelf · 定位). */
  locate: LocateFixed,
  /** Mark as read (标为已读). */
  markRead: MailCheck,
  /** Grow a pane, card or Shelf to fill its row (最大化). */
  maximize: Maximize2,
  /** Mention / reference something in the composer (@). */
  mention: AtSign,
  /** Move an item one place up in an ordered list (上移; not `send`, UI audit P1-13). */
  moveUp: ArrowUp,
  /** Move an item one place down in an ordered list (下移). */
  moveDown: ArrowDown,
  /** Move a pane one column to the left / back to the main desk. */
  moveLeft: ArrowLeftToLine,
  /** Move a pane one column to the right. */
  moveRight: ArrowRightToLine,
  /** Deliver at the next turn instead of now (下一回合发送). */
  moveNextTurn: ArrowDownToLine,
  /** Create / add a folder: a new sidebar section, a launch root (新建分组). */
  newFolder: FolderPlus,
  /** Turn something on or off: start / stop an agent's runtime, stop idle agents, close a desktop, enable / disable an assistant. */
  power: Power,
  /** Present a page full screen to an audience (演示). */
  present: Presentation,
  /** Quote / insert into the composer (引用到输入框, 插入到输入框, 批注). */
  quote: MessageSquareQuote,
  /** Reopen something closed or dropped (重新打开备忘). */
  reopen: CornerUpLeft,
  /** Restart an agent's runtime (重启). */
  restart: RotateCw,
  /** Shrink back from a grown state (还原 / 收起 / 浮动). */
  restoreSize: Minimize2,
  /** Return to where you were before a jump (返回原处, 回到讲稿). */
  returnBack: CornerUpLeft,
  /** Rewind to here, files included (回退到这里（含文件）). */
  revertFiles: FileClock,
  /** Rewrite / refine the composer's text (提示词增强). */
  rewrite: WandSparkles,
  /** Share outward: system share sheet, a page shared to every conversation. */
  share: Share2,
  /** Keep only the Shelf open beside the conversation (只看 Shelf). */
  shelfOnly: PanelRightOpen,
  /** Open the panel on the left edge (sidebar, left Shelf rail). */
  showLeftPanel: PanelLeftOpen,
  /** Open the panel on the right edge (right Shelf rail). */
  showRightPanel: PanelRightOpen,
  /** Split a card / page into a new pane (拆到新窗格). */
  split: Split,
  /** Steer a running turn: insert before its next tool call (插话). */
  steer: CornerDownRight,
  /** Swap two areas' places (portrait: conversation and Shelf on top). */
  swap: ArrowDownUp,
  /** A menu toggle that is off. */
  switchOff: ToggleLeft,
  /** A menu toggle that is on. */
  switchOn: ToggleRight,
  /** Scroll a conversation to its newest end (回到底部). */
  toLatest: ArrowDown,
  /** Move the Shelf to the left side of the window (its right-side twin stays openSide). */
  toLeftSide: PanelLeft,
  /** Show hidden unchanged lines in a diff. */
  unfoldLines: UnfoldVertical,
  /** Upgrade / update (app update, runtime upgrade). */
  upgrade: CircleArrowUp,
} as const satisfies Record<string, LucideIcon>;

/** Disclosure and direction: expand / fold, back / forward. */
const DISCLOSURE = {
  expand: ChevronDown,
  collapsed: ChevronRight,
  forward: ChevronRight,
  back: ChevronLeft,
  up: ChevronUp,
  expandAll: ChevronsUpDown,
  collapseAll: ChevronsDownUp,
  /** A link's tail: 「全部 →」, 「在项目里编辑 →」 (batch 2: the typed → became this). */
  go: ArrowRight,
  /** From one thing to another in a row: 「A → B」 (a rename, a route, who sent to whom). */
  to: ArrowRight,
  // ── Batch 3 (2026-12-16): meanings that were direct lucide imports, used at two or more places ──
  /** Show as cards (view switch). */
  cardsView: Rows3,
  /** Drag to reorder (the grip; GripHorizontal for vertical lists). */
  dragHandle: GripVertical,
  /** Show as a list (view switch). */
  listView: List,
  /** The preview pane sits under the list (文件浏览). */
  previewBelow: PanelBottom,
} as const satisfies Record<string, LucideIcon>;

/** How something stands. A coloured status glyph (the services circles, delegation states) is drawn separately. */
const STATES = {
  checked: Check,
  ok: CircleCheck,
  failed: CircleX,
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
  help: CircleHelp,
  loading: LoaderCircle,
  waiting: Hourglass,
  /** A lower-priced period of a provider (DeepSeek off-peak, owner 2026-12-11). */
  offPeak: Moon,
  secure: ShieldCheck,
  insecure: ShieldAlert,
  muted: BellOff,
  /** A run's states (workflow runs, steps; batch 2: the typed ○ ● ◌ became these). */
  pending: Circle,
  running: CircleDot,
  stopped: CircleDashed,
  rejected: CircleSlash,
  /** A step that needed a repair pass (workflow steps). */
  repaired: Wrench,
  /** A tool call in a one-line activity preview (MCP or dynamic tool; was a typed ⚙). */
  tool: Cog,
  /** Two things joined both ways (two sites sharing a login). */
  linked: Link2,
  /** A model cannot see an image it was given (owner-attachment-forward: 此模型无法看图). */
  cannotSee: EyeOff,
  // ── Batch 3 (2026-12-16): meanings that were direct lucide imports, used at two or more places ──
  /** An approval or auto-review waiting / uncertain (待审批). */
  approvalPending: ShieldQuestion,
  /** An approval refused / a safety block dismissed (已拒绝). */
  denied: ShieldX,
  /** Fast mode / a faster speed tier. */
  fast: Zap,
  /** An image that failed to load. */
  imageUnavailable: ImageOff,
  /** Stored on this desktop only (本机 / 本地桌面应用). */
  local: Monitor,
  /** A setting whose scope is mixed (混合设置: part local, part host). */
  mixed: Layers,
  /** Host offline / unreachable. */
  offline: WifiOff,
  /** A quota ran out; continue when it resets (额度用尽). */
  quotaLow: BatteryWarning,
  /** Settings synced to the memory host (已同步). */
  synced: Cloud,
} as const satisfies Record<string, LucideIcon>;

/** The things and places of cutex that come one / many (nav entries, page titles, rows that name a kind). */
const COLLECTIONS = {
  artifact: FAMILIES.artifact.one, artifacts: FAMILIES.artifact.all,
  service: FAMILIES.service.one, services: FAMILIES.service.all,
  project: FAMILIES.project.one, projects: FAMILIES.project.all,
  delegation: FAMILIES.delegation.one, delegations: FAMILIES.delegation.all,
  member: FAMILIES.member.one, members: FAMILIES.member.all,
  note: FAMILIES.note.one, notes: FAMILIES.note.all,
  memory: FAMILIES.memory.one, memories: FAMILIES.memory.all,
} as const satisfies Record<string, LucideIcon>;

/** The other things and places of cutex. */
const AREAS = {
  owner: UserRound,
  message: MessageSquareText,
  incomingReview: Inbox,
  /** A 留言 that does not wake its reader (agent_tell note): the same bubble, without the lines (owner 2026-12-05). */
  messageNote: MessageSquare,
  peer: Globe,
  browser: Globe,
  workflow: Workflow,
  alarm: AlarmClock,
  notification: Bell,
  notificationUrgent: BellRing,
  task: ListChecks,
  approvals: ShieldCheck,
  mcp: Plug,
  folder: Folder,
  folderOpen: FolderOpen,
  /** 独立工作树 (cutex managed-worktrees): an agent working in its own checkout of the project's repository. */
  worktree: FolderGit2,
  /** A git branch (the conversation header's branch). */
  branch: GitBranch,
  file: File,
  history: History,
  /** 消息搜索 (owner 2026-12-05): the page that searches every conversation's message history — its Rail / ＋ / 更多 icon. */
  messageSearch: TextSearch,
  /** The interface language (界面语言). */
  language: Languages,
  agentCreate: UserPlus,
  /**
   * The 「{{agent}}」 page (owner 2026-12-22: 「图标都换一下，现在看不出来」): an agent in a frame, its own page — not a
   * generic panel. Its tabs (desktop modules/conversation/AgentView) each name what they hold: 进展 `progress`, 要处理
   * `pin`, 委托 `delegation`, 规则 `agentRules`, 用量 `usage`, 信息 `agentInfo`, 管理 `settings`.
   */
  agentView: SquareUserRound,
  /** The agent page's 规则: what the agent is for and may do (职责, 角色, 自动审批, 工具, 始终允许, 额度). */
  agentRules: Scale,
  /** The agent page's 信息: who the agent is (名称, 徽章, 备注, 头像). */
  agentInfo: IdCard,
  overview: LayoutGrid,
  /** 项目议程 (module agenda): a project's directions, each with its goal and where it stands (目标 is the goal module's Target). */
  agenda: Signpost,
  /** 快捷导航 (Settings): what you want to do, and the way to its setting. */
  quickNav: Compass,
  director: Crown,
  answer: CornerDownLeft,
  /** A personal assistant's request to its Director (#request vN rows; Director 2026-12-05: not the ↵ arrow). */
  request: ClipboardList,
  question: MessageCircleQuestion,
  progress: Activity,
  /** An image in a message (an owner's image, one a Director forwarded). */
  image: Image,
  /** An image's stable reference (cutex:attachment/…), the thing the owner copies to have it forwarded. */
  imageRef: Link2,
  /**
   * What an agent's tool call did, for the tools without a row of their own (Claude Code's Skill, PowerShell …; desktop
   * modules/conversation ClaudeToolRow, owner 2026-12-05).
   */
  toolCommand: SquareTerminal,
  toolSkill: Sparkles,
  toolSlashCommand: Terminal,
  toolOutput: ScrollText,
  toolStop: CircleStop,
  toolCode: Code,
  toolNotebook: BookOpen,
  toolPlanExit: LogOut,
  /** A chat app's own page (WhatsApp on the Shelf, owner 2026-12-04): a bubble with a handset (custom.tsx). */
  chatApp: ChatPhone,
  /** 聊天气泡 (owner 2026-12-07, module chat-bubbles): decorated bubbles for the owner's and the assistants' messages. */
  chatBubble: MessageCircleHeart,
  /** ChatGPT's own Shelf page and launcher (owner 2026-12-05): the OpenAI blossom as line art (custom.tsx, Tabler, MIT). */
  chatgpt: OpenAiBlossom,
  /** An agent's runtime whose own logo the desktop does not have (the conversation header's runtime mark, owner 2026-12-05). */
  runtime: Cpu,
  // ── Batch 3 (2026-12-16): meanings that were direct lucide imports, used at two or more places ──
  /** A Profile that signs in with an account rather than an API key. */
  accountLogin: BadgeCheck,
  /** Everything of one kind together (全部助理). */
  all: Layers,
  /** Every host together (全部主机). */
  allHosts: MonitorSmartphone,
  /** A pinned app page tile (home dock / tiles). */
  appPage: LayoutDashboard,
  /** Appearance / theme settings (外观). */
  appearance: Palette,
  /** Artifact kind: data. */
  artifactData: Database,
  /** Artifact kind: figure. */
  artifactFigure: ChartColumn,
  /** Artifact kind: handoff. */
  artifactHandoff: Send,
  /** Artifact kind: table. */
  artifactTable: Table2,
  /** An avatar (头像). */
  avatar: Smile,
  /** 头像方式 「当前风格」: the avatar the theme's style draws (编辑信息, owner 2026-12-18). */
  avatarStyle: Shapes,
  /** 头像方式 「拟人 / 主管头像」: a drawn portrait. */
  avatarPortrait: UserRound,
  /** A bookmark (书签). */
  bookmark: Bookmark,
  /** The browser handed to an agent. */
  browserGrant: Hand,
  /** A calendar event (日历). */
  calendarEvent: CalendarDays,
  /** A computer / desktop app (device). */
  computer: Laptop,
  /** A secret that grants access: API key, password, token, SSH key, access rights. */
  credential: KeyRound,
  /** Reset credits. */
  credits: Ticket,
  /** The desk pet module. */
  deskPet: PawPrint,
  /** The home desktop surface (桌面) and its settings. */
  desktop: Monitor,
  /** The owner's devices / handled on another device. */
  devices: MonitorSmartphone,
  /** Changes / a diff (查看改动). */
  diff: FileDiff,
  /** File kind: archive. */
  fileKindArchive: FileArchive,
  /** File kind: code / script. */
  fileKindCode: FileCode,
  /** File kind: image. */
  fileKindImage: FileImage,
  /** File kind: a document / text. */
  fileKindDoc: FileText,
  /** A goal (目标; goal module). */
  goal: Target,
  /** Access granted to another agent through a mention (提及授权). */
  grant: Share2,
  /** The browser tabs one agent holds (浏览器 · 它控制的标签). */
  heldTabs: Layers,
  /** A host group (主机分组). */
  hostGroup: Layers,
  /** A person's / device's key fingerprint. */
  identityKey: Fingerprint,
  /** Came in: a received message / an ask or result that arrived (收到). */
  inbound: ArrowDownLeft,
  /** The owner's memos (备忘 / owner pins). */
  memo: Bookmark,
  /** A project operator (运维). */
  operator: Shield,
  /** Went out: a sent message / an ask sent to another agent (发出). */
  outbound: ArrowUpRight,
  /** A phone (device, device token). */
  phone: Smartphone,
  /** An agent's plan / plan mode (计划). */
  plan: NotebookPen,
  /** An add-on: a runtime plugin, an external component. */
  plugin: Puzzle,
  /** An agent Profile (启动配置). */
  profile: Boxes,
  /** A project being created / to create. */
  projectCreate: FolderPlus,
  /** A project's overview page (项目视图). */
  projectView: LayoutDashboard,
  /** A projected conversation (投影). */
  projection: MessagesSquare,
  /** Pair by QR code. */
  qrCode: QrCode,
  /** A quick chat (快聊). */
  quickChat: MessageSquarePlus,
  /** Quota left (额度). */
  quota: Gauge,
  /** An agent's reasoning / thinking. */
  reasoning: Brain,
  /** A recurring request / template (周期模板). */
  recurring: Repeat,
  /** Review mode entered in a conversation. */
  reviewMode: SearchCheck,
  /** A schedule / scheduled template (日程). */
  schedule: CalendarClock,
  /** Shelf mixes pages from several sources. */
  shelfMixing: Combine,
  /** A side chat (旁聊). */
  sideChat: MessageCircle,
  /** A page of the Shelf / side area (页面). */
  sidePage: Layers,
  /** Playing audio. */
  sound: Volume2,
  /** Audio muted (static bell muted stays `muted`). */
  soundOff: VolumeX,
  /** A group of an agent's work steps (earlier steps). */
  steps: Layers,
  /** A disk / storage location (drive roots, 存储 settings). */
  storage: HardDrive,
  /** A tip / guide / explanation (提示, 指南, 解释). */
  tip: Lightbulb,
  /** A personal assistant's Today view (今日). */
  today: CalendarCheck,
  /** A to-do memo (owner pin kind todo). */
  todo: ListTodo,
  /** Peek at an earlier turn. */
  turnPeek: TextQuote,
  /** Usage statistics (用量). */
  usage: ChartColumn,
} as const satisfies Record<string, LucideIcon>;

export const ICON_GROUPS = { actions: ACTIONS, disclosure: DISCLOSURE, states: STATES, collections: COLLECTIONS, areas: AREAS } as const;

type Keys<T> = { [G in keyof T]: keyof T[G] }[keyof T];

export type IconName = Keys<typeof ICON_GROUPS> & string;

/** Every meaning, one flat table (keys are unique across groups — desktop test/iconVocabulary.test.ts). */
export const ICONS: Readonly<Record<IconName, LucideIcon>> = {
  ...ACTIONS, ...DISCLOSURE, ...STATES, ...COLLECTIONS, ...AREAS,
};

/**
 * The conversation's events (历史 / 接下来 / 通知 rows): one icon per kind of event, from the table above. The event
 * vocabulary's own module (renderer lib/eventIcons) maps its rows to these keys.
 */
export const EVENT_ICONS = {
  message: AREAS.message,
  messageNote: AREAS.messageNote,
  /** A cutex notice nothing needs to act on (项目记忆索引已更新 …): one grey line. */
  systemNotice: STATES.info,
  peerMessage: AREAS.peer,
  delegation: COLLECTIONS.delegation,
  /** A delegation's result: the delegation's own icon, not a direction arrow (owner 2026-12-05). */
  delegationAnswer: COLLECTIONS.delegation,
  delegationQuestion: AREAS.question,
  delegationState: AREAS.progress,
  task: AREAS.task,
  alarm: AREAS.alarm,
  ownerNotice: AREAS.notification,
  ownerNoticeUrgent: AREAS.notificationUrgent,
  memory: COLLECTIONS.memory,
  note: COLLECTIONS.note,
  artifact: COLLECTIONS.artifact,
  service: COLLECTIONS.service,
  agentCreate: AREAS.agentCreate,
  agentArchive: ACTIONS.archive,
  read: AREAS.file,
} as const satisfies Record<string, LucideIcon>;

export type EventIconKind = keyof typeof EVENT_ICONS;

/**
 * Tool rows (desktop timeline + phone agent chat), by the word ids of the shared tool-row module (cutex-client
 * toolRows): a timeline item's kind (`toolItemKind`), a Claude tool's word id (`claude.<kind>`, read / search …). The
 * subagent mark is the desktop's own drawing and stays there.
 */
export const TOOL_ICONS = {
  command: SquareTerminal,
  fileChange: FilePen,
  mcp: Wrench,
  web: Globe,
  imageView: ICONS.image,
  other: Wrench,
  read: BookOpen,
  search: Search,
  tools: Wrench,
  taskStop: CircleStop,
  webSearch: Search,
  webPage: Globe,
  "claude.skill": ICONS.toolSkill,
  "claude.slashCommand": ICONS.toolSlashCommand,
  "claude.shellOutput": ICONS.toolOutput,
  "claude.shellKill": ICONS.toolStop,
  "claude.shell": ICONS.toolCommand,
  "claude.askUser": ICONS.question,
  "claude.lsp": ICONS.toolCode,
  "claude.notebookRead": ICONS.toolNotebook,
  "claude.mcpResources": ICONS.file,
  "claude.mcpResource": ICONS.file,
  "claude.planExit": ICONS.toolPlanExit,
} as const satisfies Record<string, LucideIcon>;

export type ToolIconKind = keyof typeof TOOL_ICONS;
