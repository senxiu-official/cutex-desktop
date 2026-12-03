// 权限 → 项目规则 → 其他主机 (r308 personal-assistants-cross-host-scope-v1; owner decision 2026-12-01): an assistant's
// rules may pick projects on the owner's other directly paired hosts. cutex keeps one projection per destination host;
// this lists them by source host — each project with the role the rules ask for (desiredRole) and the role that host
// has confirmed (acknowledgedRole: null until it confirms the current revision; while offline, the last one it
// confirmed). A host that is pending or offline shows when its catalog was last seen. Each host pages on its own
// (remote-projects; revision_conflict: that host reads its first page again); a source list cutex could not read is
// said to be incomplete, never shown as empty. An existing 全部 rule also takes in hosts paired later: said once, with
// an (i). Shown only on hosts announcing the feature (./ProjectRulesCard); nothing here resolves rules.
import { useEffect, useState } from "react";
import { InfoTip } from "../../components/settings/Form";
import { paErrorCode, refKey, STALE_CODES } from "../../lib/personalAssistants";
import { phase1 } from "./phase1Api";
import type { PaProjectRule, PaRemoteProject, PaRemoteSource } from "./phase1Contract";
import { paErrorText } from "./paHooks";
import { includesAll, remoteHostState, type RuleText } from "./projectRulesModel";
import type { RemoteSourcesState } from "./remoteHosts";

/** `remote`: the card's read of the source hosts (./remoteHosts useRemoteSources), shared with the editor's choices. */
export function RemoteScope({ hostId, assistantId, rules, remote, text }: {
  hostId: string; assistantId: string; rules: readonly PaProjectRule[]; remote: RemoteSourcesState; text: RuleText;
}) {
  const { t } = text;
  const { sources, error } = remote;
  const load = remote.reload;
  const all = includesAll(rules);
  const rows = sources && !sources.unavailable ? sources.sources : [];
  if (sources === undefined && !error) return null;
  if (!all && !error && rows.length === 0 && !sources?.unavailable) return null;
  return (
    <div className="mt-3" data-pa-xh={sources === undefined ? "loading" : sources?.unavailable ? "unavailable" : rows.length}>
      <h4 className="mb-1 flex items-center text-caption/[inherit] font-semibold text-subtle">
        {t("personal-assistants.xh.title")}
        <InfoTip>{t("personal-assistants.xh.info")}</InfoTip>
      </h4>
      {all && (
        <div className="mb-1.5 flex items-center text-caption/[inherit] text-subtle" data-pa-xh-all="">
          {t("personal-assistants.xh.allNote")}
          <InfoTip>{t("personal-assistants.xh.allTip")}</InfoTip>
        </div>
      )}
      {(error || sources?.unavailable) && (
        <div className="mb-1.5 text-caption/[inherit] text-warn" role="status" data-pa-xh-incomplete="">
          {sources?.unavailable ? t("personal-assistants.xh.unavailable") : error}
          <button type="button" className="press ml-2 text-accent hover:underline" onClick={() => void load()}>{t("personal-assistants.xh.retry")}</button>
        </div>
      )}
      <div className="flex flex-col gap-2">
        {rows.map((s) => <RemoteHost key={s.instanceId} hostId={hostId} assistantId={assistantId} source={s} text={text} />)}
      </div>
    </div>
  );
}

function RemoteHost({ hostId, assistantId, source, text }: { hostId: string; assistantId: string; source: PaRemoteSource; text: RuleText }) {
  const { t } = text;
  const [row, setRow] = useState(source);
  const [projects, setProjects] = useState<PaRemoteProject[]>(source.projects);
  const [paging, setPaging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => (setRow(source), setProjects(source.projects), setError(null)), [source]);
  const page = async (cursor: string | null) => {
    setPaging(true);
    try {
      const next = await phase1.remoteProjects(hostId, assistantId, row.instanceId, cursor);
      setRow(next);
      setProjects((cur) => (cursor ? [...cur, ...next.projects] : next.projects));
      setError(null);
    } catch (e) {
      // The host's projection or catalog moved since the first page: start that host again.
      if (cursor && STALE_CODES.has(paErrorCode(e) ?? "")) return void (await page(null));
      setError(t("personal-assistants.xh.pageFailed", { error: paErrorText(e, t) }));
    } finally {
      setPaging(false);
    }
  };
  const state = remoteHostState(row);
  const seen = row.catalogObservedAt ? new Date(row.catalogObservedAt) : null;
  const observed = state === "confirmed" ? null
    : seen && !Number.isNaN(seen.getTime()) ? t("personal-assistants.xh.observed", { time: seen.toLocaleString(undefined, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) })
      : t("personal-assistants.xh.observedNever");
  const tone = state === "confirmed" ? "text-ok" : state === "offline" ? "text-muted" : "text-warn";
  return (
    <section className="rounded-lg border border-border" data-pa-xh-host={row.instanceId} data-pa-xh-state={state}>
      <header className="flex min-w-0 items-center gap-2 border-b border-border px-3 py-1.5">
        <span className="min-w-0 truncate text-ui/[inherit] font-medium">{text.hostLabel(row.instanceId)}</span>
        <span className={`shrink-0 text-caption/[inherit] ${tone}`}>{t(`personal-assistants.xh.status.${state}` as "personal-assistants.xh.status.confirmed")}</span>
        {observed && <span className="min-w-0 truncate text-caption/[inherit] text-subtle" data-pa-xh-observed="">· {observed}</span>}
        <span className="flex-1" />
        <span className="shrink-0 text-caption/[inherit] text-subtle">{t("personal-assistants.xh.count", { n: row.totalProjects })}</span>
      </header>
      <ul className="divide-y divide-border">
        {projects.length === 0 && <li className="px-3 py-1.5 text-ui/[inherit] text-subtle">{t("personal-assistants.xh.none")}</li>}
        {projects.map((p) => {
          const ack = p.acknowledgedRole === null ? t("personal-assistants.xh.ack.pending")
            : p.acknowledgedRole === p.desiredRole ? t("personal-assistants.xh.ack.same") : t("personal-assistants.xh.ack.other", { role: text.role(p.acknowledgedRole) });
          return (
            <li key={refKey(p.projectRef)} className="flex min-w-0 items-center gap-2 px-3 py-1.5" data-pa-xh-project={p.projectRef.projectId} data-pa-xh-desired={p.desiredRole} data-pa-xh-ack={p.acknowledgedRole ?? "pending"}>
              <span className="min-w-0 flex-1 truncate text-ui/[inherit]">{p.name ?? p.projectRef.projectId}</span>
              <span className="shrink-0 text-caption/[inherit] font-medium" data-tip={t("personal-assistants.xh.ackTip")}>{text.role(p.desiredRole)}</span>
              <span className={`shrink-0 text-caption/[inherit] ${p.acknowledgedRole === p.desiredRole ? "text-subtle" : "text-warn"}`} data-tip={t("personal-assistants.xh.ackTip")}>{ack}</span>
            </li>
          );
        })}
        {error && <li className="px-3 py-1.5 text-caption/[inherit] text-danger" role="alert">{error}</li>}
        {row.nextCursor && (
          <li className="px-3 py-1.5 text-caption/[inherit]">
            <button type="button" className="press text-accent hover:underline disabled:opacity-50" disabled={paging} onClick={() => void page(row.nextCursor)} data-pa-xh-more="">{t("personal-assistants.pscope.loadMore")}</button>
          </li>
        )}
      </ul>
    </section>
  );
}
