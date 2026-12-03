// The 个人助理 surface's scope picker (owner 2026-11-29; a menu like the title bar's host picker). The button is the
// surface's title: the chosen assistant's avatar and name (its host when there are several), 全部 or 创建. The menu:
// 全部 with what waits (only with more than one assistant), then every assistant by host (state when not ready, what
// waits, ✓ on the chosen one, › opens its conversation), then 创建个人助理.
import { Layers, Plus } from "lucide-react";
import { useI18n, type MessageKey } from "../../i18n";
import { Avatar } from "../../components/Avatar";
import { PickerMenu, type PickerRow, type PickerSection } from "../../components/PickerMenu";
import { CountBadge } from "../../components/Tag";
import { openHostAgent } from "../../lib/hostLists";
import { availabilityKey, requestGroup } from "../../lib/personalAssistants";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import { rowKey, type PaHost, type PaRow } from "./paHooks";
import { useAgentAvatar } from "../../lib/agentAvatar";

export type PaPageSelection = { kind: "assistant"; key: string } | { kind: "new" } | { kind: "all" };

function PaAvatar({ hostId, assistant, size }: { hostId: string; assistant: PaAssistant; size: number }) {
  const avatar = useAgentAvatar(assistant.sessionId);
  return <Avatar name={assistant.config.name} avatar={avatar} seed={assistant.sessionId ?? assistant.id} size={size} />;
}

const decideOf = (r: PaRow) => r.requests.filter((q) => requestGroup(q.state) === "decide").length;

export function AssistantPicker({ rows, hosts, shown, onPick, hostInFace = true }: { rows: readonly PaRow[]; hosts: readonly PaHost[]; shown: PaPageSelection | null; onPick(next: PaPageSelection): void; /** The host after the name (off where a host chip follows). */ hostInFace?: boolean }) {
  const { t } = useI18n();
  const multi = new Set(rows.map((r) => r.hostId)).size > 1;
  const hostLabel = (hostId: string) => hosts.find((h) => h.hostId === hostId)?.label ?? hostId;
  const decideAll = rows.reduce((n, r) => n + decideOf(r), 0);
  const stateOf = (r: PaRow) => {
    const availability = r.view?.availability ?? "provisioning";
    if (availability === "ready") return null;
    const known = availabilityKey(availability, r.view?.availabilityReason);
    return known ? t(`personal-assistants.availability.${known}` as MessageKey) : availability;
  };
  const byHost = new Map<string, PaRow[]>();
  for (const r of rows) byHost.set(r.hostId, [...(byHost.get(r.hostId) ?? []), r]);
  const sections: PickerSection[] = [
    // 全部: only when there is more than one assistant to put together.
    ...(rows.length > 1 ? [{
      key: "all",
      rows: [{
        key: "all",
        lead: <Layers size={14} className="shrink-0 text-muted" />,
        label: t("personal-assistants.alaune.all"),
        trail: decideAll > 0 ? <CountBadge count={decideAll} tone="attention" /> : undefined,
        selected: shown?.kind === "all",
        onPick: () => onPick({ kind: "all" }),
        attrs: { "data-pa-pick": "all" },
      }],
    }] : []),
    ...[...byHost].map(([hostId, list]): PickerSection => ({
      key: `host:${hostId}`,
      title: multi ? hostLabel(hostId) : t("personal-assistants.nav"),
      rows: list.map((r): PickerRow => {
        const key = rowKey(r.hostId, r.assistant.id);
        const decide = decideOf(r);
        const sessionId = r.assistant.sessionId;
        return {
          key,
          lead: <PaAvatar hostId={r.hostId} assistant={r.assistant} size={18} />,
          label: r.assistant.config.name,
          sub: stateOf(r) ?? undefined,
          trail: decide > 0 ? <CountBadge count={decide} tone="attention" /> : undefined,
          selected: shown?.kind === "assistant" && shown.key === key,
          onPick: () => onPick({ kind: "assistant", key }),
          ...(sessionId ? { chevron: { label: t("personal-assistants.open"), run: () => void openHostAgent(r.hostId, sessionId) } } : {}),
          attrs: { "data-pa-pick": key },
        };
      }),
    })),
    {
      key: "new",
      rows: [{
        key: "new",
        lead: <Plus size={14} className="shrink-0 text-muted" />,
        label: t("personal-assistants.create"),
        selected: shown?.kind === "new",
        onPick: () => onPick({ kind: "new" }),
        attrs: { "data-pa-pick": "new" },
      }],
    },
  ];
  const current = shown?.kind === "assistant" ? rows.find((r) => rowKey(r.hostId, r.assistant.id) === shown.key) : undefined;
  const face = current ? (
    <>
      <PaAvatar hostId={current.hostId} assistant={current.assistant} size={24} />
      <span className="min-w-0 truncate">{current.assistant.config.name}</span>
      {multi && hostInFace && <span className="shrink-0 text-meta/[inherit] font-normal text-subtle">· {hostLabel(current.hostId)}</span>}
    </>
  ) : shown?.kind === "all" ? (
    <>
      <Layers size={16} className="shrink-0 text-muted" />
      <span className="min-w-0 truncate">{t("personal-assistants.alaune.all")}</span>
    </>
  ) : (
    <>
      <Plus size={16} className="shrink-0 text-muted" />
      <span className="min-w-0 truncate">{t("personal-assistants.create")}</span>
    </>
  );
  return <PickerMenu size="md" face={face} label={t("personal-assistants.picker.label")} tip={t("personal-assistants.picker.label")} sections={sections} attrs={{ "data-pa-picker": shown?.kind === "assistant" ? shown.key : shown?.kind ?? "" }} />;
}
