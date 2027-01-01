// A service-management notice (cutex `SERVICE_CHANGED` from `cutex-services`; owner 2026-12-28: five raw JSON rows after
// five edits) in the owner's interface language: one line — 「主人把「工具·礼包上架选择」的自动休眠从「不休眠」改为「24 小时」」 —
// and the details, change by change. Names, slugs and the actor's reason stay as written. Pure (tested).
import type { ServiceChangeEntry, ServiceChangeItem, ServiceChangeNotice } from "@cutex-desktop/cutex-client/systemEvents";
import type { MessageKey } from "../i18n";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export interface ServiceNoticeContext {
  /** A session id as this host names it, else the id. */
  nameOf(id: string): string;
  /** An ISO time as the chat labels it, or null. */
  labelAt?(iso: string): string | null;
}

/** The fields cutex lists (services/change_notice.rs `changes`); another one shows as its code. */
const FIELD: Readonly<Record<string, MessageKey>> = {
  state: "serviceNotice.field.state", displayName: "serviceNotice.field.displayName", runtime: "serviceNotice.field.runtime",
  port: "serviceNotice.field.port", path: "serviceNotice.field.path", lifetime: "serviceNotice.field.lifetime",
  idleStopPreset: "serviceNotice.field.idleStopPreset", idleTtlMinutes: "serviceNotice.field.idleTtlMinutes",
  ownerScope: "serviceNotice.field.ownerScope", ownerCutexSessionId: "serviceNotice.field.owner", projectId: "serviceNotice.field.projectId",
  archived: "serviceNotice.field.archived", command: "serviceNotice.field.command", cwd: "serviceNotice.field.cwd", envKeys: "serviceNotice.field.envKeys",
  registered: "serviceNotice.field.registered",
};

/** Field values with a name of their own (by field); others are shown as written. */
const VALUE: Readonly<Record<string, Readonly<Record<string, MessageKey>>>> = {
  state: { enabled: "serviceNotice.value.state.enabled", stopped: "serviceNotice.value.state.stopped", stoppedIdle: "serviceNotice.value.state.stoppedIdle" },
  idleStopPreset: { "1h": "serviceNotice.value.idle.1h", "24h": "serviceNotice.value.idle.24h", "7d": "serviceNotice.value.idle.7d", forever: "serviceNotice.value.idle.forever" },
  lifetime: { persistent: "serviceNotice.value.lifetime.persistent", ephemeral: "serviceNotice.value.lifetime.ephemeral" },
  ownerScope: { session: "serviceNotice.value.scope.session", project: "serviceNotice.value.scope.project" },
  runtime: { external: "serviceNotice.value.runtime.external", managed: "serviceNotice.value.runtime.managed", worker: "serviceNotice.value.runtime.worker", static: "serviceNotice.value.runtime.static", integration: "serviceNotice.value.runtime.integration" },
};

/** The actions cutex names (services/change_notice.rs Action). */
const ACTION: Readonly<Record<string, MessageKey>> = {
  restart: "serviceNotice.action.restart", start: "serviceNotice.action.start", stop: "serviceNotice.action.stop",
  wake: "serviceNotice.action.wake", unregister: "serviceNotice.action.unregister", update: "serviceNotice.action.update",
};
const VERB: Readonly<Record<string, MessageKey>> = {
  restart: "serviceNotice.verb.restart", start: "serviceNotice.verb.start", stop: "serviceNotice.verb.stop",
  wake: "serviceNotice.verb.wake", unregister: "serviceNotice.verb.unregister", update: "serviceNotice.verb.update",
};

const has = <V,>(map: Readonly<Record<string, V>>, key: string): boolean => Object.prototype.hasOwnProperty.call(map, key);
const NAMES_SHOWN = 3;

function fieldName(t: T, field: string): string {
  return has(FIELD, field) ? t(FIELD[field]!) : field;
}

function valueText(t: T, ctx: ServiceNoticeContext, field: string, value: unknown): string {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) return t("serviceNotice.value.none");
  if (typeof value === "boolean") return t(value ? "serviceNotice.value.yes" : "serviceNotice.value.no");
  if (Array.isArray(value)) return value.map((v) => String(v)).join(t("serviceNotice.listJoin"));
  if (field === "idleTtlMinutes" && typeof value === "number") return t("serviceNotice.value.minutes", { n: value });
  if (field === "ownerCutexSessionId" && typeof value === "string") return ctx.nameOf(value);
  const named = typeof value === "string" ? VALUE[field] : undefined;
  if (named && typeof value === "string" && has(named, value)) return t(named[value]!);
  return typeof value === "string" ? value : JSON.stringify(value);
}

function actorText(t: T, ctx: ServiceNoticeContext, notice: ServiceChangeNotice): string {
  if (notice.actor.kind === "owner") return t("serviceNotice.actor.owner");
  return notice.actor.id ? ctx.nameOf(notice.actor.id) : notice.actor.name;
}

/** The fields one change set, in cutex's order. */
function fieldsOf(change: ServiceChangeItem): string[] {
  return [...new Set([...Object.keys(change.after), ...Object.keys(change.before)])];
}

/** One sentence for one change to one service. */
function changeSentence(t: T, ctx: ServiceNoticeContext, actor: string, service: string, change: ServiceChangeItem): string {
  if (change.action !== "update") return t(has(ACTION, change.action) ? ACTION[change.action]! : "serviceNotice.action.other", { actor, service, code: change.action });
  const fields = fieldsOf(change);
  if (fields.length === 1) {
    const field = fields[0]!;
    return t("serviceNotice.set", { actor, service, field: fieldName(t, field), before: valueText(t, ctx, field, change.before[field]), after: valueText(t, ctx, field, change.after[field]) });
  }
  if (fields.length === 0) return t("serviceNotice.action.update", { actor, service });
  return t("serviceNotice.fields", { actor, service, fields: fields.map((f) => fieldName(t, f)).join(t("serviceNotice.listJoin")) });
}

function serviceSentence(t: T, ctx: ServiceNoticeContext, actor: string, entry: ServiceChangeEntry): string {
  if (entry.changes.length === 1) return changeSentence(t, ctx, actor, entry.name, entry.changes[0]!);
  return t("serviceNotice.many", { actor, service: entry.name, n: entry.changes.length });
}

/** The detail lines of one change: what it did, each field before → after, the reason, what was withheld. */
function changeDetails(t: T, ctx: ServiceNoticeContext, change: ServiceChangeItem): string[] {
  const when = change.at && ctx.labelAt ? ctx.labelAt(change.at) : null;
  const verb = t(has(VERB, change.action) ? VERB[change.action]! : "serviceNotice.verb.other", { code: change.action });
  const lines = [[when, verb].filter(Boolean).join(" · ")];
  for (const field of fieldsOf(change)) {
    lines.push(`  ${t("serviceNotice.detail.set", { field: fieldName(t, field), before: valueText(t, ctx, field, change.before[field]), after: valueText(t, ctx, field, change.after[field]) })}`);
  }
  if (change.reason) lines.push(`  ${t("serviceNotice.detail.reason", { reason: change.reason })}`);
  if (change.withheld.length) lines.push(`  ${t("serviceNotice.detail.withheld", { fields: change.withheld.map((f) => fieldName(t, f)).join(t("serviceNotice.listJoin")) })}`);
  return lines;
}

export function serviceNoticeTexts(t: T, ctx: ServiceNoticeContext, notice: ServiceChangeNotice): { summary: string; details: string } {
  const actor = actorText(t, ctx, notice);
  const services = notice.services;
  const summary = services.length === 1
    ? serviceSentence(t, ctx, actor, services[0]!)
    : t("serviceNotice.services", {
      actor, n: services.length,
      names: services.slice(0, NAMES_SHOWN).map((s) => t("serviceNotice.quoted", { name: s.name })).join(t("serviceNotice.listJoin"))
        + (services.length > NAMES_SHOWN ? t("serviceNotice.andMore") : ""),
    });
  const details = services.flatMap((entry) => [
    services.length > 1 || entry.changes.length > 1 ? t("serviceNotice.quoted", { name: entry.name }) : null,
    ...entry.changes.flatMap((change) => changeDetails(t, ctx, change)),
  ].filter((line): line is string => line !== null));
  return { summary, details: [summary, "", ...details].join("\n") };
}
