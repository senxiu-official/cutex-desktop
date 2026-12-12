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
  Cpu, Folder, FolderGit2, FolderKanban, Folders, FolderOpen, Globe, History, Image, Hourglass, Info, Library, ListChecks, ListFilter, LoaderCircle,
  Crown, LayoutGrid, Link2, Lock, LockOpen, MessageCircleHeart, MessageCircleQuestion, MessageSquare, MessageSquareText, Minus, Moon, NotebookPen, PanelRight, PanelsTopLeft, Paperclip, Pause, Pencil,
  Pin, PinOff, Play, Plug, Plus, RefreshCw, RotateCcw, Search, Server, Settings, ShieldAlert, ShieldCheck,
  SlidersHorizontal, Square, Star, StickyNote, TextSearch, Trash2, TriangleAlert, Undo2, Upload, UserPlus, UserRound, Users,
  Workflow, Wrench, X, BookOpen, Signpost, Box, CirclePause, CircleStop, Code, LogOut, ScrollText, Sparkles, SquareTerminal, Terminal, type LucideIcon,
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
  file: File,
  history: History,
  /** 消息搜索 (owner 2026-12-05): the page that searches every conversation's message history — its Rail / ＋ / 更多 icon. */
  messageSearch: TextSearch,
  agentCreate: UserPlus,
  agentView: PanelsTopLeft,
  overview: LayoutGrid,
  /** 项目议程 (module agenda): a project's directions, each with its goal and where it stands (目标 is the goal module's Target). */
  agenda: Signpost,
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
