import { useId, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { Tag } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { upgradeOutcomeOf, type UpgradeSubmitOutcome } from "../../lib/delegationOperations";
import { formatWhen, useClock } from "../../lib/time";
import type { DelegationRef, UpgradeApproval, UpgradeActor, UpgradeIntent, UpgradeNode, UpgradeSectionProps } from "./upgradeTypes";
import { partyName } from "./upgradeParty";
import { APPROVAL_TONE, BLOCK, CHECK, FIELD, GROUP_TITLE, SECTION_TITLE } from "./upgradeLook";
import { EntitySelect } from "../../components/EntitySelect";
import { ListFilter } from "../../components/settings/Form";
import { matchesFilter } from "../../lib/listFilter";
import type { RoutingSelection } from "../slots";
import { RoutingFields, agendaSelectionOf } from "../../components/RoutingFields";

const field = `${FIELD} w-full`;
/** 已有授权 rows shown before 全部 N 条 ›. */
const GRANTS_SHOWN = 3;
const modes = ["approvalRequired", "allowlistedOnly", "open"] as const;
const refKey = (ref: DelegationRef) => JSON.stringify([ref.hostId, ref.id]);

/**
 * The routing controls in two parts (owner 2026-12-03, project page v2): "approvals" = the delegations' routing requests
 * to approve or deny (项目页 › 委托), "policy" = the project's member_mode policy and the one-time grants inside a root
 * delegation (项目页 › 设置 › 委托与审核). No part: both, as before.
 */
export function UpgradeRouting({ snapshot, busy, onAction, part, hostId }: UpgradeSectionProps & { part?: "approvals" | "policy"; /** This connection (module fields read through it); without it, no fields. */ hostId?: string }) {
  const showApprovals = part !== "policy";
  const showPolicy = part !== "approvals";
  const { t, locale } = useI18n();
  const now = useClock();
  const id = useId();
  const [requesterKey, setRequesterKey] = useState("");
  const [targetKey, setTargetKey] = useState("");
  const [rootKey, setRootKey] = useState("");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<UpgradeSubmitOutcome | null>(null);
  const inFlight = useRef(false);
  const locked = busy || pending;
  const canUpdate = snapshot.policy.allowedActions.update;
  const canCreate = snapshot.grants.allowedActions.create;
  // 已有授权: the usable ones first (not revoked, uses left), then the rest, each in the host's order; a long list folds.
  const [allGrants, setAllGrants] = useState(false);
  const [grantQuery, setGrantQuery] = useState("");
  const nodes = snapshot.nodes.filter((node): node is UpgradeNode => node.kind === "delegation");
  const roots = nodes.filter(node => node.closed === null && node.lineageState === "verified" && !node.redactedParent
    && node.parentState === "none" && node.parent === null && node.rootState === "visible"
    && node.root !== null && refKey(node.root) === refKey(node.ref));
  const members = snapshot.parties;
  // On 委托 only the requests still to decide (pending, or stale = changed before a decision); decided ones are history.
  const reviews = part === "approvals" ? snapshot.approvals.filter(a => a.state === "pending" || a.state === "stale") : snapshot.approvals;
  const requester = members.find(member => refKey(member) === requesterKey);
  const target = members.find(member => refKey(member) === targetKey);
  const root = roots.find(node => refKey(node.ref) === rootKey);
  const validGrant = requesterKey !== targetKey && requester !== undefined && target !== undefined && root !== undefined;
  const memberName = (ref: DelegationRef) => snapshot.parties.find(member => member.hostId === ref.hostId && member.id === ref.id)?.name
    ?? t("delegations.upgrade.routing.actorUnknown");
  const partyLabel = (ref: DelegationRef) => `${memberName(ref)} (${ref.hostId} · ${ref.id})`;
  const usable = (g: (typeof snapshot.grants.items)[number]) => g.revokedAt === null && g.usedCount < g.maxUses;
  const orderedGrants = [...snapshot.grants.items.filter(usable), ...snapshot.grants.items.filter(g => !usable(g))];
  const shownGrants = allGrants
    ? orderedGrants.filter(g => matchesFilter(grantQuery, partyLabel(g.requesterRef), ...g.targetRefs.map(partyLabel), g.rootDelegationRef.id, g.rootDelegationRef.hostId))
    : orderedGrants.slice(0, GRANTS_SHOWN);
  function actorLabel(actor: UpgradeActor | null): string {
    if (actor === null) return t("delegations.upgrade.routing.actorUnknown");
    if (actor.kind === "owner") return t("delegations.upgrade.routing.actorOwner");
    if (actor.redacted) return t("delegations.upgrade.routing.actorRedacted");
    // Actor.name is the historical display snapshot, not an authorization source.
    return t("delegations.upgrade.routing.actorVisibleAgent", {
      name: actor.name ?? t("delegations.upgrade.routing.actorUnknown"), host: actor.hostId, id: actor.sessionId,
    });
  }

  // Modules' choices per approval (RoutingFields), sent inside the 批准 request (project-agendas-v1: `agenda`).
  const fieldSelections = useRef(new Map<string, Map<string, RoutingSelection>>());
  const selectionsOf = (approvalId: string) => { let m = fieldSelections.current.get(approvalId); if (!m) fieldSelections.current.set(approvalId, (m = new Map())); return m; };
  async function run(intent: UpgradeIntent) {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailed(null);
    // 批准 carries the first field's choice in the same request; 拒绝 carries none.
    const selection = intent.kind === "decision" && intent.decision === "approve" ? [...fieldSelections.current.get(intent.approvalId)?.values() ?? []][0] : undefined;
    const sent: UpgradeIntent = selection && intent.kind === "decision"
      ? { ...intent, agenda: selection.agenda, ...(selection.expectedBindingRevision !== undefined ? { expectedBindingRevision: selection.expectedBindingRevision } : {}) }
      : intent;
    try {
      const result = await onAction(sent);
      selection?.settle(agendaSelectionOf(result));
    }
    catch (error) {
      selection?.settle({ requestFailed: error instanceof Error ? error.message : "failed" });
      setFailed(upgradeOutcomeOf(error));
    }
    finally { inFlight.current = false; setPending(false); }
  }

  // `label: value` lines of an approval's audit (label quiet, value in the foreground).
  const fact = (label: string, value: string, wrap = "break-words", title?: string) => <p className={`${wrap} text-meta text-foreground`} title={title}><span className="text-subtle">{label}:</span> {value}</p>;
  // Decided at: the app's time label (lib/time formatWhen, like the delegation list); the exact ISO stays in the tooltip.
  const when = (iso: string) => {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? formatWhen(ms / 1000, now, locale) : iso;
  };
  return <section aria-labelledby={`${id}-title`} className="space-y-3" data-routing-part={part ?? "all"}>
    <h2 id={`${id}-title`} className={SECTION_TITLE}>{t(part === "policy" ? "delegations.upgrade.routing.policy" : "delegations.upgrade.routing.title")}</h2>
    {failed && <p role="alert" className="text-meta text-danger">{t(failed === "refused" ? "delegations.upgrade.routing.failed" : "delegations.upgrade.routing.unconfirmed")}</p>}
    {showApprovals && reviews.length === 0 && <p className="text-meta text-subtle">{t("delegations.upgrade.routing.empty")}</p>}
    {showApprovals && reviews.map(compact => {
      const node = nodes.find(node => node.ref.hostId === compact.delegationRef.hostId && node.ref.id === compact.delegationRef.id);
      const approval = compact;
      const state = approval?.state ?? compact.state;
      const disabled = locked || state !== "pending" || !approval;
      return <article key={compact.id} className={`space-y-2 ${BLOCK}`}>
        <div className="flex min-w-0 items-start gap-2">
          <h3 className="min-w-0 flex-1 break-words text-ui font-medium">{node?.title ?? compact.id}</h3>
          {state !== "stale" && <Tag tone={APPROVAL_TONE[state]}>{t(`delegations.upgrade.routing.${state}`)}</Tag>}
        </div>
        <p className="break-words text-meta text-muted">{node ? `${partyName(node.requester) || t("delegations.upgrade.routing.actorUnknown")} → ${partyName(node.target) || t("delegations.upgrade.routing.actorUnknown")}` : `${compact.delegationRef.hostId} · ${compact.delegationRef.id}`}</p>
        {state === "stale" && <p className="text-meta text-warn-text">{t("delegations.upgrade.routing.stale")}</p>}
        {approval && <div className="space-y-0.5">
          {fact(t("delegations.upgrade.routing.requestedBy"), actorLabel(approval.requestedBy))}
          {fact(t("delegations.upgrade.routing.decidedBy"), actorLabel(approval.decidedBy))}
          {fact(t("delegations.upgrade.routing.decisionAuthority"), t(approval.decisionAuthority === "owner"
            ? "delegations.upgrade.routing.actorOwner" : approval.decisionAuthority === "director"
              ? "delegations.upgrade.routing.authorityDirector" : "delegations.upgrade.routing.authorityUnknown"))}
          {approval.decidedAt !== null && fact(t("delegations.upgrade.routing.decidedAt"), when(approval.decidedAt), "tabular-nums", approval.decidedAt)}
          {approval.decisionNote !== null && fact(t("delegations.upgrade.routing.decisionNote"), approval.decisionNote)}
        </div>
        }
        {hostId && (node?.projectId ?? compact.projectId) && <RoutingFields hostId={hostId} projectId={node?.projectId ?? compact.projectId} askId={compact.delegationRef.id} parentAskId={node ? node.parent?.id ?? node.parentId : null} pending={state === "pending"} selections={selectionsOf(compact.id)} />}
        {/* Decided / stale approvals keep their (disabled) buttons in the DOM but not on screen: nothing to decide there. */}
        <div className="flex flex-wrap gap-2 pt-1" hidden={state !== "pending"}>
          <Button size="sm" variant="primary" disabled={disabled || !approval?.allowedActions.approve} onClick={() => approval && void run({ kind: "decision", approvalId: approval.id, decision: "approve", expectedDigest: approval.requestDigest, expectedRevision: approval.revision })}>{t("delegations.upgrade.routing.approve")}</Button>
          <Button size="sm" disabled={disabled || !approval?.allowedActions.deny} onClick={() => approval && void run({ kind: "decision", approvalId: approval.id, decision: "deny", expectedDigest: approval.requestDigest, expectedRevision: approval.revision })}>{t("delegations.upgrade.routing.deny")}</Button>
        </div>
      </article>;
    })}
    {showPolicy && <>
    <fieldset disabled={locked || !canUpdate} className="space-y-1.5 pt-2" aria-label={t("delegations.upgrade.routing.policy")}>
      {part !== "policy" && <legend className={`mb-1.5 ${SECTION_TITLE}`}>{t("delegations.upgrade.routing.policy")}</legend>}
      {modes.map(mode => <label key={mode} className="flex w-fit cursor-pointer items-center gap-2 text-ui has-[:disabled]:cursor-default has-[:disabled]:opacity-60">
        <input type="radio" className={CHECK} name={`${id}-policy`} value={mode} checked={snapshot.policy.memberMode === mode} onChange={() => {
          if (canUpdate && !locked && mode !== snapshot.policy.memberMode) void run({ kind: "policy", memberMode: mode, expectedRevision: snapshot.policy.revision });
        }} />{t(`delegations.upgrade.routing.${mode}`)}
      </label>)}
    </fieldset>
    <div className="space-y-0.5">
      <p className="text-meta text-subtle">{t("delegations.upgrade.routing.openHint")}</p>
      <p className="text-meta text-subtle">{t("delegations.upgrade.routing.permissions")}</p>
    </div>
    <form className={`space-y-3 ${BLOCK}`} onSubmit={event => {
      event.preventDefault();
      if (canCreate && !locked && validGrant) void run({ kind: "grant", requesterRef: { hostId: requester.hostId, id: requester.id }, targetRefs: [{ hostId: target.hostId, id: target.id }], rootDelegationRef: root.ref, maxUses: 1 });
    }}>
      <div className="space-y-0.5">
        <h3 className="text-ui font-medium">{t("delegations.upgrade.routing.grantTitle")}</h3>
        <p className="text-meta text-subtle">{t("delegations.upgrade.routing.grantHint")}</p>
      </div>
      <fieldset disabled={locked || !canCreate} className="grid min-w-0 gap-3 sm:grid-cols-3">
        <label className="flex min-w-0 flex-col gap-1 text-meta text-muted">{t("delegations.upgrade.routing.requester")}
          <EntitySelect label={t("delegations.upgrade.routing.requester")} className={`flex w-full items-center justify-between gap-2 ${field}`} value={requesterKey} onChange={setRequesterKey}
            options={[{ value: "", label: t("delegations.upgrade.routing.choose") }, ...members.map(member => memberOption(member))]} />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-meta text-muted">{t("delegations.upgrade.routing.target")}
          <EntitySelect label={t("delegations.upgrade.routing.target")} className={`flex w-full items-center justify-between gap-2 ${field}`} value={targetKey} onChange={setTargetKey}
            options={[{ value: "", label: t("delegations.upgrade.routing.choose") }, ...members.map(member => ({ ...memberOption(member), disabled: refKey(member) === requesterKey }))]} />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-meta text-muted">{t("delegations.upgrade.routing.root")}
          <EntitySelect label={t("delegations.upgrade.routing.root")} testId="upgrade-routing-root" className={`flex w-full items-center justify-between gap-2 ${field}`} value={rootKey} onChange={setRootKey}
            options={[{ value: "", label: t("delegations.upgrade.routing.choose") }, ...roots.map(node => ({ value: refKey(node.ref), label: `${node.title} (${node.hostId} · ${node.id})` }))]} />
        </label>
      </fieldset>
      {requesterKey && requesterKey === targetKey && <p role="status" className="text-meta text-muted">{t("delegations.upgrade.routing.selfTarget")}</p>}
      <div className="flex justify-end"><Button type="submit" size="sm" disabled={locked || !canCreate || !validGrant}>{t("delegations.upgrade.routing.grant")}</Button></div>
    </form>
    <div data-routing-grants={allGrants ? "all" : "first"}>
      <h3 className={GROUP_TITLE}>{t("delegations.upgrade.routing.grants")}<span className="font-normal text-subtle tabular-nums">{snapshot.grants.items.length}</span></h3>
      {snapshot.grants.items.length === 0 && <p className="text-meta text-subtle">{t("delegations.upgrade.routing.noGrants")}</p>}
      {allGrants && <ListFilter count={snapshot.grants.items.length} value={grantQuery} onChange={setGrantQuery} />}
      <div className="space-y-2">
        {shownGrants.map(grant => <div key={grant.id} data-routing-grant={grant.id} className={`flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1 ${BLOCK}`}>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="break-words text-ui">{partyLabel(grant.requesterRef)} → {grant.targetRefs.map(partyLabel).join(", ")}</p>
            <p className="break-all text-meta text-muted">{t("delegations.upgrade.routing.root")}: {grant.rootDelegationRef.hostId} · {grant.rootDelegationRef.id}</p>
            <p className="text-meta text-muted">{t("delegations.upgrade.routing.remaining", { remaining: Math.max(0, grant.maxUses - grant.usedCount), max: grant.maxUses })}</p>
          </div>
          {grant.revokedAt !== null ? <Tag>{t("delegations.upgrade.routing.revoked")}</Tag> : <Button size="sm" danger disabled={locked || !grant.allowedActions.revoke} onClick={() => void run({ kind: "revoke", grantId: grant.id, expectedRevision: grant.revision })}>{t("delegations.upgrade.routing.revoke")}</Button>}
        </div>)}
        {allGrants && grantQuery && !shownGrants.length && <p className="text-meta text-subtle">{t("delegations.upgrade.routing.grantsNoMatch")}</p>}
      </div>
      {/* Long lists (owner 2026-12-11: they pushed the rest of 设置 down): the first few, then 全部 N 条 › / 收起. */}
      {snapshot.grants.items.length > GRANTS_SHOWN && <button type="button" data-routing-grants-toggle="" className="press mt-2 inline-flex items-center gap-0.5 rounded text-meta text-accent hover:underline"
        onClick={() => { setAllGrants(v => !v); setGrantQuery(""); }}>
        {allGrants ? t("delegations.upgrade.routing.grantsFewer") : t("delegations.upgrade.routing.grantsAll", { count: String(snapshot.grants.items.length) })}
      </button>}
    </div>
    </>}
  </section>;
}

/** A routing party as a picker option: its name with its avatar; host and id stay searchable and on the label. */
function memberOption(member: { hostId: string; id: string; name: string }) {
  return { value: refKey(member), label: `${member.name} (${member.hostId} · ${member.id})`, searchText: member.id, entity: { kind: "agent" as const, id: member.id, name: member.name } };
}

