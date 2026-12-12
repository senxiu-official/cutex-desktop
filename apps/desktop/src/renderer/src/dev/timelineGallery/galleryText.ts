// 时间线条目全览: the page's own words (a dev page: not in the app catalogs), zh and en.
import type { GalleryCase } from "./types";

export type GalleryLang = "zh" | "en";

const ZH = {
  title: "时间线条目全览",
  count: (n: number, all: number) => (n === all ? `${all} 项` : `${n} / ${all} 项`),
  light: "浅色", dark: "深色", wide: "宽", narrow: "窄",
  both: "两种会话", agent: "普通智能体", pa: "个人助理（气泡）",
  intro: "开场白", introHint: "每个会话开头的随机问候（timeline.intro），默认隐藏",
  all: "全部", filter: "筛选：类型、状态、组件…", loading: "正在准备模拟主机…",
  explain: "说明", worked: "「已工作」行", workedHint: "每个回合上方的「已工作 40s · 时间」一行，默认隐藏", details: "说明", detailsHint: "默认像读一段对话历史一样连续显示；打开后每项分开，中间一栏写条目、状态和渲染组件", more: "详情", onlyAgent: "只出现在普通智能体的对话里", onlyPa: "只出现在个人助理的对话里",
  group: { core: "基础条目", cutex: "cutex 工具", received: "外来消息", module: "模块专用行", session: "会话级行" } satisfies Record<GalleryCase["group"], string>,
};

const EN: typeof ZH = {
  title: "Timeline entry gallery",
  count: (n, all) => (n === all ? `${all} cases` : `${n} / ${all} cases`),
  light: "Light", dark: "Dark", wide: "Wide", narrow: "Narrow",
  both: "Both conversations", agent: "Ordinary agent", pa: "Personal assistant (bubbles)",
  intro: "Opening", introHint: "The random greeting at each conversation's start (timeline.intro); hidden by default",
  all: "All", filter: "Filter: type, state, component…", loading: "Preparing the mock host…",
  explain: "What it is", worked: "Turn header", workedHint: "The 「worked 40s · time」 line above each turn; hidden by default", details: "Notes", detailsHint: "By default the cases run on like one conversation's history; turn this on to separate them with a middle column naming entry, state and renderer", more: "More", onlyAgent: "Only in an ordinary agent's conversation", onlyPa: "Only in a personal assistant's chat",
  group: { core: "Core entries", cutex: "cutex tools", received: "Received messages", module: "Module rows", session: "Session rows" },
};

export const galleryText = (lang: GalleryLang): typeof ZH => (lang === "zh" ? ZH : EN);
