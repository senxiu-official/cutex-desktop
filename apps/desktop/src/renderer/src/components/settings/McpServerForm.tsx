// The MCP server add / edit form, shared by the 主机层 (设置 › MCP 与技能 › MCP: the shared CODEX_HOME config.toml through
// `config/batchWrite`) and the 项目层 (项目 › 设置 › MCP: cutex `PUT /v2/projects/{id}/mcp`). The caller saves: `onSave` gets
// the server's name and the draft and throws to show its error in the form.
import { useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { useSettingsDraft } from "../../lib/settingsDrafts";
import { emptyMcpDraft, mcpDraftErrors, mcpDraftFrom, setToolEnabled, toolEnabled, type MapEntry, type McpDraft, type McpServerConfig } from "../../lib/codexTools";
import { useSettingsRowDecoration, AddButton, Button, ErrorNote, IconButton, NumberField, Segmented, SettingRow, TextArea, TextInput, Toggle, SettingsGroup } from "./Form";

/** A labelled block whose control is too wide for a SettingRow's right column (lists, maps). */
export function FieldBlock({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  const decoration = useSettingsRowDecoration();
  return (
    <div {...decoration?.attributes} className="border-b border-border py-2.5 last:border-b-0">
      <div className="text-sm">{label}{decoration?.marker}</div>
      {hint && <div className="text-xs text-subtle">{hint}</div>}
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

/** Key / value rows (env, headers). Existing secrets show "已设置 · 修改" and are never prefilled. */
export function MapEditor({ entries, onChange, secret, keyPlaceholder, valuePlaceholder }: { entries: MapEntry[]; onChange(next: MapEntry[]): void; secret?: boolean; keyPlaceholder: string; valuePlaceholder: string }) {
  const { t } = useI18n();
  const patch = (i: number, p: Partial<MapEntry>) => onChange(entries.map((e, j) => (j === i ? { ...e, ...p } : e)));
  return (
    <div className="space-y-1.5">
      {entries.map((e, i) => (
        <div key={i} className="flex items-center gap-2">
          {e.existing ? (
            <span className="w-48 truncate font-mono text-xs" title={e.key}>
              {e.key}
            </span>
          ) : (
            <TextInput mono width="w-48" label={keyPlaceholder} value={e.key} onChange={(v) => patch(i, { key: v })} placeholder={keyPlaceholder} />
          )}
          {e.kept ? (
            <span className="flex w-56 items-center gap-1.5 text-xs text-subtle">
              {t("codex-config.mcp.secretSet")} ·
              <button className="rounded text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none" onClick={() => patch(i, { kept: false, value: "" })}>
                {t("codex-config.mcp.secretChange")}
              </button>
            </span>
          ) : (
            <TextInput mono width="w-56" autoFocus={e.existing && secret} type={secret ? "password" : "text"} label={`${e.key || keyPlaceholder} ${valuePlaceholder}`} value={e.value} onChange={(v) => patch(i, { value: v })} placeholder={valuePlaceholder} />
          )}
          {e.existing && secret && !e.kept && (
            <button className="rounded text-xs text-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none" onClick={() => patch(i, { kept: true, value: "" })}>
              {t("codex-config.mcp.secretKeep")}
            </button>
          )}
          <IconButton label={t("codex-config.mcp.removeEntry", { name: e.key || keyPlaceholder })} danger onClick={() => onChange(entries.filter((_, j) => j !== i))}>
            <Icon name="close" />
          </IconButton>
        </div>
      ))}
      <AddButton onClick={() => onChange([...entries, { key: "", value: "", existing: false, kept: false }])}>{t("codex-config.mcp.addEntry")}</AddButton>
    </div>
  );
}

/**
 * Add / edit form at the top of a server list's card. `name` null = new server. `source`: the rows' tag (主机层: codex;
 * 项目层: host). `note`: the line beside the title saying when the change applies.
 */
export function McpServerForm({ name: editing, original, tools, taken, onDone, onSave, source, note }: { name: string | null; original: McpServerConfig | null; tools: string[]; taken: string[]; onDone(saved: boolean): void; onSave(name: string, draft: McpDraft): Promise<void>; source: "codex" | "host"; note: ReactNode }) {
  const { t } = useI18n();
  const [name, setName] = useState(editing ?? "");
  const [draft, setDraft] = useState<McpDraft>(() => (original ? mcpDraftFrom(original) : emptyMcpDraft()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<McpDraft>) => setDraft((d) => ({ ...d, ...p }));
  const problems = mcpDraftErrors(draft);
  const nameProblem = editing ? null : !/^[A-Za-z0-9_-]+$/.test(name) ? "invalid" : taken.includes(name) ? "taken" : null;
  const toolNames = [...new Set([...tools, ...(draft.enabledTools ?? []), ...draft.disabledTools])].sort();
  const save = async (): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await onSave(editing ?? name, draft);
      onDone(true);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
      return false;
    }
  };
  // The form once edited is a draft (lib/settingsDrafts): a window-bar entry that would close a covering Settings asks
  // first. An invalid one is not saved from there (like its 保存, which is disabled then): it stays, showing its problems.
  const [opened] = useState(() => JSON.stringify(draft));
  useSettingsDraft({
    dirty: name !== (editing ?? "") || JSON.stringify(draft) !== opened,
    save: () => (busy || nameProblem || problems.length > 0 ? Promise.resolve(false) : save()),
    discard: () => onDone(false),
  });
  return (
    <div className="-mx-4 border-b border-border bg-surface-2/50 px-4 pt-2 pb-3" data-settings-draft="">
      <div className="flex h-7 items-center gap-2">
        <h4 className="min-w-0 truncate text-sm font-medium">{editing ? t("codex-config.mcp.editTitle", { name: editing }) : t("codex-config.mcp.add")}</h4>
        <span className="text-xs text-subtle">{note}</span>
      </div>
      {!editing && (
        <SettingRow agents="next" source={source} label={t("codex-config.mcp.name")} hint={nameProblem === "taken" ? <span className="text-danger-text">{t("codex-config.mcp.nameTaken")}</span> : undefined}>
          <TextInput mono width="w-48" value={name} onChange={setName} placeholder="my-server" />
        </SettingRow>
      )}
      <SettingRow agents="next" source={source} label={t("codex-config.mcp.transport")}>
        <Segmented value={draft.transport} options={[{ value: "stdio", label: "stdio" }, { value: "http", label: "HTTP" }]} onChange={(v) => set({ transport: v })} />
      </SettingRow>
      {draft.transport === "stdio" ? (
        <>
          <SettingRow agents="next" source={source} label={t("codex-config.mcp.command")}>
            <TextInput mono value={draft.command} onChange={(v) => set({ command: v })} placeholder="npx" />
          </SettingRow>
          <SettingRow agents="next" source={source} label={t("codex-config.mcp.args")} info={t("codex-config.mcp.argsHint")}>
            <TextArea mono rows={Math.min(8, Math.max(2, draft.args.split("\n").length + 1))} value={draft.args} onChange={(v) => set({ args: v })} placeholder={"-y\n@scope/server"} />
          </SettingRow>
          <SettingRow agents="next" source={source} label={t("codex-config.mcp.cwd")}>
            <TextInput mono value={draft.cwd} onChange={(v) => set({ cwd: v })} placeholder={t("codex-config.mcp.optional")} />
          </SettingRow>
          <SettingsGroup agents="next" source={source}><FieldBlock label={t("codex-config.mcp.env")} hint={t("codex-config.mcp.secretHint")}>
            <MapEditor secret entries={draft.env} onChange={(env) => set({ env })} keyPlaceholder="NAME" valuePlaceholder={t("codex-config.mcp.value")} />
          </FieldBlock></SettingsGroup>
        </>
      ) : (
        <>
          <SettingRow agents="next" source={source} label="URL">
            <TextInput mono width="w-64" value={draft.url} onChange={(v) => set({ url: v })} placeholder="https://…/mcp" />
          </SettingRow>
          <SettingRow agents="next" source={source} label={t("codex-config.mcp.tokenEnv")} info={t("codex-config.mcp.tokenEnvHint")}>
            <TextInput mono value={draft.bearerTokenEnvVar} onChange={(v) => set({ bearerTokenEnvVar: v })} placeholder="MY_TOKEN" />
          </SettingRow>
          <SettingsGroup agents="next" source={source}><FieldBlock label={t("codex-config.mcp.headers")} hint={t("codex-config.mcp.secretHint")}>
            <MapEditor secret entries={draft.httpHeaders} onChange={(httpHeaders) => set({ httpHeaders })} keyPlaceholder="Header" valuePlaceholder={t("codex-config.mcp.value")} />
          </FieldBlock></SettingsGroup>
          <SettingsGroup agents="next" source={source}><FieldBlock label={t("codex-config.mcp.envHeaders")} hint={t("codex-config.mcp.envHeadersHint")}>
            <MapEditor entries={draft.envHttpHeaders} onChange={(envHttpHeaders) => set({ envHttpHeaders })} keyPlaceholder="Header" valuePlaceholder="ENV_VAR" />
          </FieldBlock></SettingsGroup>
        </>
      )}
      <SettingRow agents="next" source={source} label={t("codex-config.mcp.startupTimeout")}>
        <NumberField value={draft.startupTimeoutSec} range={[1, 3600]} unit={t("codex-config.mcp.seconds")} placeholder="—" onCommit={(v) => set({ startupTimeoutSec: v })} />
      </SettingRow>
      <SettingRow agents="next" source={source} label={t("codex-config.mcp.toolTimeout")}>
        <NumberField value={draft.toolTimeoutSec} range={[1, 86400]} unit={t("codex-config.mcp.seconds")} placeholder="—" onCommit={(v) => set({ toolTimeoutSec: v })} />
      </SettingRow>
      {editing && (
        <SettingsGroup agents="next" source={source}><FieldBlock label={t("codex-config.mcp.toolsTitle")} hint={toolNames.length ? t("codex-config.mcp.toolsHint") : t("codex-config.mcp.toolsUnknown")}>
          {toolNames.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-4 gap-y-1">
              {toolNames.map((tool) => (
                <label key={tool} className="flex min-w-0 items-center gap-2 py-0.5">
                  <Toggle label={tool} checked={toolEnabled(draft, tool)} onChange={(on) => setDraft((d) => setToolEnabled(d, tool, on))} />
                  <span className="min-w-0 truncate font-mono text-xs" title={tool}>
                    {tool}
                  </span>
                </label>
              ))}
            </div>
          )}
        </FieldBlock></SettingsGroup>
      )}
      {problems.includes("duplicateKey") && <ErrorNote>{t("codex-config.mcp.duplicateKey")}</ErrorNote>}
      {problems.includes("redacted") && <ErrorNote>{t("codex-config.mcp.redactedValue")}</ErrorNote>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex justify-end gap-2 pt-2">
        <Button disabled={busy} onClick={() => onDone(false)}>
          {t("settings.cancel")}
        </Button>
        <SettingsGroup agents="next" source={source}><Button primary disabled={busy || !!nameProblem || problems.length > 0} onClick={() => void save()}>
          {t("settings.save")}
        </Button></SettingsGroup>
      </div>
    </div>
  );
}
