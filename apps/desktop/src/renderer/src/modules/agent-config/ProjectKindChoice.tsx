// 临时项目 / 新建项目 / 已有项目 on 新建智能体 (owner 2026-12-09): three visible choices with a plain line each, instead of
// one dropdown with 临时项目 at the top and 新项目… at the bottom. A choice that cannot be used says why on hover / focus
// (components/ReasonButton). The fields of the choice (new project's name and folder, the project picker) follow below.
import { Icon } from "@cutex-desktop/ui-icons";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n";
import { ChoiceCard, ChoiceGroup } from "../../components/ChoiceCard";

export type ProjectKind = "scratch" | "new" | "existing";

export function ProjectKindChoice({ value, onChange, scratchOk, reasons, disabled }: {
  value: ProjectKind;
  onChange(kind: ProjectKind): void;
  /** cutex allocates a temporary folder (human-agent-scratch); else the first choice is 「不加入项目」 with a folder. */
  scratchOk: boolean;
  /** Why a choice cannot be used now (null = it can). */
  reasons: Partial<Record<ProjectKind, string | null>>;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const items: { kind: ProjectKind; icon: ReactNode; title: string; line: string }[] = [
    { kind: "scratch", icon: <Icon name="folder" />, title: t(scratchOk ? "agent-config.newAgent.kind.scratch" : "agent-config.newAgent.kind.none"), line: t(scratchOk ? "agent-config.newAgent.kind.scratchLine" : "agent-config.newAgent.kind.noneLine") },
    { kind: "new", icon: <Icon name="add" />, title: t("agent-config.newAgent.kind.new"), line: t(value === "new" ? "agent-config.newAgent.kind.newLine" : "agent-config.newAgent.kind.newFolder") },
    { kind: "existing", icon: <Icon name="folderOpen" />, title: t("agent-config.newAgent.kind.existing"), line: t("agent-config.newAgent.kind.existingLine") },
  ];
  return (
    <ChoiceGroup label={t("agent-config.newAgent.project")} className="launch-project-kinds grid min-w-0 grid-cols-3 gap-1.5" data-launch-project-kind={value}>
      {items.map((item) => {
        const on = item.kind === value;
        return (
          <ChoiceCard key={item.kind} checked={on} disabled={disabled} reason={on ? null : (reasons[item.kind] ?? null)}
            data-project-kind={item.kind} onClick={() => onChange(item.kind)} icon={item.icon} label={item.title} hint={item.line} />
        );
      })}
    </ChoiceGroup>
  );
}
