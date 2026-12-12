// Who an approval waits for (owner 2026-12-05 「要我处理」 vs 「主管会处理」): a delegation's routing review between
// members of a project is the project's Director's to decide (cutex routing_policy management_authority: the owner or
// the current Director); with no Director seated, only the owner can. A capability review, an owner approval
// (`/v2/approvals`), a decision card or anything without typed review references stays the owner's. Decided from the
// records' own fields (`reviewRefs[].kind`, the project's Director seat), never from their text.
import type { AskSummary, SidebarSnapshot } from "../../../shared/ipc";
import { reviewReferences } from "../../../shared/delegationReviews";

/** The projects of a host's sidebar with a Director seated. */
export function directorProjects(snapshot: Pick<SidebarSnapshot, "projects"> | null | undefined): ReadonlySet<string> {
  return new Set((snapshot?.projects?.projects ?? []).filter((p) => !!p.director_cutex_session_id).map((p) => p.project_id));
}

/** A routing review of a project with a Director: the Director handles it (not counted as the owner's). */
export function routingForDirector(projectId: string | null | undefined, directors: ReadonlySet<string> | undefined): boolean {
  return !!projectId && directors?.has(projectId) === true;
}

/** A delegation waiting only on routing reviews its project's Director can decide. */
export function directorHandlesReview(d: Pick<AskSummary, "execution" | "projectId" | "reviewRef" | "reviewRefs">, directors: ReadonlySet<string> | undefined): boolean {
  if (d.execution !== "pendingReview") return false;
  const refs = reviewReferences(d);
  return refs.length > 0 && refs.every((r) => r.kind === "routing" && routingForDirector(r.projectId ?? d.projectId, directors));
}
