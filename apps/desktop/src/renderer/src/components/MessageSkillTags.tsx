// The skills an owner message was sent with, as small tags at the top of its bubble (gallery review 2026-12-05: a
// message with a skill looked like any other; the skill only came back on 编辑并重发). The path is the tooltip.
import type { MessageSkill } from "../../../shared/input";
import { useI18n } from "../i18n";

export function MessageSkillTags({ skills }: { skills: readonly MessageSkill[] }) {
  const { t } = useI18n();
  return (
    <span className="mb-1 flex flex-wrap gap-1 whitespace-normal" data-message-skills="">
      {skills.map((skill) => (
        <span key={skill.path} title={skill.path} data-message-skill={skill.name} className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-md bg-surface-2 px-1.5 py-px font-sans text-meta/[inherit] text-muted">
          <span className="shrink-0 text-subtle">{t("message.skillTag")}</span>
          <span className="min-w-0 truncate font-medium text-foreground">{skill.name}</span>
        </span>
      ))}
    </span>
  );
}
