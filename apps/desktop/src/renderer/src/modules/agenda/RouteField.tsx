// approval.routingField (contract 1.37 §34; agenda-api.md v2 审批卡): 归入议程 on a member's routing approval —
// 跟随上级 (keep the filing the host already gave it: the requester's delegation's agenda, the default), one of the
// project's open agendas, or 不归入. The choice rides in the 批准 request itself (`agenda` + the binding revision the
// card shows); 拒绝 sends nothing. Nothing shows on a host whose decision cannot carry it (no project-agendas-v1) or
// while the project has agendas off — and never a second call after the approval.
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n";
import { featuresOf, useApp } from "../../store";
import { showShelfToast } from "../../lib/shelves";
import { withCode } from "../../lib/unknownCode";
import { PROJECT_AGENDAS_FEATURE, readApprovalSelection } from "../../../../shared/agendas";
import type { RoutingFieldProps } from "../slots";
import { sortAgendas } from "./model";
import { lookupFiling, useAgendaList, useAgendaOn, useFiling } from "./store";

const INHERIT = "\u0000inherit";
const NONE = "none";

export function AgendaRouteField(props: RoutingFieldProps) {
  const capable = useApp((s) => featuresOf(s, props.hostId).has(PROJECT_AGENDAS_FEATURE));
  const on = useAgendaOn(props.hostId, props.projectId, capable);
  if (!props.pending || !capable || !on) return null;
  return <Field {...props} />;
}

function Field({ hostId, projectId, askId, setSelection }: RoutingFieldProps) {
  const { t } = useI18n();
  const own = useFiling(hostId, projectId, askId, true);
  const list = useAgendaList(hostId, projectId, "open");
  const [choice, setChoice] = useState(INHERIT);
  // What 跟随上级 keeps: the agenda the host filed this request under (inherited from the requester's delegation).
  const inherited = own?.value?.agenda ?? null;
  // Only agendas the host lets this caller file under (not one the owner closed, nothing for a viewer).
  const options = useMemo(() => sortAgendas((list?.value?.items ?? []).filter((o) => o.allowedActions.includes("attach"))), [list?.value?.items]);
  const revision = own?.status === "ok" ? own.value.bindingRevision : undefined;
  useEffect(() => {
    if (choice === INHERIT) { setSelection(null); return; }
    setSelection({
      agenda: choice,
      ...(revision !== undefined ? { expectedBindingRevision: revision } : {}),
      settle(outcome) {
        // Filed (or not): read this delegation's filing again either way.
        lookupFiling(hostId, projectId, askId, true);
        if (outcome && typeof outcome === "object" && "requestFailed" in outcome) return; // the card shows the failure; nothing was approved
        // `pending`: the host binds it from its record a little later; its changed event re-reads the filing.
        const selection = readApprovalSelection(outcome);
        if (selection && !selection.ok) showShelfToast(t("agenda.route.failed", { message: withCode(t, t("agenda.route.failed.reason"), selection.code) }));
      },
    });
    return () => setSelection(null);
  }, [choice, revision, hostId, projectId, askId, setSelection, t]);
  const inheritLabel = inherited ? t("agenda.route.inherit", { title: inherited.title }) : t("agenda.route.inheritNone");
  return (
    <label className="flex min-w-0 flex-wrap items-center gap-2 text-meta" data-agenda-route="" title={t("agenda.route.hint")}>
      <span className="shrink-0 text-subtle">{t("agenda.route.label")}</span>
      <select value={choice} onChange={(e) => setChoice(e.target.value)} data-agenda-route-select=""
        className="min-w-0 max-w-full flex-1 rounded-md border border-border bg-background px-2 py-1 text-ui outline-none focus:border-accent">
        <option value={INHERIT}>{inheritLabel}</option>
        {options.filter((o) => o.agendaId !== inherited?.agendaId).map((o) => <option key={o.agendaId} value={o.agendaId}>{o.title}</option>)}
        {inherited && <option value={NONE}>{t("agenda.route.none")}</option>}
      </select>
    </label>
  );
}
