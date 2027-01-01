// Pure projections of browser history. Never stringify arguments/results into the UI:
// fill values, page bodies, raw errors, URLs and request authority are not summaries.
import { approvalOutcome } from "../../lib/workGroups";
import type { RawItem } from "../../lib/timeline";
import type { BrowserTurnShot } from "../../../../shared/browser";
import type { MessageImage } from "../../../../shared/input";
import { parseMediaBlob } from "../../../../shared/mediaBlobs";
import { browserFileAction, browserFileOutcome } from "../../lib/browserFileTimeline";
import { browserBatchHistory, browserDialogRefusal, browserHistoryArgs, browserHistoryErrorCode, browserHistoryToolName, isBrowserHistoryAction } from "../../lib/browserToolHistory";

export const BROWSER_TIMELINE_TOOLS = ["browser_list", "browser_read", "browser_find", "browser_act", "browser_navigate",
  "browser_screenshot", "browser_release", "browser_open", "browser_claim", "browser_visit", "browser_docs", "browser_status",
  "browser_script", "browser_script_reset", "browser_files"] as const;
export type BrowserTimelineTool = typeof BROWSER_TIMELINE_TOOLS[number];
export const BROWSER_IMAGE_BASE64_LIMIT = 6 * 1024 * 1024;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const tool = (value: unknown): value is BrowserTimelineTool => typeof value === "string" && BROWSER_TIMELINE_TOOLS.some(name => name === value);

export const browserTimelineZhCN = {
  "browser.timeline.list": "列出已授予的标签", "browser.timeline.read": "读取网页结构", "browser.timeline.find": "查找网页元素",
  "browser.timeline.act": "网页操作", "browser.timeline.navigate": "导航网页", "browser.timeline.screenshot": "网页截图",
  "browser.timeline.release": "交回网页控制", "browser.timeline.open": "打开网页", "browser.timeline.claim": "申请网页控制",
  "browser.timeline.visit": "依次访问网页", "browser.timeline.docs": "查看浏览器工具说明", "browser.timeline.status": "查询浏览器请求结果",
  "browser.timeline.script": "运行浏览器脚本", "browser.timeline.script_reset": "清空浏览器脚本变量",
  "browser.timeline.files": "浏览器文件操作", "browser.timeline.filesCheck": "检查网页文件选择",
  "browser.timeline.filesSelect": "为网页选择文件", "browser.timeline.filesDownloads": "查看任务下载",
  "browser.timeline.filesCancel": "取消任务下载", "browser.timeline.filesUnknown": "文件操作结果未知",
  "browser.timeline.filesChecked": "已检查 {count} 个文件",
  "browser.timeline.filesSelected": "已选择 {count} 个文件",
  "browser.timeline.filesFound": "共 {count} 项任务下载",
  "browser.timeline.filesCancelled": "下载已取消", "browser.timeline.filesCompleted": "下载已完成",
  "browser.timeline.filesFailed": "下载已失败",
  "browser.timeline.batch": "批量操作", "browser.timeline.notRun": "未执行",
  "browser.timeline.navigationStarted": "页面已开始跳转，剩余步骤未执行。",
  "browser.timeline.refused.batch": "此桌面版本仅支持单步操作。",
  "browser.timeline.refused.dialogPreset": "该身份已开启发送确认，不能预先接受下一次网页弹窗。",
  "browser.timeline.refused.promptText": "该身份已开启发送确认。{{agent}}需先写明要提交的文字，供你确认。",
  "browser.timeline.refused.bindDialog": "该身份已开启发送确认。{{agent}}需将弹窗响应绑定到左键点击（click + dialog），由你在操作前确认。",
  "browser.timeline.click": "左键点击元素", "browser.timeline.fill": "填写字段（内容不展示）", "browser.timeline.press": "按键",
  "browser.timeline.scroll": "滚动网页", "browser.timeline.scrollIntoView": "显示目标元素", "browser.timeline.select": "选择选项",
  "browser.timeline.check": "勾选", "browser.timeline.uncheck": "取消勾选", "browser.timeline.hover": "悬停元素",
  "browser.timeline.wait": "等待网页状态", "browser.timeline.back": "网页后退", "browser.timeline.forward": "网页前进",
  "browser.timeline.reload": "重新加载网页", "browser.timeline.dialog": "设置下一次网页对话框响应",
  "browser.timeline.loadImage": "加载完整截图", "browser.timeline.loading": "正在读取截图…",
  "browser.timeline.imageUnavailable": "截图不可用或已超出读取限额", "browser.timeline.failed": "浏览器操作未完成",
  "browser.timeline.running": "浏览器操作进行中", "browser.timeline.done": "浏览器操作已返回",
  "browser.timeline.turnShots": "本回合结束时的网页截图", "browser.timeline.ownerOnly": "仅供你查看，不会发送给模型",
  "browser.timeline.showShot": "查看回合结束时的截图", "browser.timeline.hideShot": "收起截图",
  "browser.timeline.refused.external": "被拦下：这个地址现在不对{{agent}}开放——可能是外部网页已关闭、局域网 / tailnet / 私有地址、{{core}}的控制端口，或浏览器外网中转还没就绪（打开内嵌浏览器标签可看到具体原因）。想给你看的页面或图片，可以作为成果发布。",
  "browser.timeline.refused.serviceProxy": "被拦下：这台主机不是你这台电脑，它的 127.0.0.1 在这里打不开。只能用 cutex:service/<服务名>/ 链接（先登记服务）。",
  "browser.timeline.refused.disabled": "被拦下：桌面应用的内嵌浏览器没开，或这个账号没开浏览器工具。",
  "browser.timeline.askedToShow": "这个标签没显示在屏幕上，{{agent}}没法在里面输入或左键点击；已请你显示它",
  "browser.timeline.show": "显示这个标签",
  "browser.timeline.movingToBackground": "这个标签不在屏幕上，已移到后台运行（页面重新打开）；{{agent}}会重新读取后再操作",
} as const;
export const browserTimelineEn: Record<keyof typeof browserTimelineZhCN, string> = {
  "browser.timeline.list": "List granted tabs", "browser.timeline.read": "Read page structure", "browser.timeline.find": "Find page elements",
  "browser.timeline.act": "Page action", "browser.timeline.navigate": "Navigate page", "browser.timeline.screenshot": "Page screenshot",
  "browser.timeline.release": "Release page control", "browser.timeline.open": "Open page", "browser.timeline.claim": "Request page control",
  "browser.timeline.visit": "Visit pages", "browser.timeline.docs": "Read browser tool docs", "browser.timeline.status": "Check a browser request",
  "browser.timeline.script": "Run browser script", "browser.timeline.script_reset": "Reset browser script variables",
  "browser.timeline.files": "Browser file operation", "browser.timeline.filesCheck": "Check page file selection",
  "browser.timeline.filesSelect": "Select files for page", "browser.timeline.filesDownloads": "List task downloads",
  "browser.timeline.filesCancel": "Cancel task download", "browser.timeline.filesUnknown": "File operation outcome unknown",
  "browser.timeline.filesChecked": "Files checked: {count}",
  "browser.timeline.filesSelected": "Files selected: {count}",
  "browser.timeline.filesFound": "Task downloads: {count}",
  "browser.timeline.filesCancelled": "Download cancelled", "browser.timeline.filesCompleted": "Download completed",
  "browser.timeline.filesFailed": "Download failed",
  "browser.timeline.batch": "Batch actions", "browser.timeline.notRun": "Not run",
  "browser.timeline.navigationStarted": "The page started navigating. The remaining steps did not run.",
  "browser.timeline.refused.batch": "This desktop version supports one action per request.",
  "browser.timeline.refused.dialogPreset": "This identity requires your approval before sending. The next website dialog can’t be accepted in advance.",
  "browser.timeline.refused.promptText": "This identity requires your approval before sending. The {{agent}} must specify the text to submit so you can review it before sending.",
  "browser.timeline.refused.bindDialog": "This identity requires your approval before sending. The {{agent}} must attach the dialog response to the click (click + dialog) for you to review first.",
  "browser.timeline.click": "Click element", "browser.timeline.fill": "Fill field (value hidden)", "browser.timeline.press": "Press key",
  "browser.timeline.scroll": "Scroll page", "browser.timeline.scrollIntoView": "Show target element", "browser.timeline.select": "Select option",
  "browser.timeline.check": "Check", "browser.timeline.uncheck": "Uncheck", "browser.timeline.hover": "Hover element",
  "browser.timeline.wait": "Wait for page state", "browser.timeline.back": "Go back", "browser.timeline.forward": "Go forward",
  "browser.timeline.reload": "Reload page", "browser.timeline.dialog": "Set next page-dialog response",
  "browser.timeline.loadImage": "Load full screenshot", "browser.timeline.loading": "Reading screenshot…",
  "browser.timeline.imageUnavailable": "Screenshot unavailable or beyond the read limit", "browser.timeline.failed": "Browser operation did not complete",
  "browser.timeline.running": "Browser operation in progress", "browser.timeline.done": "Browser operation returned",
  "browser.timeline.turnShots": "Page screenshots at the end of this turn", "browser.timeline.ownerOnly": "For you only; not sent to the model",
  "browser.timeline.showShot": "View end-of-turn screenshot", "browser.timeline.hideShot": "Hide screenshot",
  "browser.timeline.refused.external": "Refused: this address isn't open to the {{agent}} right now — websites may be off, it may be a LAN / tailnet / private address or a {{core}} control port, or the browser's internet proxy isn't ready (the in-app browser tab shows the exact reason). A page or picture meant for you can be published as an artifact.",
  "browser.timeline.refused.serviceProxy": "Refused: this host is not your computer, so its 127.0.0.1 cannot be opened here. Only cutex:service/<service name>/ links work (register the service first).",
  "browser.timeline.refused.disabled": "Refused: the desktop app’s built-in browser is off, or this account has browser tools off.",
  "browser.timeline.askedToShow": "This tab isn't on screen, so the {{agent}} can't type or click in it; you were asked to show it",
  "browser.timeline.show": "Show this tab",
  "browser.timeline.movingToBackground": "This tab isn't on screen, so it moved to the background (the page reopened); the {{agent}} reads it again before acting",
};
export type BrowserTimelineKey = keyof typeof browserTimelineZhCN;

/**
 * Owner-facing text for an agent's refused browser call: why, and what works there (the agent gets
 * cutex's code only; its hint needs cutex). null = the generic browser error text.
 */
export function browserTimelineRefusalKey(code: string | null): BrowserTimelineKey | null {
  switch (code) {
    case "external_pages_unavailable": return "browser.timeline.refused.external";
    case "service_proxy_required": return "browser.timeline.refused.serviceProxy";
    case "browser_disabled": return "browser.timeline.refused.disabled";
    case "browser_action_batch_unavailable": return "browser.timeline.refused.batch";
    default: return null;
  }
}

export function browserToolName(item: RawItem): BrowserTimelineTool | null {
  const name = browserHistoryToolName(item);
  return tool(name) ? name : null;
}
export const isBrowserTool = (item: RawItem): boolean => browserToolName(item) !== null;

/** Only bounded PNG/JPEG bytes; never request an image URL in the privileged app session. */
export function browserTimelineImage(mime: unknown, data: unknown): string | null {
  if ((mime !== "image/png" && mime !== "image/jpeg") || typeof data !== "string"
    || data.length === 0 || data.length > BROWSER_IMAGE_BASE64_LIMIT || data.length % 4 !== 0
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  // Complete decode is main/daemon's job. These framing checks also reject old compact prefixes.
  if (mime === "image/png" ? !data.startsWith("iVBORw0KGgo") : !data.startsWith("/9j/")) return null;
  return `data:${mime};base64,${data}`;
}
export function browserTimelineDataImage(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > BROWSER_IMAGE_BASE64_LIMIT + 32) return null;
  const comma = raw.indexOf(";base64,");
  if (!raw.startsWith("data:") || comma < 0) return null;
  return browserTimelineImage(raw.slice(5, comma), raw.slice(comma + 8));
}

/** Keep browser screenshots restricted to PNG/JPEG. References are fetched
 * through the host's authenticated media reader, never as an img URL. */
function screenshotReference(raw: unknown, mime?: unknown): MessageImage | null {
  const blob = parseMediaBlob(raw);
  if (blob && (blob.mime === "image/png" || blob.mime === "image/jpeg")
    && (mime === undefined || mime === blob.mime)) return { kind: "blob", blob };
  if (object(raw) && raw.type === "imageNotLoaded") return { kind: "unavailable" };
  return null;
}

export interface BrowserToolView {
  tool: BrowserTimelineTool; title: string; summary: BrowserTimelineKey; state: "running" | "done" | "failed" | "unknown";
  fileReceipt?: ReturnType<typeof browserFileOutcome>["fileReceipt"];
  unknownCode?: string;
  errorCode: string | null;
  /** Main asked the owner to show the tab (owner_asked_to_show, a write on an owner-pool tab that is not on screen). */
  askedToShow: boolean;
  /** Owner 2026-12-02: main moved the tab into its background carrier for this write (busy, moving_to_background). */
  movingToBackground: boolean;
  /** An unbound accept was refused outright. There is no pending approval card. */
  presetRefusal?: BrowserTimelineKey;
  image: MessageImage | null; imageState: "none" | "ready" | "not-loaded" | "unavailable" | "invalid";
  /** The call stopped for the owner (approval_required) or the owner declined it: not shown as a failure. */
  approval: "required" | "denied" | null;
  /** browser_script: each browser step it ran (from its result), one row each. */
  steps: BrowserStepView[];
  navigationStopped?: true;
}
export interface BrowserStepView { summary: BrowserTimelineKey; ok: boolean; errorCode: string | null; notRun?: boolean }
const MAX_SCRIPT_STEPS = 64;

/** A script result's `steps`: command (and act kind) only; anything unknown is dropped, never shown raw. */
function scriptSteps(value: unknown): BrowserStepView[] {
  if (!Array.isArray(value)) return [];
  const steps: BrowserStepView[] = [];
  for (const step of value.slice(0, MAX_SCRIPT_STEPS)) {
    if (!object(step) || typeof step.command !== "string") continue;
    const name = `browser_${step.command}`;
    if (!tool(name) || name === "browser_script" || name === "browser_script_reset") continue;
    const suffix = name === "browser_act" && isBrowserHistoryAction(step.kind) ? step.kind : name.slice("browser_".length);
    const errorCode = browserHistoryErrorCode(step.error);
    steps.push({ summary: `browser.timeline.${suffix}` as BrowserTimelineKey, ok: step.ok === true, errorCode });
  }
  return steps;
}

export function browserToolView(item: RawItem): BrowserToolView | null {
  const name = browserToolName(item); if (!name) return null;
  const args = browserHistoryArgs(item);
  if (name === "browser_files") {
    return {
      tool: name,
      title: "",
      summary: `browser.timeline.${browserFileAction(args)}`,
      ...browserFileOutcome(item, args, approvalOutcome(item)),
      askedToShow: false,
      movingToBackground: false,
      image: null,
      imageState: "none",
      steps: [],
    };
  }
  const action = object(args.action) ? args.action : {};
  const batch = name === "browser_act" && Array.isArray(args.actions) ? args.actions.slice(0, 20) : null;
  let title = typeof args.title === "string" ? args.title.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim() : "";
  // Even an accidentally repeated fill value in the title is not a safe action summary.
  if (name === "browser_act") for (const step of batch ?? [action]) {
    if (object(step) && step.kind === "fill" && typeof step.text === "string" && step.text) title = title.split(step.text).join("…");
  }
  title = [...title].slice(0, 200).join("");
  const suffix = batch ? "batch" : name === "browser_act" && isBrowserHistoryAction(action.kind) ? action.kind : name.slice("browser_".length);
  const summary = `browser.timeline.${suffix}` as BrowserTimelineKey;
  const result = object(item.result) ? item.result : {};
  const blocks = item.type === "mcpToolCall" ? result.content : item.contentItems;
  let image: MessageImage | null = null, imageState: BrowserToolView["imageState"] = "none", errorCode: string | null = null, askedToShow = false, movingToBackground = false;
  let imageCount = 0, steps: BrowserStepView[] = [], navigationStopped: true | undefined;
  let presetRefusal: BrowserTimelineKey | undefined;
  if (Array.isArray(blocks) && blocks.length <= 8) for (const block of blocks) {
    if (!object(block)) continue;
    if (block.type === "imageNotLoaded") {
      image = block.fullItemRequired === true ? null : { kind: "unavailable" };
      imageState = block.fullItemRequired === true ? "not-loaded" : "unavailable"; imageCount++;
    }
    else if (block.type === "image" || block.type === "inputImage") {
      const raw = block.type === "image" ? block.data : block.imageUrl;
      image = screenshotReference(raw, block.type === "image" ? block.mimeType : undefined);
      if (!image) {
        const inline = block.type === "image" ? browserTimelineImage(block.mimeType, raw) : browserTimelineDataImage(raw);
        image = inline ? { kind: "url", url: inline } : null;
      }
      imageState = image?.kind === "unavailable" ? "unavailable" : image ? "ready" : "invalid"; imageCount++;
    } else if ((block.type === "text" || block.type === "inputText") && typeof block.text === "string" && block.text.length <= 65536) {
      try {
        const value: unknown = JSON.parse(block.text);
        const error = object(value) && object(value.error) ? value.error : null;
        errorCode = browserHistoryErrorCode(error?.code) ?? errorCode;
        // cutex passes main's checked detail word as error.details.reason.
        const details = error && object(error.details) ? error.details : null;
        if (details?.reason === "owner_asked_to_show" && (errorCode === "target_hidden" || errorCode === "unsupported_operation")) askedToShow = true;
        if (details?.reason === "moving_to_background" && errorCode === "busy") movingToBackground = true;
        presetRefusal = browserDialogRefusal(name, error) ?? presetRefusal;
        if (name === "browser_script" && object(value) && steps.length === 0) steps = scriptSteps(value.steps);
        const batchHistory = batch && browserBatchHistory(batch, value);
        if (batchHistory) {
          if (batchHistory.navigationStopped) navigationStopped = true;
          steps = batchHistory.steps.map(({ action, status, code }) => ({
            summary: `browser.timeline.${action}` as BrowserTimelineKey, ok: status === "done", errorCode: code, notRun: status === "not_run",
          }));
          errorCode = batchHistory.errorCode ?? errorCode;
        }
      } catch { /* Page text is not diagnostic output. */ }
    }
  }
  if (imageCount > 1 || (Array.isArray(blocks) && blocks.length > 8)) { image = null; imageState = "invalid"; }
  // Never render a base64 prefix carrying the generic compact marker.
  if (item.truncated === true && imageState === "ready" && image?.kind === "url") { image = null; imageState = "not-loaded"; }
  const running = item.status === "inProgress" || item.status === "running";
  const failed = item.success === false || result.isError === true || item.error != null || ["failed", "errored", "declined"].includes(String(item.status)) || errorCode !== null;
  if (running || (errorCode !== "permission_denied" && errorCode !== "approval_required")) presetRefusal = undefined;
  const approval = running || presetRefusal ? null : errorCode === "approval_required" ? "required" : errorCode === "approval_denied" ? "denied" : approvalOutcome(item);
  const state = running ? "running" : errorCode === "outcome_unknown" && !approval ? "unknown" : failed ? "failed" : "done";
  return { tool: name, title, summary, state, errorCode, askedToShow, movingToBackground, image, imageState, approval, steps,
    ...(presetRefusal && { presetRefusal }), ...(navigationStopped && { navigationStopped }) };
}

/** A late full-item response must never replace another item's row. */
/** A call that came back with a screenshot (shown or still to load): its own timeline row, never folded into a work group (modules/browser/index.ts). */
export function browserShotStandalone(item: RawItem): boolean {
  const v = browserToolView(item);
  return !!v && (!!v.image || v.imageState === "not-loaded");
}

export function browserLoadedToolItem(value: unknown, original: RawItem): RawItem | null {
  if (!object(value) || !object(value.item)) return null;
  const item = value.item;
  if (item.id !== original.id || typeof item.id !== "string" || item.type !== original.type || typeof item.type !== "string") return null;
  const candidate: RawItem = { ...item, id: item.id, type: item.type };
  const view = browserToolView(candidate);
  return view && view.tool === browserToolName(original) && view.imageState === "ready" ? candidate : null;
}

/** B10 metadata is scoped to this exact turn; a malformed batch is never partially displayed. */
export function browserTurnShots(value: unknown, turnId: string): BrowserTurnShot[] | null {
  if (!Array.isArray(value) || value.length > 256) return null;
  const ids = new Set<string>(), result: BrowserTurnShot[] = [];
  for (const shot of value) {
    if (!object(shot) || shot.turnId !== turnId || typeof shot.id !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(shot.id)
      || ids.has(shot.id) || (shot.mimeType !== "image/png" && shot.mimeType !== "image/jpeg")
      || typeof shot.createdAt !== "string" || shot.createdAt.length > 64 || !Number.isFinite(Date.parse(shot.createdAt))
      || typeof shot.width !== "number" || typeof shot.height !== "number" || !Number.isSafeInteger(shot.width) || !Number.isSafeInteger(shot.height)
      || shot.width < 1 || shot.height < 1 || shot.width > 1600 || shot.height > 1600) return null;
    ids.add(shot.id);
    result.push({ id: shot.id, turnId, createdAt: shot.createdAt, width: shot.width, height: shot.height, mimeType: shot.mimeType });
  }
  return result;
}
