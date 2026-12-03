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
  Activity, AlarmClock, ArrowRight, Circle, CircleDashed, CircleDot, CircleSlash, File, FileStack, UsersRound, AppWindow, Archive, ArchiveRestore, ArrowLeftRight, ArrowUp, Bell, BellOff, BellRing,
  BookMarked, Check, Cog, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsDownUp, ChevronsUpDown, CircleAlert,
  CircleCheck, CircleHelp, CircleX, Copy, CornerDownLeft, Download, Ellipsis, ExternalLink, Eye, EyeOff, FileText,
  Folder, FolderKanban, Folders, FolderOpen, Globe, History, Image, Hourglass, Info, Library, ListChecks, ListFilter, LoaderCircle,
  Crown, LayoutGrid, Link2, Lock, LockOpen, MessageCircleQuestion, MessageSquareText, Minus, NotebookPen, PanelRight, PanelsTopLeft, Paperclip, Pause, Pencil,
  Pin, PinOff, Play, Plug, Plus, RefreshCw, RotateCcw, Search, Server, Settings, ShieldAlert, ShieldCheck,
  SlidersHorizontal, Square, Star, StickyNote, Trash2, TriangleAlert, Undo2, Upload, UserPlus, UserRound, Users,
  Workflow, Wrench, X, type LucideIcon,
} from "lucide-react";
import { frameOf, stackOf } from "./derived";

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
  file: File,
  history: History,
  agentCreate: UserPlus,
  agentView: PanelsTopLeft,
  overview: LayoutGrid,
  director: Crown,
  answer: CornerDownLeft,
  question: MessageCircleQuestion,
  progress: Activity,
  /** An image in a message (an owner's image, one a Director forwarded). */
  image: Image,
  /** An image's stable reference (cutex:attachment/…), the thing the owner copies to have it forwarded. */
  imageRef: Link2,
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
  peerMessage: AREAS.peer,
  delegation: COLLECTIONS.delegation,
  delegationAnswer: AREAS.answer,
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
