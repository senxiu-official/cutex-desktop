// 自动 page icons from a pane's title (lib/shelfIcons pageGlyph; owner 2026-12-16): content words and file types, kept
// out of the Shelf shell files (they name no feature).
/**
 * 自动 from what the pane shows (owner 2026-12-16: two service pages both drew the generic window icon): words in its
 * title, then a file name's type. Ids of the shared set; the first entry whose word is in the title wins. ASCII words
 * match whole words only (「map」 is not in 「bitmap」).
 */
const TITLE_WORDS: readonly (readonly [string, readonly string[]])[] = [
  ["cpu", ["硬件", "处理器", "显卡", "hardware", "cpu", "gpu"]],
  ["activity", ["监控", "资源", "状态", "负载", "monitor", "status", "resources", "metrics", "uptime"]],
  ["database", ["数据库", "database", "sql", "sqlite"]],
  ["server", ["服务器", "server"]],
  ["terminal", ["终端", "命令行", "terminal", "console", "shell"]],
  ["chart-column", ["图表", "统计", "仪表盘", "看板", "报表", "dashboard", "chart", "stats", "analytics"]],
  ["calendar", ["日历", "日程", "calendar", "schedule"]],
  ["mail", ["邮件", "邮箱", "mail", "email", "inbox"]],
  ["map", ["地图", "map", "maps"]],
  ["music", ["音乐", "歌", "music", "audio"]],
  ["video", ["视频", "video"]],
  ["image", ["图片", "照片", "海报", "相册", "image", "photo", "photos", "poster", "gallery"]],
  ["book-open", ["文档", "手册", "docs", "documentation", "manual", "wiki"]],
  ["notebook", ["笔记", "notes", "notebook"]],
  ["list-todo", ["待办", "任务", "todo", "tasks"]],
  ["test-tubes", ["测试", "实验", "test", "tests", "lab"]],
  ["settings", ["设置", "配置", "settings", "config"]],
  ["git-branch", ["git", "github", "gitlab"]],
  ["bot", ["机器人", "bot"]],
  ["presentation", ["幻灯片", "演示", "slides", "presentation"]],
  ["languages", ["翻译", "translate", "translation"]],
];
/** A file name's type → icon (成果 panes show the file's name). */
const FILE_TYPES: readonly (readonly [string, readonly string[]])[] = [
  ["image", ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"]],
  ["video", ["mp4", "webm", "mov", "mkv"]],
  ["music", ["mp3", "wav", "flac", "ogg", "m4a"]],
  ["chart-column", ["csv", "tsv", "xlsx", "xls"]],
  ["presentation", ["pptx", "ppt", "key"]],
  ["file-text", ["pdf", "md", "txt", "docx", "doc", "rtf"]],
  ["code", ["html", "htm", "js", "ts", "tsx", "py", "rs", "json"]],
];

const ascii = /^[a-z0-9]+$/;
const wordIn = (title: string, word: string) => (ascii.test(word) ? new RegExp(`(^|[^a-z0-9])${word}($|[^a-z0-9])`).test(title) : title.includes(word));

/** The shared icon id a pane title names (a file type, else a word), or null. */
export function autoIconId(title: string | null | undefined): string | null {
  const t = title?.trim().toLowerCase();
  if (!t) return null;
  const ext = /\.([a-z0-9]{1,5})(?:\s+v\d+)?$/.exec(t)?.[1];
  if (ext) for (const [id, exts] of FILE_TYPES) if (exts.includes(ext)) return id;
  for (const [id, words] of TITLE_WORDS) if (words.some((w) => wordIn(t, w))) return id;
  return null;
}
