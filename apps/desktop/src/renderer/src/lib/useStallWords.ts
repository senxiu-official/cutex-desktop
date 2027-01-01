// r357: a stalled delegation's line in plain words (lib/continuationStory), for 接下来 rows and the handler's composer line.
import type { AskSummary } from "../../../shared/ipc";
import { continuationFacts } from "../../../shared/continuationFacts";
import { useI18n } from "../i18n";
import { pausedStory } from "./continuationStory";
import { STALL_WAKES } from "./continuationWait";
import { useClock } from "./time";

export function useStallWords(d: AskSummary): { text: string; tip: string } | null {
  const { t } = useI18n();
  const wait = d.continuationWait;
  const facts = wait?.state === "paused" ? continuationFacts(wait) : null;
  // Only a stalled row's words count time (review P3-5): other rows do not re-render on the clock.
  const now = useClock(!!facts);
  if (!facts) return null;
  const story = pausedStory(t as never, facts, now, STALL_WAKES);
  return { text: [story.short, story.notice].filter(Boolean).join(" · "), tip: [story.full, story.notice, ...story.tip].filter(Boolean).join("\n") };
}
