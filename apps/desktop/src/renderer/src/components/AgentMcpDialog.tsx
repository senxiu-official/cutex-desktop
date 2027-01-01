// 设置 › MCP 服务器…: this agent's MCP servers, one switch each (cutex `scoped-mcp`, lib/agentMcp). Each row keeps
// two things apart: 配置 — where the server comes from (shared CODEX_HOME config, project, this agent, cutex
// built-in) and whether the agent launches with it — and 当前 — what the running agent reported (the last native
// startup status seen this run; lib/agentMcpLive). A switch writes the agent layer's `disabled` list; cutex
// applies it at the agent's next launch, so a row whose config and running state differ says 下次启动生效.
// 外部 MCP (cutex `registered-mcp`, owner 2026-12-02): services the owner registered (设置 › 外部 MCP) that are attached to
// this agent, in their own section — add from the catalog, remove, and who may switch them for it (the owner's grants).
import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { AgentMcpServer, AgentMcpView, McpStartupStatus } from "../../../shared/sessionMcp";
import { switchable } from "../../../shared/sessionMcp";
import { REGISTERED_MCP_FEATURE, shortDigest, type RegisteredMcpAttachment, type RegisteredMcpState } from "../../../shared/registeredMcp";
import { mcpAgentName } from "../lib/registeredMcpAgents";
import { apiFor } from "../bridge";
import { useI18n, type MessageKey } from "../i18n";
import { featuresOf, sidebarOf, useApp } from "../store";
import { closeDialog } from "../lib/contextMenu";
import { captureHostAction, onHostReset } from "../lib/hostSwitch";
import { agentMcpKey, liveStatusOf, useAgentMcpLive } from "../lib/agentMcpLive";
import { InfoTip, Select, Toggle } from "./settings/Form";
import { Button } from "./Button";
import { codeAndMessage } from "../lib/codeAndMessage";
import { hostPageParam } from "../lib/targetHost";

const LAYERS = new Set(["builtin", "global", "project", "agent"]);
const ERRORS = new Set(["unsupported", "revision_conflict", "session_not_found", "scoped_mcp_store_unavailable", "unreachable", "registered_mcp_name_collision", "service_definition_changed", "service_not_registered", "runtime_not_supported", "target_retired", "registered_mcp_attachment_changed"]);

function LiveText({ live }: { live: McpStartupStatus | "unknown" | null }) {
  const { t } = useI18n();
  if (live === null) return <span className="text-subtle">{t("agent-config.mcp.live.offline")}</span>;
  if (live === "unknown") return <span className="text-subtle" title={t("agent-config.mcp.live.unknownHint")}>{t("agent-config.mcp.live.unknown")}</span>;
  const tone = live.status === "ready" ? "text-ok-text" : live.status === "failed" ? "text-danger-text" : "text-muted";
  return (
    <span className={tone} title={live.error ?? undefined}>
      {t(`agent-config.mcp.live.${live.status}` as MessageKey)}
      {live.error && <span className="text-subtle">{` · ${live.error}`}</span>}
    </span>
  );
}

export function AgentMcpDialog({ sessionId, hostId, resolve }: { sessionId: string; hostId: string; resolve(value: null): void }) {
  const { t } = useI18n();
  const session = useApp((s) => sidebarOf(s, hostId)?.active.find((r) => r.cutexSessionId === sessionId) ?? null);
  const sidebar = useApp((s) => sidebarOf(s, hostId));
  const projectId = sidebar?.hostRows?.[sessionId]?.projectId ?? null;
  const registeredFeature = useApp((s) => featuresOf(s, hostId).has(REGISTERED_MCP_FEATURE));
  const [catalog, setCatalog] = useState<RegisteredMcpState | null>(null);
  const live = useAgentMcpLive((s) => s.byKey[agentMcpKey(hostId, sessionId)]);
  const [view, setView] = useState<AgentMcpView | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  /** Names switched in this dialog: their change waits for the next launch. */
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
  const current = useRef(captureHostAction(hostId));
  const mounted = useRef(true);
  const alive = () => mounted.current && current.current();
  const done = () => { closeDialog(); resolve(null); };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => onHostReset((host) => { if (host === hostId) done(); }), [hostId]);
  const load = (note?: { code: string; message: string }) =>
    apiFor(hostId).agentMcp(sessionId).then((r) => {
      if (!alive()) return;
      if (r.ok) { setView(r.view); setError(note ?? null); }
      else setError({ code: r.code, message: r.message });
    }, (e: unknown) => alive() && setError({ code: "other", message: String((e as Error)?.message ?? e) }));
  const loadCatalog = () => {
    if (!registeredFeature) return;
    apiFor(hostId).registeredMcp().then((r) => { if (alive() && r.ok) setCatalog(r.value); }, () => undefined);
  };
  useEffect(() => { void load(); loadCatalog(); }, [hostId, sessionId, registeredFeature]);

  /** Add a registered service (its current definition) or remove an attachment (by the digest it was attached with). */
  const attach = async (key: string, change: { serviceId: string; definitionSha256: string; enabled: boolean }) => {
    if (!view || saving) return;
    setSaving(key);
    try {
      const r = await apiFor(hostId).setAgentRegisteredMcp(sessionId, change, view.revision);
      if (!alive()) return;
      if (r.ok) {
        setView(r.view);
        setError(null);
        if (change.enabled) setChanged((c) => new Set(c).add(`registered:${change.serviceId}`));
      } else if (r.code === "revision_conflict") await load({ code: r.code, message: r.message });
      else setError({ code: r.code, message: r.message });
    } catch (e) {
      if (alive()) setError({ code: "other", message: String((e as Error)?.message ?? e) });
    } finally {
      if (alive()) setSaving(null);
    }
  };

  const flip = async (server: AgentMcpServer, on: boolean) => {
    if (!view || saving) return;
    const disabled = on ? view.disabled.filter((n) => n !== server.name) : [...view.disabled, server.name];
    setSaving(server.name);
    try {
      const r = await apiFor(hostId).setAgentMcpDisabled(sessionId, disabled, view.revision);
      if (!alive()) return;
      if (r.ok) {
        setView(r.view);
        setError(null);
        setChanged((c) => new Set(c).add(server.name));
      } else if (r.code === "revision_conflict") await load({ code: r.code, message: r.message });
      else setError({ code: r.code, message: r.message });
    } catch (e) {
      if (alive()) setError({ code: "other", message: String((e as Error)?.message ?? e) });
    } finally {
      if (alive()) setSaving(null);
    }
  };

  const online = session?.runtime?.status === "online";
  const registeredNames = new Set(view?.registered.map((a) => a.serverName).filter((n): n is string => !!n) ?? []);
  const plain = view?.servers.filter((server) => !registeredNames.has(server.name)) ?? [];
  // A status seen for this run: a registered server the agent didn't report then was not launched with it.
  const liveSeen = !!live && !!session && live.generation === (session.runtime?.runtimeGeneration ?? null) && Object.keys(live.servers).length > 0;
  const errorText = error && (ERRORS.has(error.code) ? t(`agent-config.mcp.error.${error.code}` as MessageKey) : t("agent-config.mcp.error.other", { message: codeAndMessage(error) }));
  return (
    <div className="space-y-3 text-sm" data-testid="agent-mcp-dialog">
      <div>
        <h2 className="flex items-center gap-1.5 font-medium text-foreground">
          <Icon name="mcp" className="text-subtle" />
          {t("agent-config.mcp.title", { name: session?.displayName ?? sessionId })}
        </h2>
        <p className="mt-1 text-xs text-muted">{t("agent-config.mcp.hint")}</p>
        {view?.appliesOn && <p className="mt-0.5 text-xs text-muted">{t("agent-config.mcp.appliesNextLaunch")}</p>}
      </div>
      {errorText && <p className={`text-xs ${error!.code === "revision_conflict" ? "text-warn-text" : "text-danger-text"}`} role="alert">{errorText}</p>}
      {!view && !error && (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <Icon name="loading" size="xs" className="animate-spin" />
          {t("agent-config.mcp.loading")}
        </p>
      )}
      {view && plain.length === 0 && <p className="text-xs text-muted">{t("agent-config.mcp.empty")}</p>}
      {view && plain.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {plain.map((server) => {
            const canSwitch = switchable(view, server);
            const own = view.disabled.includes(server.name);
            const shown = session ? liveStatusOf(live, session, server.name) : null;
            const running = shown !== null && shown !== "unknown" && (shown.status === "ready" || shown.status === "starting");
            // Switched here while the agent runs, or still connected although its config is now off: the next launch applies it.
            const pending = online && (changed.has(server.name) || (running && !server.enabled));
            const layer = LAYERS.has(server.layer) ? t(`agent-config.mcp.layer.${server.layer}` as MessageKey) : server.layer;
            const config = server.enabled
              ? t("agent-config.mcp.config.on")
              : server.disabledBy === "agent" ? t("agent-config.mcp.config.offHere") : server.disabledBy === "config" ? t("agent-config.mcp.config.offShared") : t("agent-config.mcp.config.offCutex");
            return (
              <li key={server.name} className="flex items-start gap-3 px-3 py-2" data-mcp-server={server.name}>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium text-foreground">{server.name}</span>
                    <span className="shrink-0 rounded bg-surface-2 px-1 text-caption text-muted" title={server.layers.length > 1 ? t("agent-config.mcp.layers", { layers: server.layers.map((l) => (LAYERS.has(l) ? t(`agent-config.mcp.layer.${l}` as MessageKey) : l)).join(" < ") }) : undefined}>
                      {layer}
                    </span>
                    {server.transport && <span className="shrink-0 text-caption text-subtle">{server.transport}</span>}
                    {pending && <span className="shrink-0 rounded bg-attention-soft px-1 text-caption text-warn-text" data-mcp-pending="">{t("agent-config.mcp.pending")}</span>}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                    <span className="text-muted">{t("agent-config.mcp.configLabel")}{config}</span>
                    <span className="text-muted">{t("agent-config.mcp.liveLabel")}<LiveText live={shown} /></span>
                  </div>
                </div>
                <div className="flex h-5 shrink-0 items-center gap-1.5">
                  {saving === server.name && <Icon name="loading" size="xs" className="animate-spin text-subtle" />}
                  {canSwitch ? (
                    <Toggle checked={!own && server.disabledBy !== "config"} disabled={!!saving || (server.disabledBy === "config" && !own)} onChange={(on) => void flip(server, on)} label={t("agent-config.mcp.switch", { name: server.name })} />
                  ) : (
                    <span className="text-caption text-subtle" title={t(server.layer === "builtin" ? "agent-config.mcp.fixedBuiltinHint" : "agent-config.mcp.fixedOwnHint")}>{t("agent-config.mcp.fixed")}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {view && registeredFeature && (
        <RegisteredSection
          view={view.registered}
          refusals={view.registeredRefusals}
          catalog={catalog}
          sessionId={sessionId}
          agentName={(id) => mcpAgentName(sidebar, id)}
          saving={saving}
          pending={(a) => online && (changed.has(`registered:${a.serviceId}`) || (!!session && !!a.serverName && liveSeen && liveStatusOf(live, session, a.serverName) === "unknown"))}
          onAttach={(change) => void attach(`registered:${change.serviceId}`, change)}
        />
      )}
      <div className="flex items-center gap-3">
        {/* The layers above this agent's (batch 2): 主机 (设置 › MCP) and its project's (项目 › 设置 › MCP). */}
        <button type="button" className="press rounded text-xs text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none" data-mcp-link="host" onClick={() => { done(); useApp.getState().openSettings("mcp", { anchor: "configured" }); }}>
          {t("agent-config.mcp.hostLink")}
        </button>
        {projectId && (
          <button type="button" className="press rounded text-xs text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none" data-mcp-link="project" onClick={() => { done(); useApp.getState().openPage("projects.page", { project: projectId, tab: "settings", focus: "mcp", ...hostPageParam(hostId) }); }}>
            {t("agent-config.mcp.projectLink")}
          </button>
        )}
        <Button className="ml-auto" variant="ghost" onClick={done}>{t("agent-config.mcp.close")}</Button>
      </div>
    </div>
  );
}

/** "12/2 14:05" in the user's locale; "" for none or garbage (the line then just says who). */
function enabledWhen(at: string | null): string {
  const d = at ? new Date(at) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
}

function RegisteredSection({ view, refusals, catalog, sessionId, agentName, saving, pending, onAttach }: {
  view: RegisteredMcpAttachment[];
  refusals: { serviceId: string; refusalCode: string }[];
  catalog: RegisteredMcpState | null;
  sessionId: string;
  agentName(id: string): string;
  saving: string | null;
  pending(a: RegisteredMcpAttachment): boolean;
  onAttach(change: { serviceId: string; definitionSha256: string; enabled: boolean }): void;
}) {
  const { t } = useI18n();
  const serviceOf = (id: string) => catalog?.services.find((s) => s.id === id) ?? null;
  const addable = catalog?.services.filter((s) => !view.some((a) => a.serviceId === s.id)) ?? [];
  const grantsFor = (serviceId: string) => catalog?.grants.filter((g) => g.serviceId === serviceId && g.targetSessionId === sessionId) ?? [];
  return (
    <div data-registered-mcp="">
      <h3 className="mb-1 flex items-center gap-1 text-xs font-medium text-foreground">
        {t("agent-config.mcp.registered.title")}
        <InfoTip>{t("agent-config.mcp.registered.info")}</InfoTip>
      </h3>
      {view.length === 0 && <p className="text-xs text-muted">{t("agent-config.mcp.registered.empty")}</p>}
      {view.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {view.map((a) => {
            const service = serviceOf(a.serviceId);
            const refusal = refusals.find((r) => r.serviceId === a.serviceId);
            const grants = grantsFor(a.serviceId);
            const busy = saving === `registered:${a.serviceId}`;
            return (
              <li key={a.serviceId} className="flex items-start gap-3 px-3 py-2" data-registered-attachment={a.serviceId}>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="truncate font-medium text-foreground">{service?.name ?? t("agent-config.mcp.registered.unknownService", { id: a.serviceId })}</span>
                    {service && <span className="shrink-0 rounded bg-surface-2 px-1 text-caption text-muted">{service.version}</span>}
                    <span className="shrink-0 font-mono text-caption text-subtle" title={a.definitionSha256}>{shortDigest(a.definitionSha256)}</span>
                    {pending(a) && <span className="shrink-0 rounded bg-attention-soft px-1 text-caption text-warn-text" data-mcp-pending="">{t("agent-config.mcp.pending")}</span>}
                    {a.definitionChanged && <span className="shrink-0 rounded bg-surface-2 px-1 text-caption text-warn-text" title={t("agent-config.mcp.registered.changedHint")} data-registered-changed="">{t("agent-config.mcp.registered.changed")}</span>}
                    {refusal && (
                      <span className="shrink-0 rounded bg-danger/12 px-1 text-caption text-danger-text" title={refusal.refusalCode === "registered_mcp_name_collision" ? t("agent-config.mcp.registered.collisionHint") : refusal.refusalCode} data-registered-refused="">
                        {t("agent-config.mcp.registered.refused")}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-muted">
                    {grants.length
                      ? t("agent-config.mcp.registered.grantedTo", { names: grants.map((g) => t("agent-config.mcp.registered.grantee", { name: agentName(g.actorSessionId), dirs: [g.enable ? t("agent-config.mcp.registered.on") : null, g.disable ? t("agent-config.mcp.registered.off") : null].filter(Boolean).join(" / ") })).join(t("agent-config.mcp.registered.listSep")) })
                      : t("agent-config.mcp.registered.ownerOnly")}
                  </div>
                  {a.enabledBy && (
                    <div className="mt-0.5 text-xs text-subtle" data-registered-enabled-by="">
                      {(() => {
                        const name = a.enabledBy.kind === "owner" ? t("agent-config.mcp.registered.you") : a.enabledBy.sessionId ? agentName(a.enabledBy.sessionId) : t("agent-config.mcp.registered.anAgent");
                        const when = enabledWhen(a.enabledAt);
                        return when ? t("agent-config.mcp.registered.enabledBy", { name, when }) : t("agent-config.mcp.registered.enabledByOnly", { name });
                      })()}
                    </div>
                  )}
                </div>
                <div className="flex h-5 shrink-0 items-center gap-1.5">
                  {busy && <Icon name="loading" size="xs" className="animate-spin text-subtle" />}
                  <button
                    type="button"
                    disabled={!!saving}
                    onClick={() => onAttach({ serviceId: a.serviceId, definitionSha256: a.definitionSha256, enabled: false })}
                    aria-label={t("agent-config.mcp.registered.remove", { name: service?.name ?? a.serviceId })}
                    title={t("agent-config.mcp.registered.remove", { name: service?.name ?? a.serviceId })}
                    className="rounded p-0.5 text-subtle hover:text-danger focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-50"
                  >
                    <Icon name="close" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {addable.length > 0 && (
        <div className="mt-1.5" data-registered-add="">
          <Select
            label={t("agent-config.mcp.registered.add")}
            value={"" as string}
            width="w-56"
            disabled={!!saving}
            onChange={(id) => {
              const s = serviceOf(id);
              if (s) onAttach({ serviceId: s.id, definitionSha256: s.definitionSha256, enabled: true });
            }}
            options={[{ value: "", label: t("agent-config.mcp.registered.add") }, ...addable.map((s) => ({ value: s.id, label: `${s.name} · ${s.version}` }))]}
          />
        </div>
      )}
    </div>
  );
}
