// English strings of ./i18n.ts, apart from the zh-CN source so they stay out of the entry chunk: they load with the
// en catalog (i18n/index.tsx), only when the UI or a search needs English (0.2.0 beta perf audit, 2026-10-24).
import type { zhCN } from "./i18n";

export const en: Record<keyof typeof zhCN, string> = {
  "diff.title": "Diff",
  "diff.description": "View workspace Git changes and file changes from individual turns in the {{shelf}}",
  "diff.view": "Diff",
  "diff.turnTab": "This turn · {name}",
  "diff.turnBadge": "Changes in this turn",
  "diff.staged": "staged",
  "diff.noDiff": "No differences",
  "diff.truncated": "The diff for this file was truncated. Only the beginning is shown.",
  "diff.truncatedEmpty": "The diff for this file was truncated. No content was returned.",
  "diff.retrying": "The diff can’t be read right now; retrying…",
  "diff.failed": "Unable to read the diff",
  "diff.noScope": "This {{agent}} has no working directory; no git diff.",
  "diff.noWorkspaceFs": "This host's {{core}} has no workspace routes (needs workspace-fs); upgrade {{core}}",
  "diff.turnGone": "A turn's change text is kept only for the run that opened it. Go back to that turn and click View changes again.",
  "diff.textGone": "This comparison is kept only for the run that opened it; open it again from where it came from.",
};
