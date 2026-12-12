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
  const schedule = SCHEDULE.exec(payload);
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
export function systemEventTip(text: string, system: "alarm" | "job" | "cutex" | null = null): SystemEventTip | null {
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
  if (SCHEDULE.test(plain)) return scheduleOrAlarm(plain);
  const done = job(plain);
  if (done) return done;
  if (system === "alarm" && plain.trim()) return scheduleOrAlarm(plain);
  return null;
}
