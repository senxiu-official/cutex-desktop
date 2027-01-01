// 时间线条目全览: what the gallery must show at least once (test/timelineGallery). A new timeline entry kind or tool
// row kind fails typecheck here until it is listed; a new timeline.tool / timeline.received registration fails the
// test until a case draws it.
import type { TimelineEntry } from "../../lib/timeline";
import type { StandardToolKind } from "../../lib/standardToolRows";
import type { WebToolModel } from "../../lib/webToolRows";

/** Every TimelineEntry kind (lib/timeline). */
export const ENTRY_KINDS = {
  user: true, agent: true, received: true, sent: true, tool: true, review: true, plan: true, checklist: true,
  reasoning: true, interaction: true, notice: true, other: true,
} as const satisfies Record<TimelineEntry["kind"], true>;

/** Every core standard tool row (lib/standardToolRows; conversation.standardTools). */
export const STANDARD_TOOL_KINDS = {
  read: true, search: true, tools: true, agents: true, memberRuntime: true, taskStop: true, artifactRead: true, actionStatus: true,
} as const satisfies Record<StandardToolKind, true>;

/** Every web tool row (lib/webToolRows; conversation.webTools). */
export const WEB_TOOL_KINDS = { webSearch: true, webPage: true } as const satisfies Record<WebToolModel["kind"], true>;

/** Turn states every gallery must show somewhere. */
export const TURN_STATES = ["completed", "inProgress", "failed", "interrupted"] as const;
