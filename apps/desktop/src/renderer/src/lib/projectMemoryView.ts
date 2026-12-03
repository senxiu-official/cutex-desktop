// 项目 → 记忆 (cutex project-memory-index-v2, owner 2026-12-01): grouping, filtering, search and problem wording of a
// project's memory list. Plain helpers, so the component files keep Fast Refresh. cutex owns the checks (`problems`,
// `indexProblems`); this only words them and filters client-side, as the contract asks.
import type { MemoryCheck, ProjectMemoryEntryView, ProjectMemoryView } from "../../../shared/ipc";
import { parseMemory } from "../../../shared/projectMemory";
import type { MessageKey } from "../i18n";

/** project-memory-index-v2: the editor's 区域 and 复查日期, and cutex generating MEMORY.md. */
export interface MemoryIndexV2 { vocabulary: string[]; labels: Record<string, string> }

export function memoryIndexV2(memory: ProjectMemoryView): MemoryIndexV2 {
  const vocabulary = Array.isArray(memory.areaVocabulary) ? memory.areaVocabulary.filter((s): s is string => typeof s === "string") : [];
  const raw = memory.areaLabels && typeof memory.areaLabels === "object" ? memory.areaLabels : {};
  const labels: Record<string, string> = {};
  for (const [slug, label] of Object.entries(raw)) if (typeof label === "string" && label.trim()) labels[slug] = label.trim();
  return { vocabulary, labels };
}

/** The display name of an area slug: the project's label when cutex sends one, else the slug. */
export const areaLabel = (v2: MemoryIndexV2, slug: string) => v2.labels[slug] || slug;

/** A memory file as read: its body when it has a frontmatter block (the row already shows name, type and description). */
export function shownBody(content: string): string {
  const d = parseMemory(content);
  return d.frontmatter ? d.body : content;
}

/** The four kinds (GLOSSARY: 关于你 / 工作反馈 / 项目背景 / 外部参考), then anything else. */
export const MEMORY_GROUPS = ["user", "feedback", "project", "reference", "other"] as const;
export type MemoryGroup = (typeof MEMORY_GROUPS)[number];
export const MEMORY_GROUP_KEY: Record<MemoryGroup, MessageKey> = {
  user: "projects.memoryPage.group.user",
  feedback: "projects.memoryPage.group.feedback",
  project: "projects.memoryPage.group.project",
  reference: "projects.memoryPage.group.reference",
  other: "projects.memoryPage.group.other",
};
export const memoryGroupOf = (entry: Pick<ProjectMemoryEntryView, "type">): MemoryGroup =>
  entry.type === "user" || entry.type === "feedback" || entry.type === "project" || entry.type === "reference" ? entry.type : "other";

const CHECK_KEY: Record<string, MessageKey> = {
  invalid_frontmatter: "projects.memoryPage.check.invalid_frontmatter",
  missing_description: "projects.memoryPage.check.missing_description",
  description_too_long: "projects.memoryPage.check.description_too_long",
  name_mismatch: "projects.memoryPage.check.name_mismatch",
  invalid_areas: "projects.memoryPage.check.invalid_areas",
  unknown_area: "projects.memoryPage.check.unknown_area",
  invalid_review: "projects.memoryPage.check.invalid_review",
  review_due: "projects.memoryPage.check.review_due",
  body_too_large: "projects.memoryPage.check.body_too_large",
  missing_local_path: "projects.memoryPage.check.missing_local_path",
  index_lines_near_limit: "projects.memoryPage.check.index_lines_near_limit",
  index_bytes_near_limit: "projects.memoryPage.check.index_bytes_near_limit",
  index_disk_limit: "projects.memoryPage.check.index_disk_limit",
  invalid_area_vocabulary: "projects.memoryPage.check.invalid_area_vocabulary",
  index_header_too_long: "projects.memoryPage.check.index_header_too_long",
};

/** One check in words: the code's label (a generic one for a future code), its value, and actual / limit when sent. */
export function memoryCheckText(t: (key: MessageKey, vars?: Record<string, string | number>) => string, check: MemoryCheck): string {
  const key = CHECK_KEY[check.code];
  const value = typeof check.value === "string" ? check.value : "";
  const base = key ? t(key, { value }) : t("projects.memoryPage.check.other", { code: check.code });
  const sized = typeof check.actual === "number" && typeof check.limit === "number";
  return sized ? `${base} (${t("projects.memoryPage.check.size", { actual: check.actual!, limit: check.limit! })})` : base;
}

export const entryChecks = (entry: ProjectMemoryEntryView): MemoryCheck[] =>
  Array.isArray(entry.problems) ? entry.problems.filter((p): p is MemoryCheck => !!p && typeof p.code === "string") : [];
export const entryAreas = (entry: ProjectMemoryEntryView): string[] =>
  Array.isArray(entry.areas) ? entry.areas.filter((a): a is string => typeof a === "string") : [];

/** "" (no filter) | a slug | NO_AREA (entries without a tag). */
export const NO_AREA = "\u0000none";

export interface MemoryFilter {
  /** Selected areas (any of them matches); empty = all. */
  areas: ReadonlySet<string>;
  needsOnly: boolean;
  query: string;
}

/** Whether an entry passes the filter. `body`: its text when already read (search covers it), else name + description only. */
export function memoryMatches(entry: ProjectMemoryEntryView, filter: MemoryFilter, body: string | undefined): boolean {
  if (filter.needsOnly && entryChecks(entry).length === 0) return false;
  if (filter.areas.size) {
    const areas = entryAreas(entry);
    if (!(areas.some((a) => filter.areas.has(a)) || (areas.length === 0 && filter.areas.has(NO_AREA)))) return false;
  }
  const q = filter.query.trim().toLowerCase();
  if (!q) return true;
  const hay = [entry.name, entry.file, entry.description ?? "", body ?? ""].join("\n").toLowerCase();
  return q.split(/\s+/).every((word) => hay.includes(word));
}

/** Per-area counts over all entries (the chip's number), with NO_AREA for untagged ones. */
export function areaCounts(entries: readonly ProjectMemoryEntryView[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    const areas = entryAreas(e);
    if (!areas.length) out.set(NO_AREA, (out.get(NO_AREA) ?? 0) + 1);
    for (const a of new Set(areas)) out.set(a, (out.get(a) ?? 0) + 1);
  }
  return out;
}
