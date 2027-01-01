// 主管改成员设置 in a member's timeline (shared/memberSettings.ts; owner 2026-12-02): one compact row per change — who,
// what, before → after, when it applies — and the owner's 撤销 for an applied Director or assistant change. A request cutex could
// not confirm is a row of its own look (结果未确认) with nothing to undo; an owner's undo is a row saying what went back.
import { useState } from "react";
import { memberSettingsUndoable, type MemberSettingKey, type MemberSettingsRecord } from "../../../shared/memberSettings";
import { apiFor } from "../bridge";
import { useI18n, type MessageKey } from "../i18n";
import { gptFamilyLabel } from "../lib/modelDisplay";
import { effortName } from "../lib/effortDisplay";
import { featuresOf, sidebarOf, useApp } from "../store";
import { isOwnerFeatures } from "../../../shared/users";
import { Icon } from "@cutex-desktop/ui-icons";

const REVERT_ERRORS = new Set(["member_settings_revert_conflict", "member_settings_previous_value_unavailable", "member_settings_event_not_found", "member_busy", "owner_required", "unsupported", "unreachable"]);
const SPEED: Record<string, string> = { default: "speed.standard", standard: "speed.standard", priority: "speed.fast", fast: "speed.fast", ultrafast: "speed.ultrafast" };

type T = ReturnType<typeof useI18n>["t"];

function valueText(t: T, key: MemberSettingKey, value: string | null): string {
  if (value === null) return t("projects.memberSettings.unset");
  if (key === "model") return gptFamilyLabel(value) ?? value;
  if (key === "reasoningEffort") return effortName(t, value);
  if (key === "serviceTier") return SPEED[value] ? t(SPEED[value] as MessageKey) : value;
  return value;
}

/** 「模型 a → b · 推理强度 中 → 高」 (from = the values before, to = after; an undo shows them the other way). */
export function changeParts(t: T, record: MemberSettingsRecord): { key: MemberSettingKey; label: string; from: string; to: string }[] {
  return (["model", "reasoningEffort", "serviceTier"] as const).flatMap((key) => {
    const c = record.changes[key];
    return c ? [{ key, label: t(`projects.memberSettings.key.${key}` as MessageKey), from: valueText(t, key, c.before), to: valueText(t, key, c.after) }] : [];
  });
}

export function MemberSettingsRow({ record, all, hostId, sessionId }: { record: MemberSettingsRecord; all: readonly MemberSettingsRecord[]; hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const owner = useApp((s) => isOwnerFeatures(featuresOf(s, hostId)));
  const actorName = useApp((s) => {
    const id = record.actor.sessionId;
    const found = id ? [...(sidebarOf(s, hostId)?.active ?? []), ...(sidebarOf(s, hostId)?.retired ?? [])].find((r) => r.cutexSessionId === id) : undefined;
    return found?.displayName || record.actor.displayName || id || "";
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unknown = record.outcome === "unknown";
  const undoneBy = all.find((r) => r.revertsEventId === record.eventId && r.outcome === "applied");
  const canUndo = owner && memberSettingsUndoable(record, all);
  const isUndo = !!record.revertsEventId;
  const undo = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFor(hostId).revertMemberSettings(sessionId, record.eventId);
      if (!r.ok) setError(REVERT_ERRORS.has(r.code) ? t(`projects.memberSettings.error.${r.code}` as MessageKey) : t("projects.memberSettings.error.other", { message: r.message || r.code }));
    } catch (e) {
      setError(t("projects.memberSettings.error.other", { message: String((e as Error)?.message ?? e) }));
    } finally {
      setBusy(false);
    }
  };
  const actorLabel = record.actor.kind === "personalAssistant" ? "projects.memberSettings.assistant" : "projects.memberSettings.director";
  const who = record.actor.kind === "owner" ? t("projects.memberSettings.you") : t(actorLabel, { name: actorName }).trim();
  const lead = isUndo ? t("projects.memberSettings.undid", { who }) : unknown ? t("projects.memberSettings.requested", { who }) : t("projects.memberSettings.changed", { who });
  const at = new Date(record.changedAt);
  const time = Number.isNaN(at.getTime()) ? "" : at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <div
      className={`my-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md px-2 py-1 text-xs ${unknown ? "border border-dashed border-warn/50 text-muted" : "bg-surface-2/60 text-muted"}`}
      data-member-settings={record.eventId}
      data-member-settings-outcome={record.outcome}
    >
      <Icon name="options" size="xs" className="shrink-0 text-subtle" />
      <span className="text-foreground">{lead}</span>
      {changeParts(t, record).map((p) => (
        <span key={p.key} className="whitespace-nowrap" data-member-settings-change={p.key}
          title={p.key === "model" ? [record.changes.model?.before, record.changes.model?.after].filter(Boolean).join(" → ") : undefined}>
          <span className="text-subtle">{p.label}</span> {p.from} <Icon name="to" size="xs" inline className="text-subtle" /> <span className="text-foreground">{p.to}</span>
        </span>
      ))}
      {record.effectiveWhen && !unknown && <span className="text-subtle">{t(record.effectiveWhen === "nextStart" ? "projects.memberSettings.nextStart" : "projects.memberSettings.nextTurn")}</span>}
      {unknown && (
        <span className="rounded bg-attention-soft px-1 text-caption text-warn-text" title={t("projects.memberSettings.unknownHint")} data-member-settings-unknown="">
          {t("projects.memberSettings.unknown")}
        </span>
      )}
      {undoneBy && <span className="rounded bg-surface-2 px-1 text-caption text-subtle" data-member-settings-undone="">{t("projects.memberSettings.undone")}</span>}
      {time && <span className="text-caption text-subtle">{time}</span>}
      {canUndo && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void undo()}
          title={t("projects.memberSettings.undoHint")}
          className="ml-auto flex items-center gap-1 rounded px-1 text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-50"
          data-member-settings-undo=""
        >
          {busy && <Icon name="loading" size="xs" className="animate-spin" />}
          {t("projects.memberSettings.undo")}
        </button>
      )}
      {error && <p className="basis-full text-danger-text" role="alert">{error}</p>}
    </div>
  );
}
