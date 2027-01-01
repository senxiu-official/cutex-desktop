// A project's memory card: 项目 › 记忆 and a 个人助理's 记忆 › 家项目记忆 (the assistant's hidden coordination project,
// owner 2026-12-31). The same page, versions and undo either way; cutex's features decide what it offers.
import type { ReactNode } from "react";
import { useI18n } from "../../i18n";
import { Section, SettingsGroup } from "../settings/Form";
import { ProjectMemoryList } from "../ProjectMemory";
import { ProjectMemoryPage } from "./MemoryPage";
import { useProjectMemory } from "../../lib/projectMemoryData";
import { useTargetFeatures } from "../../lib/targetHost";
import { shortenHome } from "../../lib/workspace";
import { isOwnerFeatures } from "../../../../shared/users";
import { PROJECT_MEMORY_FEATURE, PROJECT_MEMORY_INDEX_V2_FEATURE } from "../../../../shared/projectMemory";
import { MEMORY_CREATED_VERSION_FEATURE, MEMORY_REVERT_FEATURE, MEMORY_REWIND_RELEASE_FEATURE } from "../../../../shared/memoryRevert";

export function ProjectMemorySection({ hostId, projectId, focus = null, title, hint }: {
  hostId: string;
  projectId: string;
  /** A file to show first (a deep link's part). */
  focus?: string | null;
  /** Defaults: 项目记忆 and its hint. */
  title?: ReactNode;
  hint?: string;
}) {
  const { t } = useI18n();
  const features = useTargetFeatures();
  const owner = isOwnerFeatures(features);
  const { memory, reload } = useProjectMemory(projectId);
  const base = hint ?? t("projects.memoryHint");
  const editable = features.has(PROJECT_MEMORY_FEATURE);
  return (
    <Section title={title ?? t("projects.memory")} hint={memory ? `${base} · ${shortenHome(memory.dir)}` : base}>
      <SettingsGroup agents="none" source="host">
        {/* cutex project-memory-index-v2: groups, area filter, search, 需要处理 and a generated index; older hosts keep the list. */}
        {features.has(PROJECT_MEMORY_INDEX_V2_FEATURE)
          ? <ProjectMemoryPage hostId={hostId} projectId={projectId} memory={memory} editable={editable} history={editable && features.has(MEMORY_REVERT_FEATURE) && owner} rewindRelease={features.has(MEMORY_REWIND_RELEASE_FEATURE) && owner} createdVersions={features.has(MEMORY_CREATED_VERSION_FEATURE)} focus={focus} onChanged={reload} />
          : <ProjectMemoryList hostId={hostId} projectId={projectId} memory={memory} editable={editable} onChanged={reload} />}
      </SettingsGroup>
    </Section>
  );
}
