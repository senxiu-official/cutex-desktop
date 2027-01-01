// 设置 › 运行时配置 › 外部 MCP (cutex `registered-mcp`, shared/registeredMcp.ts; owner 2026-12-02, PA 第一批 #2): the services
// the owner registered on this host, and per service who (a personal assistant or a Director) may turn it on / off for
// which agent. Registering or changing one goes through main's own review dialog (main/registeredMcpPrompt.ts); the host
// never returns a command, URL or secret, so a change is entered in full and drops that service's grants (cutex). Agents
// attach a service from their MCP dialog (components/AgentMcpDialog.tsx); it applies at their next start.
// r311 (owner 2026-12-02): 删除 (armed, refused while agents still have it attached, naming them) and 记录 — the audit,
// newest first, a page at a time. A host that answers the audit read has both; an older one shows neither.
import { useEffect, useRef, useState } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useSettingsDraft } from "../../lib/settingsDrafts";
import { emptyMcpDraft, mcpDraftConfig, mcpDraftErrors, type McpDraft } from "../../lib/codexTools";
import { mcpAgentName, mcpOperators, mcpTargets } from "../../lib/registeredMcpAgents";
import { useTargetApi, useTargetFeatures, useTargetHostId, useTargetSidebar } from "../../lib/targetHost";
import { usePa } from "../../lib/personalAssistantStore";
import { definitionProblems, REGISTERED_MCP_AUDIT_ACTIONS, REGISTERED_MCP_FEATURE, shortDigest, type RegisteredMcpAuditEntry, type RegisteredMcpGrant, type RegisteredMcpService, type RegisteredMcpState } from "../../../../shared/registeredMcp";
import { AddButton, ArmedRemove, Button, Checkbox, EmptyState, ErrorNote, IconButton, InfoTip, ListRow, Loading, RefreshButton, RemoveButton, Section, Segmented, Select, SettingRow, SettingsGroup, TextArea, TextInput } from "./Form";
import { offerUndo } from "../../lib/undoToast";
import { FieldBlock, MapEditor } from "./McpServerForm";
import { Icon } from "@cutex-desktop/ui-icons";
import { codeAndMessage } from "../../lib/codeAndMessage";
import { byName } from "../../lib/longList";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { useApp } from "../../store";
import { ListCard } from "../ListCard";
import { useRowFailures } from "../../lib/failedAway";

const KNOWN_ERRORS = new Set([
  "unsupported", "unreachable", "revision_conflict", "scoped_mcp_store_unavailable", "invalid_service_id", "invalid_service_metadata", "registry_full",
  "service_definition_too_large", "service_definition_changed", "too_many_grants", "invalid_grant_scope", "service_not_registered", "invalid_mcp_config",
]);

function useErrorText() {
  const { t } = useI18n();
  return (e: { code: string; message: string }) => (KNOWN_ERRORS.has(e.code) ? t(`codex-config.registered.error.${e.code}` as MessageKey) : t("codex-config.registered.error.other", { message: codeAndMessage(e) }));
}

/** Which list a 外部 MCP sub-page holds (long lists batch 1): every service, or one service's grants. */
type McpAll = "services" | "grants";
/** The service whose grants 「全部（M）›」 opened (the grants sub-page starts on it; a picker there changes it). */
let grantsServiceWanted: string | null = null;

export function RegisteredMcpPage({ all }: { all?: McpAll }) {
  const { t } = useI18n();
  const features = useTargetFeatures();
  if (!features.has(REGISTERED_MCP_FEATURE)) {
    return (
      <Section id={settingsAnchorId("registered")} title={t("codex-config.registered.services")}>
        <EmptyState>{t("codex-config.registered.needsUpgrade")}</EmptyState>
      </Section>
    );
  }
  return <RegisteredMcpServices all={all} />;
}

/** 外部 MCP › 全部服务 and › 授权: the sub-pages (long lists batch 1, docs/ui/long-list.md §0). */
export function RegisteredMcpServicesSubPage() {
  useScrollToSettingsAnchor();
  return <RegisteredMcpPage all="services" />;
}
export function RegisteredMcpGrantsSubPage() {
  useScrollToSettingsAnchor();
  return <RegisteredMcpPage all="grants" />;
}

function RegisteredMcpServices({ all }: { all?: McpAll }) {
  const { t, locale } = useI18n();
  const api = useTargetApi();
  const errorText = useErrorText();
  const [state, setState] = useState<RegisteredMcpState | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** "" = register a new service, an id = change it, null = closed. */
  const [form, setForm] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const sidebar = useTargetSidebar();
  /** null = not read yet; false = the host has no audit (and no 删除). */
  const [audit, setAudit] = useState<{ items: RegisteredMcpAuditEntry[]; nextCursor: string | null } | false | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditBusy, setAuditBusy] = useState(false);
  /** A refused deletion, under its service's row. */
  // 删除's refusal is kept above the rows (review 4157ce3b3 P2-5): said under the row while it is on screen, in the
  // list's bar with the service's name when it is on another page or cannot be read.
  const fails = useRowFailures("data-registered-delete-error");
  const [deleting, setDeleting] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const loadAudit = async (cursor: string | null) => {
    setAuditBusy(true);
    const r = await api.registeredMcpAudit(cursor).catch((e: unknown) => ({ ok: false as const, code: "other", message: String((e as Error)?.message ?? e) }));
    if (!mounted.current) return;
    setAuditBusy(false);
    if (r.ok) {
      setAuditError(null);
      setAudit((prev) => ({ items: cursor && prev ? [...prev.items, ...r.value.items] : r.value.items, nextCursor: r.value.nextCursor }));
    } else if (r.code === "unsupported") setAudit(false);
    else setAuditError(errorText(r));
  };
  const load = async (note?: string) => {
    const r = await api.registeredMcp().catch((e: unknown) => ({ ok: false as const, code: "other", message: String((e as Error)?.message ?? e) }));
    if (!mounted.current) return;
    if (r.ok) { setState(r.value); setError(note ?? null); }
    else setError(errorText(r));
    void loadAudit(null);
  };
  const remove = async (service: RegisteredMcpService) => {
    if (!state || deleting) return;
    setDeleting(service.id);
    fails.set(service.id, null);
    try {
      const r = await api.deleteMcpService(service.id, state.revision);
      if (!mounted.current) return;
      if (r.ok) { setOpen((o) => (o === service.id ? null : o)); void load(); }
      // A conflict reads the list again and is said at the service's row (or the list's bar), not at the page's top
      // (review f9c359c46 P2-4: the top is out of view from the row that was deleted).
      else if (r.code === "revision_conflict") { fails.set(service.id, { name: service.name, text: t("codex-config.registered.error.revision_conflict") }); void load(); }
      else if (r.code === "registered_mcp_service_attached") {
        const names = (r.targetSessionIds ?? []).map((id) => mcpAgentName(sidebar, id));
        fails.set(service.id, { name: service.name, text: t("codex-config.registered.error.registered_mcp_service_attached", { names: names.join(t("codex-config.registered.listSep")) || "—" }) });
      } else fails.set(service.id, { name: service.name, text: errorText(r) });
    } catch (e) {
      if (mounted.current) fails.set(service.id, { name: service.name, text: errorText({ code: "other", message: String((e as Error)?.message ?? e) }) });
    } finally {
      if (mounted.current) setDeleting(null);
    }
  };
  useEffect(() => { void load(); }, [api]);
  const grantsOf = (id: string) => state?.grants.filter((g) => g.serviceId === id) ?? [];
  const editing = form ? state?.services.find((s) => s.id === form) ?? null : null;
  const [grantsService, setGrantsService] = useState<string | null>(() => grantsServiceWanted);
  // 长列表 (docs/ui/long-list.md): services are resources — by name; five on the page, 「全部（M）›」 to 外部 MCP › 全部服务.
  const serviceRow = (service: RegisteredMcpService) => {
    if (!state) return null;
    const grants = grantsOf(service.id);
    const expanded = open === service.id;
    return (
      <div key={service.id} data-registered-service={service.id}>
        <ListRow
          title={
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate">{service.name}</span>
              <span className="shrink-0 rounded bg-surface-2 px-1 text-caption text-muted">{service.version}</span>
            </span>
          }
          detail={[
            t(service.transport === "stdio" ? "codex-config.registered.transport.stdio" : "codex-config.registered.transport.http"),
            grants.length ? t("codex-config.registered.grantCount", { n: grants.length }) : t("codex-config.registered.noGrants"),
            `${service.id} · ${shortDigest(service.definitionSha256)}`,
          ].join(" · ")}
          actions={
            <>
              <button
                aria-expanded={expanded}
                data-registered-grants-toggle=""
                onClick={() => setOpen(expanded ? null : service.id)}
                className="flex items-center gap-0.5 rounded text-xs text-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
              >
                {t("codex-config.registered.grants")}
                {expanded ? <Icon name="expand" /> : <Icon name="collapsed" />}
              </button>
              <IconButton label={t("codex-config.registered.edit", { name: service.name })} disabled={form !== null} onClick={() => setForm(service.id)}>
                <Icon name="edit" />
              </IconButton>
              {audit && (
                <span data-registered-delete={service.id} className="flex">
                  <ArmedRemove title={t("codex-config.registered.delete", { name: service.name })} armedLabel={t("codex-config.registered.deleteArmed")} disabled={!!deleting || form !== null} onRemove={() => void remove(service)} />
                </span>
              )}
            </>
          }
          below={
            expanded || fails.failures[service.id] ? (
              <div className="mt-1 mb-2 space-y-2">
                {fails.line(service.id, "text-xs text-danger-text")}
                {expanded && <ServiceFacts service={service} />}
                {expanded && <GrantsEditor service={service} state={state} onSaved={() => load()} onConflict={() => load(t("codex-config.registered.error.revision_conflict"))} onAll={() => { grantsServiceWanted = service.id; useApp.getState().openSettings("registered-mcp", { sub: "grants" }); }} />}
              </div>
            ) : undefined
          }
        />
      </div>
    );
  };
  const servicesList = (onPage: boolean) => (
    <ListCard all={onPage} items={state?.services ?? []} id="registered-mcp.services" anchor={settingsAnchorId("registered-all")} compare={byName((x: RegisteredMcpService) => x.name, locale)}
      text={(x) => [x.name, x.id, x.version]} row={serviceRow} basis={t("list.order.name")} order={t("list.order.name")} empty={t("codex-config.registered.none")}
      effect={{ agents: "next", source: "host" }} onAll={() => useApp.getState().openSettings("registered-mcp", { sub: "services" })}
      away={{ attr: "data-registered-failed-away", notes: (rows) => fails.notes(rows.map((x) => x.id)) }} />
  );
  const formView = form !== null && state && (
    <RegisterForm key={form} service={editing} taken={state.services.map((x) => x.id)} revision={state.revision}
      onDone={(saved) => { setForm(null); if (saved) void load(); }} onConflict={() => void load(t("codex-config.registered.error.revision_conflict"))} />
  );
  if (all === "services") return <div data-registered-all="services">{error && <ErrorNote>{error}</ErrorNote>}{!state && !error && <Loading />}{formView}{state && servicesList(true)}</div>;
  if (all === "grants") {
    const service = state?.services.find((x) => x.id === grantsService) ?? state?.services[0] ?? null;
    return (
      <div data-registered-all="grants">
        {error && <ErrorNote>{error}</ErrorNote>}
        {!state && !error && <Loading />}
        {state && !service && <EmptyState>{t("codex-config.registered.none")}</EmptyState>}
        {state && service && <>
          <SettingsGroup navigation agents="none" source="host"><div className="flex items-center gap-2 pb-2 text-xs text-muted">
            {t("codex-config.registered.grantsOf")}
            <Select label={t("codex-config.registered.grantsOf")} value={service.id} width="w-64" onChange={setGrantsService} options={byNameSorted(state.services, locale).map((x) => ({ value: x.id, label: x.name }))} />
          </div></SettingsGroup>
          <GrantsEditor key={service.id} all service={service} state={state} onSaved={() => load()} onConflict={() => load(t("codex-config.registered.error.revision_conflict"))} onAll={() => {}} />
        </>}
      </div>
    );
  }
  return (
    <>
    <Section
      id={settingsAnchorId("registered")}
      title={t("codex-config.registered.services")}
      info={t("codex-config.registered.servicesInfo")}
      actions={
        <>
          <RefreshButton onClick={() => load()} />
          <AddButton disabled={form !== null || !state} onClick={() => setForm("")}>{t("codex-config.registered.add")}</AddButton>
        </>
      }
    >
      {form !== null && state && (
        <RegisterForm
          key={form}
          service={editing}
          taken={state.services.map((s) => s.id)}
          revision={state.revision}
          onDone={(saved) => {
            setForm(null);
            if (saved) void load();
          }}
          onConflict={() => void load(t("codex-config.registered.error.revision_conflict"))}
        />
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      {!state && !error && <Loading />}
      {state && state.services.length === 0 && form === null && <EmptyState>{t("codex-config.registered.none")}</EmptyState>}
      {state && state.services.length > 0 && servicesList(false)}
    </Section>
    {audit && <AuditSection entries={audit.items} more={audit.nextCursor} busy={auditBusy} error={auditError} services={state?.services ?? []} onMore={() => audit.nextCursor && void loadAudit(audit.nextCursor)} />}
    </>
  );
}

/** 记录: who did what to which service (and agent), newest first. */
function AuditSection({ entries, more, busy, error, services, onMore }: { entries: RegisteredMcpAuditEntry[]; more: string | null; busy: boolean; error: string | null; services: RegisteredMcpService[]; onMore(): void }) {
  const { t } = useI18n();
  const sidebar = useTargetSidebar();
  const who = (e: RegisteredMcpAuditEntry) => (e.actor.kind === "owner" ? t("codex-config.registered.audit.owner") : e.actor.sessionId ? mcpAgentName(sidebar, e.actor.sessionId) : t("codex-config.registered.audit.agent"));
  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? id;
  const when = (at: string) => {
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? at : d.toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  return (
    <Section id={settingsAnchorId("registered-audit")} title={t("codex-config.registered.audit")} info={t("codex-config.registered.auditInfo")}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {entries.length === 0 && !error && <EmptyState>{t("codex-config.registered.audit.none")}</EmptyState>}
      {entries.length > 0 && (
        <ul className="-mx-4 divide-y divide-border" data-registered-audit="">
          {entries.map((e, i) => (
            <li key={`${e.at}|${i}`} className="flex items-baseline gap-x-2 px-4 py-1.5 text-xs" data-registered-audit-entry={e.action}>
              <span className="w-24 shrink-0 text-subtle tabular-nums">{when(e.at)}</span>
              <span className="shrink-0 text-foreground">{who(e)}</span>
              <span className="shrink-0 text-muted">{(REGISTERED_MCP_AUDIT_ACTIONS as readonly string[]).includes(e.action) ? t(`codex-config.registered.audit.action.${e.action}` as MessageKey) : e.action}</span>
              <span className="min-w-0 truncate text-foreground">
                {serviceName(e.serviceId)}
                {e.targetSessionId && <span className="text-muted">{t("codex-config.registered.audit.for", { name: mcpAgentName(sidebar, e.targetSessionId) })}</span>}
              </span>
              <span className="ml-auto shrink-0 font-mono text-caption text-subtle" title={e.definitionSha256}>{shortDigest(e.definitionSha256)}</span>
            </li>
          ))}
        </ul>
      )}
      {more && (
        <div className="pt-2">
          <Button disabled={busy} onClick={onMore}>{t("codex-config.registered.audit.more")}</Button>
        </div>
      )}
    </Section>
  );
}

function ServiceFacts({ service }: { service: RegisteredMcpService }) {
  const { t } = useI18n();
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-lg bg-surface-2 px-3 py-2 text-xs">
      {service.description && (
        <>
          <dt className="text-subtle">{t("codex-config.registered.description")}</dt>
          <dd className="whitespace-pre-wrap text-foreground">{service.description}</dd>
        </>
      )}
      <dt className="text-subtle">{t("codex-config.registered.dataScope")}</dt>
      <dd className="whitespace-pre-wrap text-foreground">{service.dataScope}</dd>
      <dt className="text-subtle">{t("codex-config.registered.digest")}</dt>
      <dd className="font-mono break-all text-muted" title={t("codex-config.registered.digestInfo")}>{service.definitionSha256}</dd>
    </dl>
  );
}

/** One service's grants: who may turn it on / off for which agent. Each change writes the host's whole list at once. */
function GrantsEditor({ service, state, onSaved, onConflict, onAll, all = false }: { service: RegisteredMcpService; state: RegisteredMcpState; onSaved(): void; onConflict(): void; /** 「全部（M）›」: the grants sub-page. */ onAll(): void; /** On that sub-page: every grant, paged. */ all?: boolean }) {
  const { locale } = useI18n();
  const { t } = useI18n();
  const api = useTargetApi();
  const hostId = useTargetHostId();
  const sidebar = useTargetSidebar();
  const errorText = useErrorText();
  const assistantIds = usePa((s) => s.byHost[hostId]?.assistants);
  const operators = mcpOperators(sidebar, new Set((assistantIds ?? []).flatMap((a) => (a.sessionId ? [a.sessionId] : []))));
  const targets = mcpTargets(sidebar);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actor, setActor] = useState("");
  const [target, setTarget] = useState("");
  const [enable, setEnable] = useState(true);
  const [disable, setDisable] = useState(true);
  const mine = state.grants.filter((g) => g.serviceId === service.id);
  const same = (a: RegisteredMcpGrant, b: RegisteredMcpGrant) => a.serviceId === b.serviceId && a.actorSessionId === b.actorSessionId && a.targetSessionId === b.targetSessionId;
  /** The written list's new revision, or null when refused (reported here). */
  const write = async (next: RegisteredMcpGrant[], revision = state.revision): Promise<number | null> => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.setRegisteredMcpGrants(next, revision);
      if (r.ok) { onSaved(); return r.value.revision; }
      if (r.code === "revision_conflict") onConflict();
      else setError(errorText(r));
    } catch (e) {
      setError(errorText({ code: "other", message: String((e as Error)?.message ?? e) }));
    } finally {
      setBusy(false);
    }
    return null;
  };
  /** Acts at once; 撤销 writes the list back over the revision this write made (a later change elsewhere is a conflict, not overwritten). */
  const revoke = async (grant: RegisteredMcpGrant, name: string) => {
    const before = state.grants;
    const revision = await write(before.filter((x) => !same(x, grant)));
    if (revision !== null) offerUndo(t("undoToast.revoked", { name }), () => write(before, revision));
  };
  const change = (grant: RegisteredMcpGrant, patch: Partial<Pick<RegisteredMcpGrant, "enable" | "disable">>) => {
    const next = { ...grant, ...patch };
    // A grant with neither direction is a revoke (cutex refuses an empty one).
    void write(next.enable || next.disable ? state.grants.map((g) => (same(g, grant) ? next : g)) : state.grants.filter((g) => !same(g, grant)));
  };
  const operatorLabel = (id: string) => {
    const o = operators.find((x) => x.sessionId === id);
    if (!o) return t("codex-config.registered.operator.former", { name: mcpAgentName(sidebar, id) });
    return o.kind === "assistant" ? t("codex-config.registered.operator.assistant", { name: o.name }) : t("codex-config.registered.operator.director", { name: o.name, project: o.project ?? "" });
  };
  const grantName = (g: RegisteredMcpGrant) => `${operatorLabel(g.actorSessionId)} → ${mcpAgentName(sidebar, g.targetSessionId)}`;
  const exists = mine.some((g) => g.actorSessionId === actor && g.targetSessionId === target);
  const canAdd = !!actor && !!target && actor !== target && !exists && (enable || disable) && !busy;
  return (
    <SettingsGroup agents="next" source="host"><div className={all ? "" : "rounded-lg border border-border px-4 py-2"} data-registered-grants={service.id}>
      <div className="flex items-center gap-1 text-xs font-medium text-foreground">
        {t("codex-config.registered.grantsTitle")}
        <InfoTip>{t("codex-config.registered.grantsInfo")}</InfoTip>
      </div>
      {mine.length === 0 && <p className="py-1 text-xs text-subtle">{t("codex-config.registered.noGrantsYet")}</p>}
      {/* Five here and 「全部（M）›」 to 外部 MCP › 授权 (long lists batch 1; inventory §2 #18). */}
      {mine.length > 0 && <ListCard all={all} items={mine} id="registered-mcp.grants" anchor={settingsAnchorId("registered-grants-all")} compare={byName((g: RegisteredMcpGrant) => grantName(g), locale)}
        text={(g) => [operatorLabel(g.actorSessionId), mcpAgentName(sidebar, g.targetSessionId), g.enable ? t("codex-config.registered.canEnable") : null, g.disable ? t("codex-config.registered.canDisable") : null]}
        row={(g) => (
            <div key={`${g.actorSessionId}|${g.targetSessionId}`} className="-mx-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-1.5 text-xs last:border-b-0" data-registered-grant={`${g.actorSessionId}>${g.targetSessionId}`}>
              <span className="min-w-0 flex-1 truncate" title={`${operatorLabel(g.actorSessionId)} → ${mcpAgentName(sidebar, g.targetSessionId)}`}>
                <span className="text-foreground">{operatorLabel(g.actorSessionId)}</span>
                <span className="text-subtle">{" → "}</span>
                <span className="text-foreground">{mcpAgentName(sidebar, g.targetSessionId)}</span>
              </span>
              <label className="flex items-center gap-1 text-muted">
                <Checkbox checked={g.enable} disabled={busy} onChange={(v) => change(g, { enable: v })} label={t("codex-config.registered.canEnable")} />
                {t("codex-config.registered.canEnable")}
              </label>
              <label className="flex items-center gap-1 text-muted">
                <Checkbox checked={g.disable} disabled={busy} onChange={(v) => change(g, { disable: v })} label={t("codex-config.registered.canDisable")} />
                {t("codex-config.registered.canDisable")}
              </label>
              <RemoveButton title={t("codex-config.registered.revoke")} label={t("codex-config.registered.revoke")} disabled={busy} onRemove={() => void revoke(g, `${operatorLabel(g.actorSessionId)} → ${mcpAgentName(sidebar, g.targetSessionId)}`)} />
            </div>
        )}
        basis={t("list.order.name")} order={t("list.order.name")} empty={t("codex-config.registered.noGrantsYet")} effect={{ agents: "next", source: "host" }} onAll={onAll} />}
      <div className="mt-1.5 flex flex-wrap items-center gap-2 border-t border-border pt-2 text-xs" data-registered-grant-add="">
        <Select
          label={t("codex-config.registered.operator")}
          value={actor}
          width="w-52"
          onChange={setActor}
          options={[{ value: "", label: t("codex-config.registered.pickOperator") }, ...operators.map((o) => ({ value: o.sessionId, label: o.kind === "assistant" ? t("codex-config.registered.operator.assistant", { name: o.name }) : t("codex-config.registered.operator.director", { name: o.name, project: o.project ?? "" }) }))]}
        />
        <Icon name="to" size="xs" className="text-subtle" />
        <Select
          label={t("codex-config.registered.target")}
          value={target}
          width="w-44"
          onChange={setTarget}
          options={[{ value: "", label: t("codex-config.registered.pickTarget") }, ...targets.filter((x) => x.sessionId !== actor).map((x) => ({ value: x.sessionId, label: x.name }))]}
        />
        <label className="flex items-center gap-1 text-muted">
          <Checkbox checked={enable} onChange={setEnable} label={t("codex-config.registered.canEnable")} />
          {t("codex-config.registered.canEnable")}
        </label>
        <label className="flex items-center gap-1 text-muted">
          <Checkbox checked={disable} onChange={setDisable} label={t("codex-config.registered.canDisable")} />
          {t("codex-config.registered.canDisable")}
        </label>
        <Button
          disabled={!canAdd}
          title={exists ? t("codex-config.registered.grantExists") : undefined}
          onClick={() => void write([...state.grants, { actorSessionId: actor, targetSessionId: target, serviceId: service.id, definitionSha256: service.definitionSha256, enable, disable }]).then(() => { setActor(""); setTarget(""); })}
        >
          {t("codex-config.registered.grant")}
        </Button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div></SettingsGroup>
  );
}

interface Meta {
  id: string;
  name: string;
  version: string;
  description: string;
  dataScope: string;
}

/** Register (service null) or change a service. The whole definition is entered: the host returns no command, URL or secret. */
function RegisterForm({ service, taken, revision, onDone, onConflict }: { service: RegisteredMcpService | null; taken: string[]; revision: number; onDone(saved: boolean): void; onConflict(): void }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const errorText = useErrorText();
  const [meta, setMeta] = useState<Meta>(() => ({ id: service?.id ?? "", name: service?.name ?? "", version: service?.version ?? "", description: service?.description ?? "", dataScope: service?.dataScope ?? "" }));
  const [draft, setDraft] = useState<McpDraft>(() => ({ ...emptyMcpDraft(), transport: service?.transport === "streamableHttp" ? "http" : "stdio" }));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<McpDraft>) => setDraft((d) => ({ ...d, ...p }));
  const setM = (p: Partial<Meta>) => setMeta((m) => ({ ...m, ...p }));
  const definition = { name: meta.name.trim(), description: meta.description.trim(), dataScope: meta.dataScope.trim(), version: meta.version.trim(), config: mcpDraftConfig(draft) };
  const problems = [...definitionProblems(meta.id, definition), ...mcpDraftErrors(draft)];
  const idTaken = !service && taken.includes(meta.id);
  const save = async (): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.registerMcpService(meta.id, definition, revision, !!service);
      if (r.ok) { onDone(true); return true; }
      if (r.code === "canceled") return false;
      if (r.code === "revision_conflict") onConflict();
      setError(errorText(r));
      return false;
    } catch (e) {
      setError(errorText({ code: "other", message: String((e as Error)?.message ?? e) }));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const [opened] = useState(() => JSON.stringify([meta, draft]));
  useSettingsDraft({
    dirty: JSON.stringify([meta, draft]) !== opened,
    save: () => (busy || problems.length > 0 || idTaken ? Promise.resolve(false) : save()),
    discard: () => onDone(false),
  });
  const bad = (p: string) => problems.includes(p as never);
  return (
    <div className="-mx-4 border-b border-border bg-surface-2/50 px-4 pt-2 pb-3" data-settings-draft="" data-registered-form={service ? "edit" : "add"}>
      <div className="flex h-7 items-center gap-1.5">
        <h4 className="min-w-0 truncate text-sm font-medium">{service ? t("codex-config.registered.editTitle", { name: service.name }) : t("codex-config.registered.add")}</h4>
        <InfoTip>{t(service ? "codex-config.registered.editInfo" : "codex-config.registered.addInfo")}</InfoTip>
      </div>
      {!service && (
        <SettingRow agents="next" source="host" label={t("codex-config.registered.id")} info={t("codex-config.registered.idInfo")} hint={idTaken ? <span className="text-danger">{t("codex-config.registered.idTaken")}</span> : meta.id && bad("id") ? <span className="text-danger">{t("codex-config.registered.idInvalid")}</span> : undefined}>
          <TextInput mono width="w-48" value={meta.id} onChange={(v) => setM({ id: v })} maxLength={40} placeholder="baidu_netdisk" />
        </SettingRow>
      )}
      <SettingRow agents="next" source="host" label={t("codex-config.registered.name")}>
        <TextInput value={meta.name} onChange={(v) => setM({ name: v })} maxLength={100} placeholder={t("codex-config.registered.namePlaceholder")} />
      </SettingRow>
      <SettingRow agents="next" source="host" label={t("codex-config.registered.version")} info={t("codex-config.registered.versionInfo")}>
        <TextInput mono width="w-40" value={meta.version} onChange={(v) => setM({ version: v })} maxLength={100} placeholder="1.0.0" />
      </SettingRow>
      <SettingRow agents="next" source="host" label={t("codex-config.registered.description")}>
        <TextArea rows={2} value={meta.description} onChange={(v) => setM({ description: v })} />
      </SettingRow>
      <SettingRow agents="next" source="host" label={t("codex-config.registered.dataScope")} info={t("codex-config.registered.dataScopeInfo")}>
        <TextArea rows={2} value={meta.dataScope} onChange={(v) => setM({ dataScope: v })} placeholder={t("codex-config.registered.dataScopePlaceholder")} />
      </SettingRow>
      <SettingRow agents="next" source="host" label={t("codex-config.registered.launch")}>
        <Segmented value={draft.transport} options={[{ value: "stdio", label: t("codex-config.registered.transport.stdio") }, { value: "http", label: "HTTP" }]} onChange={(v) => set({ transport: v })} />
      </SettingRow>
      {draft.transport === "stdio" ? (
        <>
          <SettingRow agents="next" source="host" label={t("codex-config.mcp.command")}>
            <TextInput mono value={draft.command} onChange={(v) => set({ command: v })} placeholder="npx" />
          </SettingRow>
          <SettingRow agents="next" source="host" label={t("codex-config.mcp.args")} info={t("codex-config.mcp.argsHint")}>
            <TextArea mono rows={Math.min(8, Math.max(2, draft.args.split("\n").length + 1))} value={draft.args} onChange={(v) => set({ args: v })} placeholder={"-y\n@scope/server"} />
          </SettingRow>
          <SettingRow agents="next" source="host" label={t("codex-config.mcp.cwd")}>
            <TextInput mono value={draft.cwd} onChange={(v) => set({ cwd: v })} placeholder={t("codex-config.mcp.optional")} />
          </SettingRow>
          <SettingsGroup agents="next" source="host"><FieldBlock label={<span className="inline-flex items-center gap-1">{t("codex-config.mcp.env")}<InfoTip>{t("codex-config.registered.secretInfo")}</InfoTip></span>}>
            <MapEditor secret entries={draft.env} onChange={(env) => set({ env })} keyPlaceholder="NAME" valuePlaceholder={t("codex-config.mcp.value")} />
          </FieldBlock></SettingsGroup>
        </>
      ) : (
        <>
          <SettingRow agents="next" source="host" label="URL">
            <TextInput mono width="w-64" value={draft.url} onChange={(v) => set({ url: v })} placeholder="https://…/mcp" />
          </SettingRow>
          <SettingRow agents="next" source="host" label={t("codex-config.mcp.tokenEnv")} info={t("codex-config.mcp.tokenEnvHint")}>
            <TextInput mono value={draft.bearerTokenEnvVar} onChange={(v) => set({ bearerTokenEnvVar: v })} placeholder="MY_TOKEN" />
          </SettingRow>
          <SettingsGroup agents="next" source="host"><FieldBlock label={<span className="inline-flex items-center gap-1">{t("codex-config.mcp.headers")}<InfoTip>{t("codex-config.registered.secretInfo")}</InfoTip></span>}>
            <MapEditor secret entries={draft.httpHeaders} onChange={(httpHeaders) => set({ httpHeaders })} keyPlaceholder="Header" valuePlaceholder={t("codex-config.mcp.value")} />
          </FieldBlock></SettingsGroup>
          <SettingsGroup agents="next" source="host"><FieldBlock label={t("codex-config.mcp.envHeaders")} hint={t("codex-config.mcp.envHeadersHint")}>
            <MapEditor entries={draft.envHttpHeaders} onChange={(envHttpHeaders) => set({ envHttpHeaders })} keyPlaceholder="Header" valuePlaceholder="ENV_VAR" />
          </FieldBlock></SettingsGroup>
        </>
      )}
      {problems.includes("duplicateKey" as never) && <ErrorNote>{t("codex-config.mcp.duplicateKey")}</ErrorNote>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex items-center justify-end gap-2 pt-2">
        <span className="mr-auto inline-flex items-center gap-1 text-xs text-subtle">
          {t("codex-config.registered.reviewNote")}
          <InfoTip>{t("codex-config.registered.reviewInfo")}</InfoTip>
        </span>
        <Button disabled={busy} onClick={() => onDone(false)}>{t("settings.cancel")}</Button>
        <Button primary disabled={busy || problems.length > 0 || idTaken} onClick={() => void save()}>
          {service ? t("settings.save") : t("codex-config.registered.register")}
        </Button>
      </div>
    </div>
  );
}

function byNameSorted(services: readonly RegisteredMcpService[], locale: string): RegisteredMcpService[] {
  return [...services].sort(byName((x: RegisteredMcpService) => x.name, locale));
}
