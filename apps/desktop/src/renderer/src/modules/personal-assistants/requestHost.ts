import type { PaRequest } from "../../../../shared/personalAssistants";
import type { PaHost } from "./paHooks";

/** The director sits on the project's host. The request and the assistant still belong to home. */
export function requestHostOf(request: Pick<PaRequest, "projectRef">, home: PaHost | undefined, hosts: readonly PaHost[] = []): PaHost | undefined {
  const ref = request.projectRef;
  if (!ref || ref.instanceId === home?.instanceId) return home;
  const matches = hosts.filter(h => h.instanceId === ref.instanceId && h.online);
  return matches.length === 1 ? matches[0] : undefined;
}
