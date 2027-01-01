import { record, toolResult } from "@cutex-desktop/cutex-client/toolRows";
import { safeActionCode } from "./actionFailure";
import type { MessageKey } from "../i18n";
import type { RawItem } from "./timeline";

type Tool = "service_register" | "service_update";
const MAX_ARGUMENTS = 4 * 1024 * 1024;
const MAX_ENV_NAMES = 64;
const ENV_NAME = /^[^\s=\u0000-\u001f\u007f]{1,128}$/u;
const APPROVAL_ID = /^apr-[0-9a-f]{8,64}$/;
const ITEM_STATUSES = new Set(["inProgress", "running", "completed", "failed", "errored", "declined"]);

function serviceTool(item: RawItem): Tool | null {
  if (typeof item.tool !== "string") return null;
  const prefixed = item.tool.startsWith("mcp__cutex__");
  if (item.type === "mcpToolCall") {
    if (item.server !== "cutex" && !(item.server === "claude" && prefixed)) return null;
  } else if (item.type !== "dynamicToolCall" || (item.namespace !== "cutex" && item.namespace !== "claude")) return null;
  const name = prefixed ? item.tool.slice("mcp__cutex__".length) : item.tool;
  return name === "service_register" || name === "service_update" ? name : null;
}

export const isServiceEnvironmentTool = (item: RawItem): boolean => serviceTool(item) !== null;

function argumentsOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "string") return record(value);
  if (value.length > MAX_ARGUMENTS) return null;
  try { return record(JSON.parse(value)); }
  catch { return null; }
}

function label(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(value) ? value : undefined;
}

type Translate = (key: MessageKey) => string;

function envChanges(value: unknown, update: boolean, t?: Translate) {
  const env = record(value);
  if (!env) return { [t?.("serviceHistory.unavailable") ?? "unavailable"]: true };
  const set: string[] = [];
  const remove: string[] = [];
  const entries = Object.entries(env);
  let incomplete = entries.length > MAX_ENV_NAMES;
  for (const [key, entry] of entries.slice(0, MAX_ENV_NAMES)) {
    if (!ENV_NAME.test(key)) incomplete = true;
    else if (typeof entry === "string") set.push(key);
    else if (entry === null && update) remove.push(key);
    else incomplete = true;
  }
  return {
    [t?.("serviceHistory.set") ?? "set"]: set,
    [t?.("serviceHistory.remove") ?? "remove"]: remove,
    ...(incomplete ? { [t?.("serviceHistory.incomplete") ?? "incomplete"]: true } : {}),
  };
}

/** A presentation copy only. The original history and the execution arguments never change. */
export function serviceEnvironmentHistoryItem(item: RawItem, t?: Translate): RawItem {
  const tool = serviceTool(item);
  if (!tool) return item;
  const args = argumentsOf(item.arguments);
  const slug = label(args?.slug);
  const name = label(args?.display_name);
  const env = args && Object.hasOwn(args, "env") ? envChanges(args.env, tool === "service_update", t)
    : !args && item.arguments !== undefined && item.arguments !== null ? envChanges(null, false, t) : null;
  const raw = item.type === "dynamicToolCall" ? { content: item.contentItems, isError: item.success === false } : record(item.result);
  const receipt = toolResult({ result: raw });
  const service = record(receipt?.service);
  const failed = raw?.isError === true || item.status === "failed" || item.status === "errored";
  const text = Array.isArray(raw?.content) ? record(raw.content[0])?.text : null;
  const message = typeof item.error === "string" ? item.error : record(item.error)?.message;
  // Desktop-only placeholder for unstructured failures. Never copy the diagnostic into history.
  const plainFailure = failed && !receipt && [text, message].some(v => typeof v === "string" && v.trim());
  const code = safeActionCode(receipt?.code) ?? safeActionCode(record(receipt?.error)?.code)
    ?? (plainFailure ? "service_error_text" : null);
  const status = safeActionCode(receipt?.status);
  const approvalId = receipt?.approval_id;
  const publicReceipt = {
    ...(typeof receipt?.ok === "boolean" ? { ok: receipt.ok } : {}),
    ...(typeof receipt?.created === "boolean" ? { created: receipt.created } : {}),
    ...(code ? { code } : {}),
    ...(status ? { status } : {}),
    ...(typeof approvalId === "string" && APPROVAL_ID.test(approvalId) ? { approval_id: approvalId } : {}),
    ...(receipt?.slug !== undefined ? { slug: label(receipt.slug) } : {}),
    ...(service ? { service: {
      slug: label(service.slug),
      displayName: label(service.displayName),
      envKeys: Array.isArray(service.envKeys) ? service.envKeys.slice(0, MAX_ENV_NAMES).filter(key => typeof key === "string" && ENV_NAME.test(key)) : undefined,
    } } : {}),
  };
  return {
    id: item.id,
    type: "mcpToolCall",
    server: "cutex",
    tool,
    status: typeof item.status === "string" && ITEM_STATUSES.has(item.status) ? item.status : undefined,
    durationMs: typeof item.durationMs === "number" && Number.isFinite(item.durationMs) ? item.durationMs : undefined,
    arguments: {
      ...(slug ? { slug } : {}), ...(name ? { display_name: name } : {}),
      runtime: label(args?.runtime), lifetime: label(args?.lifetime),
      port: typeof args?.port === "number" && Number.isInteger(args.port) && args.port > 0 && args.port <= 65535 ? args.port : undefined,
      cwd: label(args?.cwd), static_root: label(args?.static_root ?? args?.root),
      ...(env ? { env } : {}),
    },
    ...(raw || plainFailure ? { result: { ...(raw?.isError === true ? { isError: true } : {}), ...(receipt || plainFailure ? { structuredContent: publicReceipt } : {}) } } : {}),
  };
}
