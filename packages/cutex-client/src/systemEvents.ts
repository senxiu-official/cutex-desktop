// cutex's own events that reach an agent as text (owner 2026-12-09: a 闹钟 row read 「Message Type: ALARM Payload:
// [定时任务] 原定时间：2026-12-08T18:23:11.396+00:00（UTC）。检查 remote 的 ifm…」): read into a short tip — the kind,
// one line of what it is about, the time it was for — with the raw text kept for the expanded view. Pure; the desktop
// and Waveline word the kind and format the time themselves. Text that is not one of these stays null (shown as is).
// Formats: cutex src app_server/bus_bridge.rs (ALARM envelope), schedules/runtime.rs (`[定时任务] 原定时间：…（UTC）。`),
// agent_bus/operation_notice_delivery.rs (NOTICE), agent_bus/job_completion.rs (`Job <status>. jobId: …`),
// cli_app/agent_bus_server.rs (JOB_SERVICE_COMPLETION).

export type SystemEventKind = "schedule" | "alarm" | "notice" | "job";

export interface SystemEventTip {
  kind: SystemEventKind;
  /** One line about what the event is (the schedule's / alarm's message, the notice's first line); may be empty. */
  title: string;
  /** The time a schedule run was due (ISO 8601), when the text says it. */
  scheduledAt: string | null;
  /** A job's status word as cutex wrote it (completed / exited / failed / cancelled / interrupted / …); null otherwise. */
  status: string | null;
  /** A job's id, when stated. */
  jobId: string | null;
  /** The payload without the model-facing envelope (the expanded view shows it, and the raw text on demand). */
  body: string;
}

const HEADER = /^([A-Za-z][A-Za-z ()]*):(?: (.*))?$/;
const SCHEDULE = /^\[定时任务\]\s*原定时间[:：]\s*([0-9T:.+\-Z]+)\s*[（(]UTC[)）][。.]?\s*/;
/** The English header (agent-language contract batch 1, 2026-12-14): `[scheduled_task] Originally scheduled for {at} (UTC).` */
const SCHEDULE_EN = /^\[scheduled_task\]\s*Originally scheduled for\s+([0-9T:.+\-Z]+)\s*\(UTC\)\.?\s*/;
const JOB = /^Job ([a-z][a-z ]*?)\. jobId: (\S+)/;
const TITLE_MAX = 80;
/** A title ends without its sentence mark: the tip goes on after it (「检查 IFM · 原定 05:23」). */
const END = /[。．.!！]+$/;

/** The first non-empty line without its closing sentence mark, cut at the first sentence end when long (at most
 *  TITLE_MAX characters). */
export function firstLine(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  if (line.length <= TITLE_MAX) return line.replace(END, "");
  const sentence = /^(.{8,}?[。！？!?]|.{8,}?\.(?=\s))/.exec(line)?.[1];
  const cut = sentence && sentence.length <= TITLE_MAX ? sentence.replace(END, "") : `${line.slice(0, TITLE_MAX - 1)}…`;
  return cut;
}

/** The envelope's type, header fields and payload; null when the text has no `Message Type:` envelope. The payload starts
 *  after a `Payload:` line, else after the header lines (`Name: value`). */
export function systemEnvelope(text: string): { type: string; fields: Record<string, string>; payload: string } | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const type = /^Message Type: ([A-Z_]+)$/.exec(lines[0] ?? "")?.[1];
  if (!type) return null;
  const fields: Record<string, string> = {};
  const marker = lines.indexOf("Payload:");
  let i = 1;
  for (; i < (marker > 0 ? marker : lines.length); i++) {
    const m = HEADER.exec(lines[i]!);
    if (!m) break;
    fields[m[1]!.trim()] = (m[2] ?? "").trim();
  }
  if (marker > 0 && i === marker) i = marker + 1;
  return { type, fields, payload: lines.slice(i).join("\n") };
}

function scheduleOrAlarm(payload: string): SystemEventTip {
  const schedule = SCHEDULE.exec(payload) ?? SCHEDULE_EN.exec(payload);
  if (schedule) {
    const rest = payload.slice(schedule[0].length);
    const at = Date.parse(schedule[1]!);
    return { kind: "schedule", title: firstLine(rest), scheduledAt: Number.isFinite(at) ? new Date(at).toISOString() : null, status: null, jobId: null, body: rest.trim() };
  }
  return { kind: "alarm", title: firstLine(payload), scheduledAt: null, status: null, jobId: null, body: payload.trim() };
}

function job(text: string): SystemEventTip | null {
  const m = JOB.exec(text);
  // The action it ran (`Action: nightly-tests`) names it.
  const action = /^Action: (.+)$/m.exec(text)?.[1]?.trim() ?? "";
  return m ? { kind: "job", title: action, scheduledAt: null, status: m[1]!, jobId: m[2]!, body: text.trim() } : null;
}

/**
 * A cutex system event as a tip, or null. `system`: what the desktop knows of the sender (an alarm / job service /
 * other cutex service), so a payload already stripped of its envelope still reads (a schedule run from `Cutex Alarm`).
 */
export function systemEventTip(text: string, system: "alarm" | "job" | "cutex" | null = null, view: SystemEventView | null = null): SystemEventTip | null {
  const typed = scheduleFromView(view, text);
  if (typed) return typed;
  const envelope = systemEnvelope(text);
  if (envelope) {
    if (envelope.type === "ALARM") return scheduleOrAlarm(envelope.payload);
    if (envelope.type === "NOTICE") return { kind: "notice", title: firstLine(envelope.payload), scheduledAt: null, status: null, jobId: null, body: envelope.payload.trim() };
    if (envelope.type === "JOB_SERVICE_COMPLETION") {
      const summary = envelope.fields["Summary (untrusted data)"] ?? "";
      return job(envelope.payload) ?? { kind: "job", title: firstLine(summary), scheduledAt: null, status: null, jobId: null, body: (envelope.payload || summary).trim() };
    }
    return null;
  }
  const plain = text.replace(/\r\n/g, "\n");
  if (SCHEDULE.test(plain) || SCHEDULE_EN.test(plain)) return scheduleOrAlarm(plain);
  const done = job(plain);
  if (done) return done;
  if (system === "alarm" && plain.trim()) return scheduleOrAlarm(plain);
  return null;
}

/** The structured view cutex attaches to an event (externalInputView): schema and data. */
export interface SystemEventView {
  schema?: string | null;
  data?: Readonly<Record<string, unknown>> | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const iso = (v: unknown): string | null => {
  const at = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};

/**
 * A schedule run by its fields (contract batch 1: `cutex.alarm.v1`, `kind: schedule`, `code: scheduled_task`,
 * `scheduledAt`, optional `name` / `body`). Without `body` the author text is the delivered payload after the English
 * (or old Chinese) header. Null when the view does not say so (the text is read as before).
 */
function scheduleFromView(view: SystemEventView | null, text: string): SystemEventTip | null {
  const data = view?.schema === "cutex.alarm.v1" ? view.data : null;
  if (!data || data.kind !== "schedule" || data.code !== "scheduled_task") return null;
  const payload = systemEnvelope(text)?.payload ?? text.replace(/\r\n/g, "\n");
  const header = SCHEDULE_EN.exec(payload) ?? SCHEDULE.exec(payload);
  const body = (str(data.body) ?? (header ? payload.slice(header[0].length) : payload)).trim();
  return { kind: "schedule", title: str(data.name)?.trim() ?? firstLine(body), scheduledAt: iso(data.scheduledAt) ?? (header ? iso(header[1]) : null), status: null, jobId: null, body };
}

// ── Profile quota notices (contract batch 1: event type `profile_quota_notice`, view `cutex.profileQuota.notice.v1`).
// Before it cutex sent a Chinese text, 「[额度提醒] {profile} / {label}：{state}；… 当前有工作排队或进行中的成员：{names}。可用
// profile_list 查看。」 (profile_quota_agents/alerts.rs). Both read here; the desktop and Waveline word them in the owner's
// language.

export type QuotaWindowState = "exhausted" | "runsOut" | "remaining";

export interface QuotaNoticeWindow {
  id: string;
  /** The window's own label, as cutex has it (null: show `id`). */
  label: string | null;
  /** null: a state this client does not know (shown with its code, `stateCode`). */
  state: QuotaWindowState | null;
  stateCode: string;
  /** Percent remaining (one decimal), null when unknown. */
  remainingPercent: number | null;
  /** When it runs out at the recent rate (ISO 8601). */
  runsOutAt: string | null;
  /** An old Chinese notice gives only the host's clock (HH:mm), no date. */
  runsOutClock: string | null;
  /** When the quota resets (ISO 8601). */
  resetAt: string | null;
}

export interface QuotaNotice {
  profile: string;
  /** The host's IANA time zone (null: unknown; shown in the viewer's own). */
  timeZone: string | null;
  windows: QuotaNoticeWindow[];
  /** Members with queued or ongoing work (at most 12; name null: show the id). */
  members: { id: string; name: string | null }[];
  /** Read from an old Chinese text (no reset time; members by name only). */
  legacy: boolean;
}

export const QUOTA_NOTICE_SCHEMA = "cutex.profileQuota.notice.v1";
export const QUOTA_NOTICE_EVENT = "profile_quota_notice";
/** The services that send it: the current source id and the older one. */
export const QUOTA_NOTICE_SOURCES: readonly string[] = ["cutex-profile-quota", "cutex.profile-quota"];
const LEGACY_QUOTA = /^\[额度提醒\] (.+?) \/ ([\s\S]*?) 当前有工作排队或进行中的成员：([\s\S]*?)。可用 profile_list 查看。?$/;

function quotaWindow(raw: unknown): QuotaNoticeWindow | null {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as Record<string, unknown>;
  const id = str(w.id);
  if (!id) return null;
  const code = typeof w.state === "string" ? w.state : "";
  const state = code === "exhausted" || code === "runsOut" || code === "remaining" ? code : null;
  const tenths = typeof w.remainingPercentTenths === "number" && Number.isFinite(w.remainingPercentTenths) ? w.remainingPercentTenths : null;
  return { id, label: str(w.label), state, stateCode: code, remainingPercent: tenths === null ? null : tenths / 10, runsOutAt: state === "runsOut" ? iso(w.runsOutAt) : null, runsOutClock: null, resetAt: iso(w.resetAt) };
}

function legacyWindow(part: string): QuotaNoticeWindow | null {
  const m = /^(.+?)：(.+)$/.exec(part.trim());
  if (!m) return null;
  const label = m[1]!.trim();
  const text = m[2]!.trim();
  const base = { id: label, label, runsOutAt: null, resetAt: null };
  if (text.startsWith("额度已用完")) return { ...base, state: "exhausted", stateCode: "exhausted", remainingPercent: null, runsOutClock: null };
  const clock = /^按近期速度，约 (\d{1,2}:\d{2}) 用完/.exec(text)?.[1];
  if (clock) return { ...base, state: "runsOut", stateCode: "runsOut", remainingPercent: null, runsOutClock: clock };
  const pct = /^剩余约 ([0-9.]+)%/.exec(text)?.[1];
  if (pct !== undefined && Number.isFinite(Number(pct))) return { ...base, state: "remaining", stateCode: "remaining", remainingPercent: Number(pct), runsOutClock: null };
  return null;
}

/**
 * A profile quota notice, or null. Fields first (`view.schema` + `data.code`, never from an agent source); else the old
 * Chinese text, only from the quota service (source id in QUOTA_NOTICE_SOURCES or event type `profile_quota_notice`,
 * source kind service). An agent quoting the text, or an English text without its view, is null and shows as it is.
 */
export function quotaNotice(input: { text: string; view?: SystemEventView | null; eventType?: string | null; sourceId?: string | null; sourceKind?: string | null }): QuotaNotice | null {
  if (input.sourceKind === "agent") return null;
  const data = input.view?.schema === QUOTA_NOTICE_SCHEMA ? input.view.data : null;
  if (data && data.code === QUOTA_NOTICE_EVENT) {
    const windows = (Array.isArray(data.windows) ? data.windows : []).map(quotaWindow).filter((w): w is QuotaNoticeWindow => !!w);
    const members = (Array.isArray(data.members) ? data.members : []).flatMap((m) => {
      const row = m && typeof m === "object" ? (m as Record<string, unknown>) : null;
      const id = row ? str(row.id) : null;
      return id && row ? [{ id, name: str(row.name) }] : [];
    });
    const profile = str(data.profile);
    if (profile && windows.length) return { profile, timeZone: str(data.timeZone), windows, members, legacy: false };
  }
  const fromQuota = (input.sourceId != null && QUOTA_NOTICE_SOURCES.includes(input.sourceId)) || input.eventType === QUOTA_NOTICE_EVENT;
  if (!fromQuota) return null;
  const m = LEGACY_QUOTA.exec(input.text.replace(/\r\n/g, "\n").trim());
  if (!m) return null;
  const windows = m[2]!.split("；").map(legacyWindow);
  if (!windows.length || windows.some((w) => !w)) return null;
  const members = m[3]!.split(/[、，,]\s*/).map((s) => s.trim()).filter(Boolean).map((name) => ({ id: name, name }));
  return { profile: m[1]!.trim(), timeZone: null, windows: windows as QuotaNoticeWindow[], members, legacy: true };
}

/**
 * Where an instant falls for a reader in `timeZone` (the host's; null or unknown: the viewer's own): today, tomorrow or
 * another day, with its 24-hour clock and month-day. Pure (`now` given), so both clients and tests agree.
 */
export function dayClock(at: string, now: number, timeZone: string | null): { day: "today" | "tomorrow" | "date"; time: string; date: string } | null {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return null;
  const options: Intl.DateTimeFormatOptions = { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-CA", { ...options, timeZone: timeZone ?? undefined });
  } catch {
    fmt = new Intl.DateTimeFormat("en-CA", options);
  }
  const parts = (t: number) => Object.fromEntries(fmt.formatToParts(new Date(t)).map((p) => [p.type, p.value])) as Record<string, string>;
  const a = parts(ms);
  const dayNo = (p: Record<string, string>) => Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)) / 86_400_000;
  const diff = dayNo(a) - dayNo(parts(now));
  return { day: diff === 0 ? "today" : diff === 1 ? "tomorrow" : "date", time: `${a.hour}:${a.minute}`, date: `${a.month}-${a.day}` };
}

// ── Batch 2 (contract 2026-12-14, r335 218b1705): maintenance delay, one-time safety grant, member operation notices and
// personal-assistant default titles. Fields first; the older Chinese texts still read where the contract keeps them.

const DELAY_EN = /^\[maintenance_delayed delayMinutes=(\d+)\][^\n]*\n/;
const DELAY_ZH = /^（因 cutex 维护延迟约 (\d+) 分钟送达）\n/;

/** cutex's maintenance-delay first line (English, or the older Chinese one): the minutes and the text after it; else null. */
export function maintenanceDelay(text: string): { minutes: number; rest: string } | null {
  const plain = text.replace(/\r\n/g, "\n");
  const m = DELAY_EN.exec(plain) ?? DELAY_ZH.exec(plain);
  return m ? { minutes: Number(m[1]), rest: plain.slice(m[0].length) } : null;
}

export interface SafetyGrant {
  command: string;
  commandTruncated: boolean;
  validMinutes: number;
  /** The minutes count from reading the notice. */
  startsOnRead: boolean;
  /** No later than this (ISO 8601 or as cutex wrote it), when set. */
  hardExpiresAt: string | null;
  legacy: boolean;
}

const SAFETY_EN = /^\[safety_grant_once\] The owner approved this command for one use within (\d+) minutes( of reading this notice)?(?: and no later than ([^\n]+?))?\.\n([\s\S]*)$/;
const SAFETY_ZH = /^主人已批准一次：([\s\S]+)（(读到后 )?(\d+) 分钟内有效(?:，且不晚于 (.+?))?[；，]仅此一次）$/;

/**
 * A one-time safety grant (cutex's approvals alarm, `safety-grant:{blockId}`): from the `cutex.alarm.v1` fields
 * (`kind: safetyGrant`, `code: safety_grant_once`), else the English or older Chinese text. The caller checks the sender
 * is cutex's alarm service; this never reads an agent's text.
 */
export function safetyGrant(text: string, view: SystemEventView | null = null): SafetyGrant | null {
  const data = view?.schema === "cutex.alarm.v1" ? view.data : null;
  if (data && data.kind === "safetyGrant" && data.code === "safety_grant_once" && typeof data.command === "string" && typeof data.validMinutes === "number") {
    return { command: data.command, commandTruncated: data.commandTruncated === true, validMinutes: data.validMinutes, startsOnRead: data.startsOnRead === true, hardExpiresAt: str(data.hardExpiresAt), legacy: false };
  }
  const payload = (systemEnvelope(text)?.payload ?? text.replace(/\r\n/g, "\n")).trim();
  const en = SAFETY_EN.exec(payload);
  if (en) return { command: en[4]!.trim(), commandTruncated: false, validMinutes: Number(en[1]), startsOnRead: !!en[2], hardExpiresAt: en[3]?.trim() ?? null, legacy: false };
  const zh = SAFETY_ZH.exec(payload);
  if (zh) return { command: zh[1]!.trim(), commandTruncated: false, validMinutes: Number(zh[3]), startsOnRead: !!zh[2], hardExpiresAt: zh[4]?.trim() ?? null, legacy: true };
  return null;
}

export interface OperationSetting { field: string; before: string | null; after: string | null }
export interface OperationChange { change: string; version: number | null; operatorChange: "granted" | "revoked" | null; settings: OperationSetting[] }
export interface OperationNotice {
  auditId: string | null;
  actorKind: "owner" | "personalAssistant" | string;
  actorName: string | null;
  subjectId: string | null;
  subjectName: string | null;
  projectId: string | null;
  audience: "subject" | "director" | string;
  count: number;
  changes: OperationChange[];
  changesTruncated: boolean;
}

export const OPERATION_NOTICE_SCHEMA = "cutex.operation.changed.v1";

/**
 * A member operation notice from its fields (`cutex.operation.changed.v1`, `code: operation_changed`); null otherwise. The
 * older Chinese notices are composed sentences (grouped steps, versions, settings) and stay as cutex wrote them.
 */
export function operationNotice(view: SystemEventView | null, sourceKind: string | null = null): OperationNotice | null {
  const data = view?.schema === OPERATION_NOTICE_SCHEMA && sourceKind !== "agent" ? view.data : null;
  if (!data || data.code !== "operation_changed") return null;
  const changes = (Array.isArray(data.changes) ? data.changes : []).flatMap((raw): OperationChange[] => {
    const c = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
    const change = c ? str(c.change) : null;
    if (!c || !change) return [];
    const settings = (Array.isArray(c.settings) ? c.settings : []).flatMap((s): OperationSetting[] => {
      const row = s && typeof s === "object" ? (s as Record<string, unknown>) : null;
      const field = row ? str(row.field) : null;
      return row && field ? [{ field, before: str(row.before), after: str(row.after) }] : [];
    });
    const op = c.operatorChange === "granted" || c.operatorChange === "revoked" ? c.operatorChange : null;
    return [{ change, version: typeof c.version === "number" ? c.version : null, operatorChange: op, settings }];
  });
  if (!changes.length) return null;
  return {
    auditId: str(data.auditId), actorKind: str(data.actorKind) ?? "owner", actorName: str(data.actorName), subjectId: str(data.subjectId),
    subjectName: str(data.subjectName), projectId: str(data.projectId), audience: str(data.audience) ?? "subject",
    count: typeof data.count === "number" ? data.count : changes.length, changes, changesTruncated: data.changesTruncated === true,
  };
}

/** A personal-assistant communication's default title (English, or the older Chinese one): which one; null for an author's own title. */
export function paDefaultSummary(summary: string | null | undefined): "paCommunication" | "directorNote" | "directorReply" | null {
  switch ((summary ?? "").trim()) {
    case "PA communication": case "PA 通信": return "paCommunication";
    case "Director note": case "主管留言": return "directorNote";
    case "Director reply": case "主管回复": return "directorReply";
    default: return null;
  }
}

/** cutex's line for an image the receiving host could not take (English with its reason, or the older Chinese line). */
export const IMAGE_UNAVAILABLE_LINE = /^(?:\[image_unavailable reason=([a-z_-]+)\] [^\n]*|\[image_unavailable:([a-z_-]+)\]|接收主机无法接收此图片。)$/gm;

// ── Service-management notices (cutex services/change_notice.rs; owner 2026-12-28: five raw `{"actor":…,"type":
// "SERVICE_CHANGED"}` rows after five edits). Sent by `cutex-services` as JSON, as is or after a `Message Type:
// SERVICE_CHANGED` envelope: schemaVersion 1 is one service ({service, changes}); 2 merges one actor's edits to several
// services ({services: [{service, changes}]}). Only from that sender id (an agent never sends as `cutex-…`).

export const SERVICE_CHANGE_EVENT = "SERVICE_CHANGED";
export const SERVICE_CHANGE_SOURCE = "cutex-services";

export interface ServiceChangeItem {
  /** update / restart / start / stop / wake / unregister (another word is kept as written). */
  action: string;
  at: string | null;
  before: Readonly<Record<string, unknown>>;
  after: Readonly<Record<string, unknown>>;
  reason: string | null;
  /** Fields cutex left out (`command`, `cwd`): the recipient may no longer manage the service. */
  withheld: string[];
}
export interface ServiceChangeEntry { slug: string; name: string; projectId: string | null; changes: ServiceChangeItem[] }
export interface ServiceChangeNotice {
  actor: { kind: string; name: string; id: string | null };
  services: ServiceChangeEntry[];
}

const record = (v: unknown): Readonly<Record<string, unknown>> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** The JSON object a system text carries: the whole text, or the payload after a `Message Type:` envelope. */
export function systemJson(text: string): { type: string; payload: Readonly<Record<string, unknown>> } | null {
  const body = (systemEnvelope(text)?.payload ?? text).trim();
  if (!body.startsWith("{")) return null;
  try {
    const payload = record(JSON.parse(body));
    const type = payload && str(payload.type);
    return payload && type ? { type: type.trim(), payload } : null;
  } catch {
    return null;
  }
}

function serviceEntry(service: unknown, changes: unknown): ServiceChangeEntry | null {
  const s = record(service);
  const slug = s && str(s.slug);
  if (!s || !slug || !Array.isArray(changes) || changes.length === 0) return null;
  const items: ServiceChangeItem[] = [];
  for (const raw of changes) {
    const c = record(raw);
    const action = c && str(c.action);
    if (!c || !action) return null;
    const withheld = Array.isArray(c.withheldFields) ? c.withheldFields.filter((f): f is string => typeof f === "string") : [];
    items.push({ action, at: iso(c.at), before: record(c.before) ?? {}, after: record(c.after) ?? {}, reason: str(c.reason)?.trim() ?? null, withheld });
  }
  return { slug, name: str(s.name)?.trim() || slug, projectId: str(s.projectId), changes: items };
}

/** A service-management notice from `cutex-services`, or null (anything else, or a payload it cannot read). */
export function serviceChange(input: { text: string; sourceId?: string | null; eventType?: string | null }): ServiceChangeNotice | null {
  if (input.sourceId !== SERVICE_CHANGE_SOURCE) return null;
  if (input.eventType && input.eventType !== SERVICE_CHANGE_EVENT) return null;
  const json = systemJson(input.text);
  if (!json || json.type !== SERVICE_CHANGE_EVENT) return null;
  const p = json.payload;
  const a = record(p.actor);
  const name = a && str(a.name);
  if (!a || !name || !str(a.kind)) return null;
  const actor = { kind: str(a.kind)!, name: name.trim(), id: str(a.id) };
  let services: (ServiceChangeEntry | null)[];
  if (p.schemaVersion === 1) services = [serviceEntry(p.service, p.changes)];
  else if (p.schemaVersion === 2 && Array.isArray(p.services) && p.services.length > 0) services = p.services.map((entry) => serviceEntry(record(entry)?.service, record(entry)?.changes));
  else return null;
  return services.every((s): s is ServiceChangeEntry => s !== null) ? { actor, services } : null;
}
