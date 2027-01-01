// 项目 › 设置 › MCP（项目层）: the project's own MCP servers (cutex `scoped-mcp`, `GET|PUT /v2/projects/{id}/mcp`). Layers,
// later wins by server name: 主机 (the shared CODEX_HOME config.toml, 设置 › MCP 与技能 › MCP) < 项目 < 本智能体 (the agent's
// MCP 服务器… dialog). cutex reads the project layer when it launches a project member's Codex or Claude runtime (Claude only
// when its runtime takes MCP servers); Kimi, DSH and Gemini launches don't read it, and a running agent keeps what it
// started with. A save sends the whole layer with the revision it was read at: a secret left as it was goes back as
// `<redacted>` (cutex keeps the stored value), a change made elsewhere meanwhile answers revision_conflict, and the card
// reads the layer again.
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { SCOPED_MCP_FEATURE, type ProjectMcpResult, type ProjectMcpView } from "../../../../shared/sessionMcp";
import { useI18n } from "../../i18n";
import { mcpServerConfig, type McpServerConfig } from "../../lib/codexTools";
import { deferWithUndo } from "../../lib/undoToast";
import { useTargetApi, useTargetFeatures } from "../../lib/targetHost";
import { useApp } from "../../store";
import { AddButton, EmptyState, ErrorNote, IconButton, LinkRow, ListRow, Loading, RemoveButton, Section, SettingsGroup, Toggle } from "../../components/settings/Form";
import { McpServerForm } from "../../components/settings/McpServerForm";

/** cutex's own servers: a project layer may not define them (launch/scoped_mcp.rs BUILTIN_SERVER_NAMES). */
const BUILTIN = ["cutex", "cutex_job"];

type Failure = Extract<ProjectMcpResult, { ok: false }>;

function useFailureText(): (f: Failure) => string {
  const { t } = useI18n();
  return (f) => {
    switch (f.code) {
      case "revision_conflict": return t("projects.mcpError.conflict");
      case "unsupported": return t("projects.mcpError.unsupported");
      case "unreachable": return t("projects.mcpError.unreachable");
      case "project_not_found": return t("projects.mcpError.projectNotFound");
      case "scoped_mcp_store_unavailable": return t("projects.mcpError.store");
      default: return t("projects.mcpError.other", { message: f.message || f.code });
    }
  };
}

const detailOf = (cfg: McpServerConfig) => (typeof cfg.url === "string" ? cfg.url : [cfg.command, ...(Array.isArray(cfg.args) ? cfg.args : [])].filter((x) => typeof x === "string" && x).join(" "));

export function ProjectMcpCard({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const editable = useTargetFeatures().has(SCOPED_MCP_FEATURE);
  const failureText = useFailureText();
  /** undefined: loading; null: this host has no project layer to show. */
  const [view, setView] = useState<ProjectMcpView | null | undefined>(undefined);
  /** What was read last, for a save that follows a conflict before the card renders again. */
  const latest = useRef<ProjectMcpView | null | undefined>(undefined);
  const show = (v: ProjectMcpView | null | undefined) => { latest.current = v; setView(v); };
  const [note, setNote] = useState<{ text: string; conflict: boolean } | null>(null);
  /** The form: "" = add, a name = edit, null = closed. */
  const [form, setForm] = useState<string | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => api.projectMcp(projectId).then(
    (v) => { if (alive.current) show(v ? { servers: v.servers as ProjectMcpView["servers"], revision: v.revision, updatedAt: v.updatedAt } : null); },
    () => { if (alive.current) show(null); },
  ), [api, projectId]);
  useEffect(() => { show(undefined); setForm(null); setNote(null); void load(); }, [load]);

  /** Write the layer with `change` applied to what was read last; a refusal is returned (a conflict reads it again). */
  const write = async (change: (servers: ProjectMcpView["servers"]) => ProjectMcpView["servers"]): Promise<Failure | null> => {
    const current = latest.current;
    if (!current) return { ok: false, code: "unsupported", message: "" };
    const r = await api.setProjectMcp(projectId, change({ ...current.servers }), current.revision);
    if (!alive.current) return null;
    if (r.ok) {
      show(r.view);
      setNote(null);
      return null;
    }
    if (r.code === "revision_conflict") await load();
    return r;
  };
  /** A row's own action (switch, remove): its refusal shows above the list. */
  const act = async (change: (servers: ProjectMcpView["servers"]) => ProjectMcpView["servers"]): Promise<boolean> => {
    setBusy(true);
    try {
      const failure = await write(change);
      if (failure && alive.current) setNote({ text: failureText(failure), conflict: failure.code === "revision_conflict" });
      return !failure;
    } catch (e) {
      if (alive.current) setNote({ text: failureText({ ok: false, code: "other", message: e instanceof Error ? e.message : String(e) }), conflict: false });
      return false;
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const unhide = (name: string) => setHidden((h) => { const n = new Set(h); n.delete(name); return n; });
  const remove = (name: string) => {
    setHidden((h) => new Set(h).add(name));
    deferWithUndo(t("undoToast.deleted", { name }), async () => {
      const ok = await act((servers) => { delete servers[name]; return servers; });
      if (!ok) unhide(name);
    }, () => unhide(name));
  };
  const setEnabled = (name: string, on: boolean) => void act((servers) => {
    const cfg = { ...servers[name] };
    if (on) delete cfg.enabled;
    else cfg.enabled = false;
    return { ...servers, [name]: cfg };
  });

  const names = view ? Object.keys(view.servers).filter((n) => !hidden.has(n)).sort() : [];
  return (
    <Section
      title={t("projects.mcp")}
      hint={t("projects.mcpHint")}
      info={t("projects.mcpInfo")}
      actions={editable && view ? (
        <SettingsGroup agents="next" source="host"><AddButton disabled={form !== null || busy} onClick={() => setForm("")}>
          {t("codex-config.mcp.add")}
        </AddButton></SettingsGroup>
      ) : undefined}
    >
      {form !== null && view && (
        <McpServerForm
          key={form}
          name={form || null}
          original={form ? ((view.servers[form] as McpServerConfig | undefined) ?? null) : null}
          tools={[]}
          taken={[...Object.keys(view.servers), ...BUILTIN]}
          source="host"
          note={t("projects.mcpRestartNote")}
          onSave={async (name, draft) => {
            const failure = await write((servers) => ({ ...servers, [name]: mcpServerConfig((servers[name] as McpServerConfig | undefined) ?? null, draft) as Record<string, unknown> }));
            if (failure) throw new Error(failureText(failure));
          }}
          onDone={() => setForm(null)}
        />
      )}
      {note && (note.conflict ? <p role="alert" className="py-2 text-xs text-warn-text">{note.text}</p> : <ErrorNote>{note.text}</ErrorNote>)}
      {view === undefined && <Loading rows={1} />}
      {view === null && <p className="py-2 text-xs text-subtle">{t("projects.unavailable")}</p>}
      {view && names.length === 0 && form === null && <EmptyState>{t("projects.mcpNone")}</EmptyState>}
      {view && names.map((name) => {
        const cfg = view.servers[name] as McpServerConfig;
        return (
          <SettingsGroup agents="next" source="host" readOnly={!editable} key={name}><ListRow
            title={<span className="font-mono">{name}</span>}
            detail={[detailOf(cfg), cfg.enabled === false ? t("projects.mcpOff") : null].filter(Boolean).join(" · ")}
            actions={editable ? (
              <>
                <IconButton label={t("codex-config.mcp.edit", { name })} disabled={form !== null || busy} onClick={() => setForm(name)}>
                  <Icon name="edit" />
                </IconButton>
                <Toggle label={name} checked={cfg.enabled !== false} disabled={busy} onChange={(on) => setEnabled(name, on)} />
                <RemoveButton title={t("codex-config.mcp.remove", { name })} disabled={busy} onRemove={() => remove(name)} />
              </>
            ) : undefined}
          /></SettingsGroup>
        );
      })}
      <LinkRow agents="none" source="host"
        label={t("projects.mcpHostLayer")}
        hint={t("projects.mcpHostLayerHint")}
        link={t("projects.mcpHostLayerLink")}
        onClick={() => useApp.getState().openSettings("mcp", { anchor: "configured" })}
      />
    </Section>
  );
}
