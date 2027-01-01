// timeline.tool for a Director's `director_request_respond` (./directorRequestTool): the request's status line.
import type { RawItem } from "../../lib/timeline";
import { TimelineRowFallback } from "../TimelineRowFallback";
import { directorRespondOfTool } from "./directorRequestTool";
import { RequestUpdateView } from "./RequestUpdateRow";

export function DirectorRespondRow({ item }: { item: RawItem; sessionId: string }) {
  const update = directorRespondOfTool(item);
  return update ? <RequestUpdateView update={update} /> : <TimelineRowFallback />;
}
