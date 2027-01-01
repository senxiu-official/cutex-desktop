// 快捷导航 (owner 2026-12-28): what people want to do in Settings, said their way, and where each thing is. One list for two
// places: the page 快捷导航 (components/settings/QuickNavPage) and the top of settings search (components/Settings).
// Pure data and matching, no React; lib/quickNavView turns goals into labels, reasons and navigation.
//
// A new settings page needs an intent here, or a written reason in test/settingsIntents.test.ts; the same test checks that
// every goal exists. When someone reports a wording that search does not find, add it to `words` and to that test.
import type { SettingsTab } from "../store"; // type only (erased)
import type { MessageKey } from "../i18n"; // type only (erased)
import type { AgentPageTab } from "./agentPageState"; // type only (erased)

export type IntentGoal =
  /** A settings page, or a card on it (an anchor of the settings search index). `focus`: also open this part of the page. */
  | { kind: "settings"; page: SettingsTab; anchor?: string; focus?: string }
  /** 账号 › 新建. */
  | { kind: "newAccount" }
  /** A card of one account's page: the account is asked first. `card`: the same card in the search index. */
  | { kind: "account"; anchor: string; card: string }
  /** The 项目 page, outside Settings. */
  | { kind: "projects" }
  /** A tab of the open agent's page, outside Settings: what is set per agent. */
  | { kind: "agentPage"; tab: Extract<AgentPageTab, "rules"> };

/** The first goal that can be opened is used (a host shows one card or the other). */
export type IntentGoals = readonly [IntentGoal, ...IntentGoal[]];
export interface IntentAnswer { id: string; label: MessageKey; note?: MessageKey; goals: IntentGoals }

export interface SettingsIntent {
  id: string;
  label: MessageKey;
  note?: MessageKey;
  /** What people type for it: Chinese and English, lower case. An English word of 4+ letters also matches longer forms. */
  words: readonly string[];
  /** Either it goes straight there, or it asks (`ask`) and each answer goes somewhere. */
  goals?: IntentGoals;
  ask?: MessageKey;
  answers?: readonly IntentAnswer[];
  /** `search`: found by settings search only, not on the page 快捷导航 (too fine for it). `hidden`: nowhere for now. */
  show?: "search" | "hidden";
}

export interface SettingsIntentGroup { id: string; label: MessageKey; intents: readonly SettingsIntent[] }

/**
 * 「用手机连接」 waits for the phone app's release (owner 2026-12-29). When it is out: set this to true, nothing else.
 */
const PHONE_APP_RELEASED: boolean = false;

const at = (page: SettingsTab, anchor?: string): IntentGoals => [{ kind: "settings", page, anchor }];

export const SETTINGS_INTENTS: readonly SettingsIntentGroup[] = [
  { id: "account", label: "quickNav.group.account", intents: [
    { id: "login", label: "quickNav.login", goals: [{ kind: "newAccount" }],
      words: ["登录", "登陆", "登入", "账号", "账户", "帐号", "订阅", "会员", "中转", "密钥", "秘钥", "绑定", "api", "key", "token", "claude", "chatgpt", "gpt", "openai", "anthropic", "kimi", "deepseek", "gemini", "sign in", "signin", "log in", "login", "logged in", "account", "subscription", "relay"] },
    { id: "quota", label: "quickNav.quota", note: "quickNav.quota.note", goals: at("usage"),
      words: ["额度", "限额", "配额", "用量", "剩余", "剩多少", "还剩", "还能用", "用完", "用光", "用超", "上限", "重置", "quota", "limit", "remaining", "left", "usage", "allowance", "run out", "used up", "reset",
        // What was spent is on the same page (owner 2026-12-29: one entry).
        "花了", "花费", "花销", "开销", "多少钱", "钱", "费用", "账单", "消费", "价格", "扣费", "贵", "spend", "spent", "cost", "bill", "price", "money", "charge", "expense", "dollar", "burned", "paid", "how much"] },
    { id: "quotaContinue", label: "quickNav.quotaContinue", note: "quickNav.quotaContinue.note", goals: at("defaults", "quotaContinue"),
      // 全局 → 账号 → 智能体: this is the global switch; one agent's own choice (and its 额度守卫) is `autoContinue`. No word is shared.
      words: ["自动继续", "额度用完后", "额度用完后自动继续", "用完后继续", "撞限额", "限额后继续", "重置后继续", "继续干活", "continue after", "usage limit", "auto continue", "after usage limit", "after the limit", "keep going"] },
    { id: "context", label: "quickNav.context", ask: "quickNav.context.ask",
      answers: [{ id: "account", label: "quickNav.proxy.account", goals: [{ kind: "account", anchor: "models", card: "profile-models" }] }],
      words: ["上下文", "窗口大小", "1m", "200k", "百万", "记不住", "记住更多", "记更多", "忘记前面", "忘了前面", "记忆长度", "压缩", "对话长度", "太长", "context", "window size", "compact", "token limit", "token window", "forget", "longer memory"] },
    { id: "defaultModel", label: "quickNav.defaultModel", goals: at("defaults", "newAgent"),
      words: ["默认", "模型", "新建", "新智能体", "推理强度", "换模型", "默认模型", "每次新开", "优先用", "以后都用", "重新选", "default", "model", "new agent", "start with", "reasoning", "effort"] },
  ] },
  { id: "update", label: "quickNav.group.update", intents: [
    { id: "updateApp", label: "quickNav.updateApp", ask: "quickNav.updateApp.ask", answers: [
        { id: "desktop", label: "quickNav.updateApp.desktop", note: "quickNav.updateApp.desktop.note", goals: at("updates", "updates") },
        { id: "host", label: "quickNav.updateApp.host", note: "quickNav.updateApp.host.note", goals: at("backend", "update") },
        { id: "rollback", label: "quickNav.updateApp.rollback", goals: at("backend", "rollback") },
      ],
      words: ["升级", "更新", "新版", "最新版", "版本", "版本号", "旧版", "旧版本", "老版本", "上一版", "上个版本", "退回", "回退", "回滚", "降级", "还原", "cutex", "软件更新", "检查更新", "更新应用", "update", "upgrade", "version", "newer", "roll back", "rollback", "downgrade", "revert", "previous version", "previous release", "older release", "latest release", "older version", "old version"] },
    { id: "updateAgent", label: "quickNav.updateAgent", goals: at("runtime", "runtimes.installed"),
      words: ["升级", "更新", "安装", "装", "codex", "claude code", "claude", "kimi", "antigravity", "dsh", "后端", "运行时", "智能体程序", "命令行", "cli", "update", "upgrade", "install", "runtime", "agent program",
        // What the programs report is on this page too.
        "遥测", "隐私", "上报", "telemetry", "privacy"] },
    { id: "slow", label: "quickNav.slow", goals: at("updates", "diagnostics"),
      words: ["卡顿", "卡死", "卡住", "很卡", "太卡", "好卡", "有点卡", "特别卡", "一直卡", "老卡", "卡得", "卡了", "慢", "变慢", "报错", "出错", "错误", "日志", "闪退", "崩溃", "死机", "没反应", "无响应", "打不开", "故障", "诊断", "bug", "坏了", "出问题", "slow", "lag", "laggy", "error", "log", "logs", "crash", "freeze", "frozen", "stuck", "crawling", "failing", "keeps failing", "hang", "broken", "diagnostic", "not responding", "bug report", "troubleshoot"] },
    { id: "startup", label: "quickNav.startup", goals: at("general", "window"),
      words: ["开机", "自启", "自启动", "自动启动", "开机启动", "托盘", "后台运行", "后台", "关闭窗口", "关掉窗口", "关窗口", "关了窗口", "退出", "最小化", "startup", "start up", "boot", "tray", "background", "launch", "autostart", "auto start", "at login", "launch at login", "keep running", "close the window", "closing the window", "start with windows", "start with my", "log on"] },
    { id: "uninstall", label: "quickNav.uninstall", note: "quickNav.uninstall.note", goals: at("about", "uninstall"),
      words: ["卸载", "卸掉", "卸了", "删掉cutex", "删除cutex", "移除cutex", "不想用了", "uninstall", "remove cutex", "delete cutex", "get rid of cutex"] },
  ] },
  { id: "network", label: "quickNav.group.network", intents: [
    { id: "proxy", label: "quickNav.proxy", ask: "quickNav.proxy.ask", answers: [
        { id: "host", label: "quickNav.proxy.host", note: "quickNav.proxy.host.note", goals: at("proxy", "proxy.host") },
        { id: "account", label: "quickNav.proxy.account", goals: [{ kind: "account", anchor: "proxy", card: "profile-proxy" }] },
        { id: "desktop", label: "quickNav.proxy.desktop", goals: at("proxy", "proxy.update") },
        { id: "browser", label: "quickNav.proxy.browser", goals: at("browser", "browser-egress") },
      ],
      words: ["代理", "网络", "联网", "上网", "vpn", "梯子", "翻墙", "科学上网", "魔法", "连不上", "连接失败", "超时", "节点", "clash", "端口", "proxy", "network", "socks", "http proxy", "firewall", "timeout", "time out", "can't connect", "internet", "offline"] },
    { id: "addHost", label: "quickNav.addHost", goals: [{ kind: "settings", page: "hosts", anchor: "hostAdd", focus: "addHost" }],
      words: ["服务器", "远程", "另一台", "别的电脑", "其他电脑", "公司电脑", "家里的电脑", "云主机", "主机", "ssh", "linux", "连接", "添加主机", "server", "remote", "another computer", "another machine", "other computer", "vps", "host", "connect"] },
    { id: "phone", label: "quickNav.phone", show: PHONE_APP_RELEASED ? undefined : "hidden", goals: [{ kind: "settings", page: "access", anchor: "users-devices" }, { kind: "settings", page: "access", anchor: "remote-access.pairing" }],
      words: ["手机", "平板", "配对", "扫码", "二维码", "安卓", "苹果", "移动端", "ipad", "iphone", "android", "phone", "mobile", "tablet", "pair", "qr"] },
    { id: "sync", label: "quickNav.sync", goals: at("me", "settings-sync"),
      words: ["同步", "同步设置", "其他设备", "别的设备", "桌面端设置", "换电脑", "换一台", "换一台电脑", "换台电脑", "设置还一样", "带过去", "两台", "各配一遍", "新电脑", "换了电脑", "换了台", "两台电脑", "沿用", "迁移", "搬到", "备份", "保持一致", "sync", "new computer", "new laptop", "same settings", "preferences", "same preferences", "transfer", "migrate", "backup", "both computers", "across devices", "copy my settings"] },
    { id: "webLogin", label: "quickNav.webLogin", goals: at("browser", "browser-identities"),
      words: ["网站", "网页", "浏览器", "登录过的网站", "登录网站", "网站登录", "登录状态", "登录好的", "登录过", "登录页", "已经登录", "打开网页", "操作网页", "不用再登录", "cookie", "淘宝", "website", "web site", "browser", "site", "sites", "logged in sites", "browser login", "website login", "already signed in", "signed in", "web page"] },
  ] },
  { id: "clean", label: "quickNav.group.clean", intents: [
    { id: "disk", label: "quickNav.disk", goals: at("storage", "storage-cleanup"),
      words: ["硬盘", "磁盘", "c盘", "d盘", "空间", "空间不足", "清理", "占用", "缓存", "垃圾", "满了", "存储", "临时文件", "太占地方", "disk", "space", "storage", "clean", "cache", "drive", "full", "temporary files", "gigabyte"] },
    { id: "archivedProjects", label: "quickNav.archivedProjects", ask: "quickNav.archivedProjects.ask", answers: [
        { id: "size", label: "quickNav.archivedProjects.size", note: "quickNav.archivedProjects.size.note", goals: at("storage", "storage-archived-workspaces") },
        { id: "delete", label: "quickNav.archivedProjects.delete", note: "quickNav.archivedProjects.delete.note", goals: [{ kind: "projects" }] },
        { id: "agent", label: "quickNav.archivedProjects.agent", goals: at("archive", "list") },
      ],
      words: ["清理", "删除", "删掉", "移除", "归档", "已归档", "项目", "归档项目", "归档的项目", "旧项目", "老项目", "项目文件夹", "delete", "remove", "archive", "project", "archived project", "old project", "finished project"] },
    { id: "restore", label: "quickNav.restore", goals: at("archive", "list"),
      words: ["找回", "恢复", "归档", "不见了", "没了", "消失", "不见", "丢了", "误删", "撤销归档", "取消归档", "拿回来", "回来", "restore", "recover", "archive", "unarchive", "get back", "bring back", "missing", "lost", "disappear", "undelete", "gone", "by mistake", "by accident", "want it back"] },
    { id: "idle", label: "quickNav.idle", goals: at("archive", "idle"),
      words: ["很久不用", "好久没用", "很久没用", "长期不用", "长时间不用", "不再用", "不常用", "闲置", "不用的", "僵尸", "占着地方", "收起", "归档", "整理", "列表太长", "太多智能体", "智能体太多", "unused", "idle", "inactive", "archive", "tidy", "no longer use", "stale", "too many agents", "declutter", "old agents", "haven't used", "haven't touched", "put away", "tuck away"] },
    { id: "features", label: "quickNav.features", goals: at("modules"),
      words: ["关掉", "关闭", "关闭功能", "停用", "禁用", "用不到", "用不上", "用不着", "不需要的功能", "功能太多", "功能", "精简", "简化", "模块", "隐藏", "feature", "turn off", "disable", "module", "simplify", "don't need", "hide", "too many features", "plugin"] },
  ] },
  { id: "agents", label: "quickNav.group.agents", intents: [
    { id: "rules", label: "quickNav.rules", goals: at("instructions", "user"),
      words: ["规则", "规矩", "提示词", "遵守", "指令", "要求", "习惯", "始终", "每次都", "听话", "不听", "说明书", "用中文回", "中文回复", "中文回答", "回复语言", "system prompt", "agents.md", "claude.md", "rule", "prompt", "instruction", "always follow", "obey", "guideline", "custom instructions", "reply in"] },
    { id: "approve", label: "quickNav.approve", goals: at("collab", "approvals.rules.settings"),
      words: ["审批", "批准", "权限", "同意", "确认", "授权", "允许", "老是问", "总是问", "一直问", "别问", "不要问", "弹窗", "确认框", "一直弹", "老是弹", "自动批准", "自动同意", "点同意", "点允许", "approve", "approval", "permission", "confirm", "asking me", "auto approve", "stop asking", "keeps asking", "prompts"] },
    { id: "autoContinue", label: "quickNav.autoContinue", note: "quickNav.autoContinue.note", show: "search", goals: [{ kind: "agentPage", tab: "rules" }],
      words: ["接着做", "接着跑", "续跑", "自动恢复", "额度恢复", "额度重置后", "中断后", "额度守卫", "quota guard", "resume after", "after reset"] },
    { id: "tools", label: "quickNav.tools", ask: "quickNav.tools.ask", answers: [
        { id: "mcp", label: "quickNav.tools.mcp", note: "quickNav.tools.mcp.note", goals: at("mcp", "configured") },
        { id: "skill", label: "quickNav.tools.skill", note: "quickNav.tools.skill.note", goals: at("skills") },
      ],
      words: ["工具", "加工具", "新技能", "装技能", "安装技能", "mcp", "mcp服务器", "技能", "插件", "扩展", "能力", "skill", "tool", "plugin", "extension", "extend", "mcp server", "integration"] },
    { id: "contact", label: "quickNav.contact", goals: at("collab", "links"),
      words: ["跨项目", "不同项目", "其他项目", "别的项目", "另一个项目", "那个项目", "两个项目", "项目之间", "互相", "互通", "联系", "沟通", "发消息", "对话", "协作", "聊天", "cross project", "different projects", "between projects", "separate projects", "chat", "other project", "another project", "one project", "contact", "talk", "message", "communicate", "collaborate"] },
  ] },
  { id: "look", label: "quickNav.group.look", intents: [
    { id: "theme", label: "quickNav.theme", goals: at("appearance", "colors"),
      words: ["深色", "暗色", "黑色", "黑暗", "夜间", "夜晚", "浅色", "白色", "颜色", "配色", "主题", "皮肤", "刺眼", "晃眼", "外观", "护眼", "dark", "light mode", "colour", "color", "theme", "night", "bright", "skin", "appearance"] },
    { id: "fontSize", label: "quickNav.fontSize", goals: at("appearance", "fonts"),
      words: ["字", "字体", "字号", "文字", "字太小", "字大", "放大", "调大", "看不清", "太小", "缩放", "font", "text", "text size", "bigger", "larger", "small", "zoom", "tiny", "hard to read", "readable"] },
    { id: "notify", label: "quickNav.notify", goals: at("notifications", "device"),
      words: ["提醒", "通知", "声音", "提示音", "静音", "吵", "响", "弹窗", "打扰", "勿扰", "免打扰", "消息提示", "alert", "sound", "notification", "notif", "mute", "quiet", "noise", "beep", "popup", "pop up", "do not disturb", "silence", "ping"] },
    { id: "enter", label: "quickNav.enter", goals: at("conversation", "send"),
      words: ["回车", "回车键", "换行", "发送", "发出去", "误发", "没写完就", "enter", "enter key", "return key", "new line", "newline", "line break", "send", "shift enter"] },
    { id: "keys", label: "quickNav.keys", goals: at("shortcuts"),
      words: ["快捷键", "快捷方式", "键盘", "按键", "热键", "组合键", "手势", "shortcut", "keyboard", "hotkey", "key binding", "keybinding", "gesture", "keys"] },
    { id: "avatar", label: "quickNav.avatar", goals: at("me", "identity"),
      words: ["头像", "名字", "昵称", "我的名字", "改名", "称呼", "个人资料", "avatar", "picture", "photo", "my name", "name", "nickname", "profile picture", "display name"] },
    { id: "lang", label: "quickNav.lang", goals: at("general", "language"),
      words: ["语言", "界面语言", "英文", "英语", "中文", "汉语", "简体", "繁体", "日语", "日文", "language", "english", "chinese", "japanese", "translate", "locale"] },
  ] },
];

/** What settings search offers. */
export const ALL_INTENTS: readonly SettingsIntent[] = SETTINGS_INTENTS.flatMap((g) => g.intents).filter((it) => it.show !== "hidden");

/** What the page 快捷导航 lists. */
export const PAGE_INTENTS: readonly SettingsIntentGroup[] = SETTINGS_INTENTS.map((g) => ({ ...g, intents: g.intents.filter((it) => !it.show) }));

/** The answers of a question, or the one goal of a direct intent. */
export function goalsOf(intent: SettingsIntent): readonly IntentGoals[] {
  return intent.answers ? intent.answers.map((a) => a.goals) : intent.goals ? [intent.goals] : [];
}

// ---- matching ----

const CJK = /[\u3400-\u9fff]/;
const BREAKS = /[^\p{L}\p{N}.']+/gu;
/** How many matched things are listed at most. */
export const MAX_INTENT_MATCHES = 4;
/** Below this a match says too little (one common word shared by several intents). */
const MIN_SCORE = 0.6;

const spreadOf = new Map<string, number>();
for (const it of ALL_INTENTS) for (const w of new Set(it.words)) spreadOf.set(w, (spreadOf.get(w) ?? 0) + 1);

/** A longer word says more; a word several intents share says less. */
function weight(word: string): number {
  const size = CJK.test(word) ? Math.min(word.replace(/\s/g, "").length, 5) : word.includes(" ") ? 3 : word.length <= 3 ? 1.6 : 2;
  return size / (spreadOf.get(word) ?? 1);
}

/** Where `word` is in the query: [start, end) in the squeezed text (Chinese) or the spaced one (other scripts). */
function find(word: string, squeezed: string, spaced: string): [number, number] | null {
  if (CJK.test(word)) {
    const i = squeezed.indexOf(word);
    return i < 0 ? null : [i, i + word.length];
  }
  // Whole words; one of 4+ letters also starts a longer form ("notif" → "notifications", "archive" → "archived").
  const i = spaced.indexOf(` ${word}`);
  if (i < 0) return null;
  const end = i + 1 + word.length;
  return spaced[end] === " " || word.replace(/\s/g, "").length >= 4 ? [i + 1, end] : null;
}

/**
 * The things the query may mean, best first: by the words of each intent it contains (a whole sentence works), or by a
 * part of the label or of a word while it is still being typed. Nothing for a query that shares no word.
 */
export function matchIntents(query: string, labelOf: (intent: SettingsIntent) => string = () => ""): SettingsIntent[] {
  const words = query.toLowerCase().replace(/’/g, "'").replace(BREAKS, " ").trim();
  if (!words) return [];
  const squeezed = words.replace(/\s/g, "");
  // Chinese and Latin side by side ("升级codex") are separate words.
  const spaced = ` ${words.replace(/([\u3400-\u9fff]+)/g, " $1 ").replace(/\s+/g, " ").trim()} `;
  const hits = ALL_INTENTS.map((it) => ({ it, found: it.words.map((w) => ({ w, at: find(w, squeezed, spaced) })).filter((f): f is { w: string; at: [number, number] } => !!f.at) }));
  // A longer match wins over a shorter one inside it: 「字」 in 「名字」 is not about text size, 「登录」 in 「登录网站」 not about
  // signing in to an account. (Chinese and other scripts are placed in two different texts, so they are compared apart.)
  const all = hits.flatMap((h) => h.found);
  const inLonger = (f: { w: string; at: [number, number] }) => all.some((l) => CJK.test(l.w) === CJK.test(f.w) && l.at[0] <= f.at[0] && l.at[1] >= f.at[1] && l.at[1] - l.at[0] > f.at[1] - f.at[0]);
  const scored = hits.map(({ it, found }, i) => {
    let score = 0;
    for (const f of found) if (!inLonger(f)) score += weight(f.w);
    // Still typing: part of the label, or the beginning of a word.
    const label = labelOf(it).toLowerCase();
    const part = squeezed.length >= 2 || CJK.test(squeezed);
    if (part && (label.replace(/\s/g, "").includes(squeezed) && CJK.test(squeezed) || ` ${label}`.includes(` ${words}`))) score += 1.5;
    else if (!score && words.length >= 3 && !CJK.test(words) && it.words.some((w) => w.startsWith(words))) score += 1;
    return { it, i, score };
  }).filter((x) => x.score >= MIN_SCORE).sort((a, b) => b.score - a.score || a.i - b.i);
  const best = scored[0]?.score ?? 0;
  return scored.filter((x) => x.score >= best / 2).slice(0, MAX_INTENT_MATCHES).map((x) => x.it);
}
