// 演讲者视图 presenter window strings: zh-CN, Traditional Chinese (every zh-Hant region) and en (other locales fall back to en).
import type { PresenterPhase } from "../../../shared/presenter";

export interface PresenterText {
  title: string;
  phase: Record<PresenterPhase, string>;
  reattach: string;
  slideOf: (label: string, total: number) => string;
  appendix: string;
  next: string;
  previous: string;
  nextSlide: string;
  lastSlide: string;
  jump: string;
  jumpPlaceholder: string;
  script: string;
  optionalPart: string;
  explanation: string;
  source: string;
  cue: string;
  none: string;
  session: string;
  slide: string;
  start: string;
  pause: string;
  resume: string;
  reset: string;
  progress: string;
  progressOf: (total: string) => string;
  plan: string;
  actual: string;
  planUnknown: string;
  ahead: (t: string) => string;
  behind: (t: string) => string;
  onTime: string;
  slidePlan: (t: string) => string;
  overrun: string;
  notes: { loading: string; unavailable: string; invalid: string; retry: string; mixed: string; reload: string; noRecord: string };
  refused: string;
  audience: string;
  audienceNone: string;
  primary: string;
  fullscreen: string;
  windowed: string;
  displayLost: string;
  displayLostHint: string;
  confirmDisplay: string;
  end: string;
  keys: string;
  returnToTalk: string;
  appendices: (n: number) => string;
  appendixKey: string;
}

const ZH: PresenterText = {
  title: "演讲者视图",
  phase: { connecting: "连接中…", attached: "已连接", lost: "连接中断", wrongOrigin: "页面已离开报告", closed: "已结束" },
  reattach: "重新连接",
  slideOf: (i, n) => `第 ${i} / ${n} 页`,
  appendix: "附录",
  next: "下一页",
  previous: "上一页",
  nextSlide: "下一页",
  lastSlide: "已是最后一页",
  jump: "跳转",
  jumpPlaceholder: "跳到…",
  script: "讲稿",
  optionalPart: "可选",
  explanation: "解释",
  source: "来源",
  cue: "提示",
  none: "无",
  session: "会话",
  slide: "本页",
  start: "开始",
  pause: "暂停",
  resume: "继续",
  reset: "重置",
  progress: "进度",
  progressOf: (total) => `进度（全程 ${total}）`,
  plan: "计划",
  actual: "实际",
  planUnknown: "计划未知",
  ahead: (t) => `快 ${t}`,
  behind: (t) => `慢 ${t}`,
  onTime: "准时",
  slidePlan: (t) => `本页计划 ${t}`,
  overrun: "本页已超时",
  notes: { loading: "正在读取讲稿…", unavailable: "讲稿不可用，翻页照常。", invalid: "讲稿格式不对，翻页照常。", retry: "重试", mixed: "讲稿和页面可能不是同一版本。", reload: "重新读取", noRecord: "这一页没有讲稿记录。" },
  refused: "页面没有翻页（已到头，或页面上开着别的内容）。",
  audience: "观众屏",
  audienceNone: "只有一个显示器",
  primary: "主显示器",
  fullscreen: "全屏",
  windowed: "退出全屏",
  displayLost: "观众屏已断开，投影已暂停。",
  displayLostHint: "接好显示器后选择观众屏，或者让观众窗口先出现在这块屏幕上。",
  confirmDisplay: "重新显示观众窗口",
  end: "结束演示",
  keys: "→ ↓ PageDown 空格：下一页　← ↑ PageUp：上一页　B：备用页 / 返回主讲",
  returnToTalk: "返回主讲",
  appendices: (n) => `备用页（${n}）`,
  appendixKey: "B",
};

const HANT: PresenterText = {
  ...ZH,
  title: "演講者檢視",
  phase: { connecting: "連線中…", attached: "已連線", lost: "連線中斷", wrongOrigin: "頁面已離開報告", closed: "已結束" },
  reattach: "重新連線",
  slideOf: (i, n) => `第 ${i} / ${n} 頁`,
  appendix: "附錄",
  next: "下一頁",
  previous: "上一頁",
  nextSlide: "下一頁",
  lastSlide: "已是最後一頁",
  jump: "跳轉",
  jumpPlaceholder: "跳到…",
  script: "講稿",
  optionalPart: "可選",
  explanation: "解釋",
  source: "來源",
  cue: "提示",
  none: "無",
  session: "會話",
  slide: "本頁",
  start: "開始",
  pause: "暫停",
  resume: "繼續",
  reset: "重設",
  progress: "進度",
  progressOf: (total) => `進度（全程 ${total}）`,
  plan: "計畫",
  actual: "實際",
  planUnknown: "計畫未知",
  ahead: (t) => `快 ${t}`,
  behind: (t) => `慢 ${t}`,
  onTime: "準時",
  slidePlan: (t) => `本頁計畫 ${t}`,
  overrun: "本頁已超時",
  notes: { loading: "正在讀取講稿…", unavailable: "講稿無法使用，翻頁照常。", invalid: "講稿格式不對，翻頁照常。", retry: "重試", mixed: "講稿和頁面可能不是同一版本。", reload: "重新讀取", noRecord: "這一頁沒有講稿記錄。" },
  refused: "頁面沒有翻頁（已到頭，或頁面上開著別的內容）。",
  audience: "觀眾螢幕",
  audienceNone: "只有一個顯示器",
  primary: "主顯示器",
  fullscreen: "全螢幕",
  windowed: "退出全螢幕",
  displayLost: "觀眾螢幕已斷開，投影已暫停。",
  displayLostHint: "接好顯示器後選擇觀眾螢幕，或者讓觀眾視窗先出現在這塊螢幕上。",
  confirmDisplay: "重新顯示觀眾視窗",
  end: "結束演示",
  keys: "→ ↓ PageDown 空白鍵：下一頁　← ↑ PageUp：上一頁　B：備用頁 / 返回主講",
  returnToTalk: "返回主講",
  appendices: (n) => `備用頁（${n}）`,
  appendixKey: "B",
};

const EN: PresenterText = {
  title: "Presenter view",
  phase: { connecting: "Connecting…", attached: "Connected", lost: "Connection lost", wrongOrigin: "The page left the talk", closed: "Ended" },
  reattach: "Reconnect",
  slideOf: (i, n) => `Slide ${i} of ${n}`,
  appendix: "Appendix",
  next: "Next",
  previous: "Previous",
  nextSlide: "Next slide",
  lastSlide: "This is the last slide",
  jump: "Go to",
  jumpPlaceholder: "Go to…",
  script: "Script",
  optionalPart: "Optional",
  explanation: "Explanation",
  source: "Source",
  cue: "Cue",
  none: "None",
  session: "Talk",
  slide: "Slide",
  start: "Start",
  pause: "Pause",
  resume: "Resume",
  reset: "Reset",
  progress: "Progress",
  progressOf: (total) => `Progress (of ${total})`,
  plan: "Plan",
  actual: "Actual",
  planUnknown: "No plan",
  ahead: (t) => `${t} ahead`,
  behind: (t) => `${t} behind`,
  onTime: "On time",
  slidePlan: (t) => `Planned ${t}`,
  overrun: "Over time on this slide",
  notes: { loading: "Loading speaker notes…", unavailable: "Speaker notes unavailable; slides still work.", invalid: "Speaker notes are not valid; slides still work.", retry: "Retry", mixed: "The notes and the page may be different versions.", reload: "Reload", noRecord: "No notes for this slide." },
  refused: "The page did not turn (at the end, or something else is open on it).",
  audience: "Audience display",
  audienceNone: "Only one display",
  primary: "primary",
  fullscreen: "Full screen",
  windowed: "Exit full screen",
  displayLost: "The audience display was disconnected; projection is paused.",
  displayLostHint: "Reconnect it and choose the audience display, or show the audience window on this screen for now.",
  confirmDisplay: "Show the audience window again",
  end: "End presentation",
  keys: "→ ↓ PageDown Space: next · ← ↑ PageUp: previous · B: backup slides / return to talk",
  returnToTalk: "Return to talk",
  appendices: (n) => `Backup slides (${n})`,
  appendixKey: "B",
};

export function presenterText(locale: string): PresenterText {
  if (locale.startsWith("zh-Hant") || /^zh-(TW|HK|MO)$/i.test(locale)) return HANT;
  return locale.startsWith("zh") ? ZH : EN;
}
