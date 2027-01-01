// 作业 (cutex Job Service, Linux hosts): the status category (step 2), the 作业 page and its sidebar
// entry (step 3). The entry is hidden, not greyed, where the host has no Job Service (§13.2).
// NCI remote jobs on the 作业 page (source / PBS id / stale hint / 手动标记 / 复制 PBS 作业号) render
// only while module `nci` (NCI 远程作业, default off) is on; its settings guide lives in modules/nci.
import { JOB_SERVICE_FEATURE } from "../../lib/jobs";
import { ICONS } from "@cutex-desktop/ui-icons";
import { pageTitle } from "../react";
import { defineModule } from "../slots";
import { JobCompletionRow } from "./JobCompletionRow";
import { JOB_COMPLETION_SCHEMA } from "./jobCompletion";
import { JobToolRow } from "./JobToolRow";
import { isJobTool } from "./jobToolCall";
import { JobsPage } from "./JobsPage";
import { JobsBody, JobsMeta, JobsStatusBar } from "./JobStatus";
import { useJobsStatus } from "./useJobsStatus";

export default defineModule({
  id: "jobs",
  titleKey: "jobs.title",
  descriptionKey: "jobs.description",
  // The Job Service is an optional cutex component (components spec v2): the 作业 page shows the
  // component card (install / update cutex / …) while the host's job-service is not ready.
  requires: { capabilities: [JOB_SERVICE_FEATURE], component: "job-service" },
  contributes: {
    "conversation.status": [
      { id: "jobs.status", order: 600, titleKey: "jobs.statusTitle", defaultPlace: "both", useStatus: useJobsStatus, Meta: JobsMeta, Body: JobsBody, Bar: JobsStatusBar, icon: ICONS.waiting },
    ],
    "nav.primary": [{ id: "jobs.nav", order: 600, icon: ICONS.waiting, titleKey: "jobs.nav", unavailable: "hide", target: { page: "jobs.page" } }],
    "main.page": [{ id: "jobs.page", Page: JobsPage, useTitle: pageTitle("jobs.nav") }],
    // 作业结束通知: one localized line from cutex's structured view (the model text is English, for the agent).
    "timeline.received": [{ id: "jobs.completion", order: 100, schemas: [JOB_COMPLETION_SCHEMA], Row: JobCompletionRow }],
    "timeline.tool": [{ id: "jobs.tool", order: 425, match: isJobTool, Row: JobToolRow }],
  },
});
