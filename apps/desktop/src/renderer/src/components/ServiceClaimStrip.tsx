// 认领候选 of a project (cutex `services-project-scope`, owner; lib/projectServices claimCandidates): the
// project's session services whose registrant is a former Director, archived, gone or no longer a
// member — one click turns one, or all, into a project service the current Director manages, at once with
// 撤销 (lib/undoToast; owner 2026-12-05). Shown in the Shelf project view and on the project page's 服务 tab; nothing on older hosts or
// when there is nothing to claim. Its keys live in the services module's catalog like the service menu's.
import { useMemo, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useArchivedAgents } from "../lib/useArchivedAgents";
import { apiFor } from "../bridge";
import { useI18n, type MessageKey } from "../i18n";
import { SERVICES_PROJECT_SCOPE_FEATURE } from "../../../shared/servicesSettings";
import { claimCandidates, scopePatch, serviceScope, type ClaimCandidate } from "../lib/projectServices";
import { useHostData } from "../lib/useHostScope";
import { offerUndo } from "../lib/undoToast";
import { EntityMention } from "./EntityIcon";
import { tNodes } from "../lib/textNodes";

const SHAPE = "shrink-0 rounded-md px-2 py-0.5 text-caption/[inherit]";
const IDLE = "border border-border text-muted hover:bg-hover hover:text-foreground disabled:opacity-50";

export function ServiceClaimStrip({ hostId, projectId, formerDirectors, className = "" }: { hostId: string; projectId: string; formerDirectors?: ReadonlySet<string>; className?: string }) {
  const { t } = useI18n();
  const data = useHostData(hostId);
  useArchivedAgents(hostId);
  const supported = data?.features.has(SERVICES_PROJECT_SCOPE_FEATURE) ?? false;
  const candidates = useMemo(() => (supported ? claimCandidates(data?.services, projectId, data?.sidebar, formerDirectors) : []), [supported, data?.services, data?.sidebar, projectId, formerDirectors]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!candidates.length) return null;
  const nameOf = (id: string | null) => (id && [...(data?.sidebar?.active ?? []), ...(data?.sidebar?.retired ?? [])].find((s) => s.cutexSessionId === id)?.displayName) || id;
  const claim = async (items: readonly ClaimCandidate[]) => {
    setBusy(true);
    setError("");
    // Each service's scope before the claim: 撤销 turns the claimed ones back (lib/projectServices scopePatch).
    const before = items.map(({ service }) => ({ slug: service.slug, projectId: service.projectId, scope: serviceScope(service) }));
    const results = await Promise.allSettled(items.map(({ service }) => apiFor(hostId).patchService(service.slug, scopePatch(service, "project")!)));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) setError(failed.reason instanceof Error ? failed.reason.message : String(failed.reason));
    setBusy(false);
    const claimed = before.filter((_, i) => results[i]!.status === "fulfilled");
    if (!claimed.length) return;
    offerUndo(t("undoToast.claimedN", { n: claimed.length }), async () => {
      const undone = await Promise.allSettled(claimed.flatMap(({ slug, projectId, scope }) => {
        const inverse = scopePatch({ ownerScope: "project", projectId }, scope);
        return inverse ? [apiFor(hostId).patchService(slug, inverse)] : [];
      }));
      const refused = undone.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (refused) throw refused.reason;
    });
  };
  return (
    <section data-testid="service-claims" aria-label={t("services.claim.title")} className={`rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-meta/[inherit] ${className}`}>
      <div className="flex items-center gap-2">
        <Icon name="browser" className="shrink-0 text-warn-text" />
        <b className="min-w-0 flex-1 truncate">{t("services.claim.title")} · {candidates.length}</b>
        {candidates.length > 1 && (
          <button type="button" className={`${SHAPE} ${IDLE}`} disabled={busy} data-testid="service-claim-all" onClick={(e) => { e.stopPropagation(); void claim(candidates); }}>
            {t("services.claim.all")}
          </button>
        )}
      </div>
      <p className="mt-0.5 text-caption/[inherit] text-subtle">{t("services.claim.hint")}</p>
      <ul className="mt-1.5">
        {candidates.map((c) => (
          <li key={c.service.slug} data-claim={c.service.slug} className="flex min-w-0 items-center gap-2 border-t border-border/60 py-1 first:border-t-0">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-foreground">{c.service.displayName || c.service.slug}</span>
              <span className="block truncate text-caption/[inherit] text-subtle">
                {c.service.ownerCutexSessionId ? <>{tNodes(t, "services.owner", { name: <EntityMention entity={{ kind: "agent", id: c.service.ownerCutexSessionId, name: nameOf(c.service.ownerCutexSessionId) ?? "" }}>{nameOf(c.service.ownerCutexSessionId) ?? ""}</EntityMention> })} · </> : ""}
                {t(`services.claim.reason.${c.reason}` as MessageKey)}
              </span>
            </span>
            <button type="button" className={`${SHAPE} ${IDLE}`} disabled={busy} data-testid={`service-claim-${c.service.slug}`} onClick={(e) => { e.stopPropagation(); void claim([c]); }}>
              {t("services.claim.one")}
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-1 text-warn-text">{error}</p>}
    </section>
  );
}
