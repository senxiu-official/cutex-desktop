// 运行方式 (owner 2026-11-27; cutex r299 `personal-assistants-agent-v1`): assistants are normal agents now — any runtime,
// each runtime's 自动 mode by default, 完全访问 optional — instead of the old assistant-tools-only kind. The create form
// offers the modes the host lists; 设置 changes the mode the agent starts in (`runtime` change at the shown revision;
// 完全访问 is confirmed in place). cutex changes it only while the agent is offline (`assistant_runtime_stop_required`):
// when it runs, the save button says it takes the agent offline first and does so on the second click (Alice v5).
// An old restricted assistant says so and offers 升级为普通助理 (the same `runtime` change with the default policy).
// A host without the feature shows nothing.
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { ArmedButton } from "../../components/ArmedButton";
import { btnFace, btnShape } from "../../components/Button";
import { Button, RadioList, Section, SettingRow } from "../../components/settings/Form";
import type { PaPermissionMode, PaRuntimePolicy, PaView } from "../../../../shared/personalAssistants";
import { paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import { refreshAssistant, updateAssistant } from "../../lib/personalAssistantStore";
import { useApp } from "../../store";
import { paErrorText } from "./paHooks";

const MODES: readonly PaPermissionMode[] = ["auto", "fullAccess"];

export function PermissionModeChoice({ name, value, offered, disabled, onChange }: { name: string; value: PaPermissionMode; offered: readonly PaPermissionMode[]; disabled?: boolean; onChange(mode: PaPermissionMode): void }) {
  const { t } = useI18n();
  return (
    <div data-pa-permission-mode={value}>
      <RadioList
        name={name}
        value={value}
        label={t("personal-assistants.runtime.mode")}
        onChange={(v) => !disabled && onChange(v)}
        options={MODES.filter((m) => offered.includes(m)).map((m) => ({ value: m, label: t(m === "auto" ? "personal-assistants.runtime.auto" : "personal-assistants.runtime.fullAccess"), hint: t(m === "auto" ? "personal-assistants.runtime.autoHint" : "personal-assistants.runtime.fullAccessHint"), disabled }))}
      />
    </div>
  );
}

/** The agent's session as the sidebar has it (only its runtime matters here). */
export interface RuntimeSession { cutexSessionId: string; runtime: { status: string; runtimeGeneration: number; activeTurnId?: string | null } }
/** The policy an upgraded old assistant starts with: the runtime's 自动 mode, no extra write grants. */
const UPGRADE_POLICY: PaRuntimePolicy = { version: 1, initialPermissionMode: "auto", checkInFullAccess: false, authorizedWriteProjects: [] };

export function RuntimeCard({ hostId, view, readOnly, session }: { hostId: string; view: PaView; readOnly: boolean; session?: RuntimeSession | null }) {
  const { t } = useI18n();
  const a = view.assistant;
  const runtime = view.runtime ?? null;
  const saved = runtime?.policy?.initialPermissionMode ?? "auto";
  const [mode, setMode] = useState<PaPermissionMode>(saved);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  useEffect(() => setMode(saved), [saved, a.revision]);
  if (!runtime) return null;
  const running = !!session && (session.runtime.status === "online" || session.runtime.status === "starting");
  const turning = running && !!session?.runtime.activeTurnId;
  /** Takes the agent offline when it runs (cutex's generation fence), then writes `policy`. */
  const write = async (policy: PaRuntimePolicy, done: string) => {
    setBusy(true);
    setNote(null);
    try {
      if (running && session) await useApp.getState().sessionAction(session.cutexSessionId, "cutex/runtime/offline", { expectedRuntimeGeneration: session.runtime.runtimeGeneration }, hostId);
      await updateAssistant(hostId, a, { kind: "runtime", policy });
      setNote({ tone: "ok", text: done });
    } catch (e) {
      if (STALE_CODES.has(paErrorCode(e) ?? "")) {
        await refreshAssistant(hostId, a.id).catch(() => {});
        setNote({ tone: "warn", text: t("personal-assistants.form.stale") });
      } else setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const offlineHint = t(turning ? "personal-assistants.runtime.offlineConfirmBusy" : "personal-assistants.runtime.offlineConfirm");
  const noteLine = note && <div className={`mb-2 text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status">{note.text}</div>;
  if (runtime.behavior !== "agent" || !runtime.policy) {
    const upgrade = (
      <ArmedButton shape={btnShape()} idle={btnFace({ variant: "primary" })} hint={running ? t("personal-assistants.runtime.upgradeConfirmOnline") : t("personal-assistants.runtime.upgradeConfirm")} disabled={readOnly || busy} onConfirm={() => void write(UPGRADE_POLICY, t("personal-assistants.runtime.upgraded"))} testId="pa-runtime-upgrade">
        {t("personal-assistants.runtime.upgrade")}
      </ArmedButton>
    );
    return (
      <div data-pa-runtime="legacy">
        <Section title={t("personal-assistants.runtime.title")} actions={upgrade}>
          {noteLine}
          <div className="py-1.5 text-ui/[inherit] text-muted">{t("personal-assistants.runtime.legacy")}</div>
        </Section>
      </div>
    );
  }
  const policy = runtime.policy;
  const save = () => write({ ...policy, initialPermissionMode: mode }, t("personal-assistants.form.saved"));
  const changed = mode !== saved;
  const armedHint = running ? offlineHint : t("personal-assistants.runtime.fullAccessConfirm");
  const action = changed && (running || mode === "fullAccess") ? (
    <ArmedButton shape={btnShape()} idle={btnFace({ variant: "primary" })} hint={armedHint} disabled={readOnly || busy} onConfirm={() => void save()} testId="pa-runtime-save">
      {t("personal-assistants.form.save")}
    </ArmedButton>
  ) : (
    <Button primary disabled={readOnly || busy || !changed} onClick={() => void save()}>{t("personal-assistants.form.save")}</Button>
  );
  return (
    <div data-pa-runtime="agent">
      <Section title={t("personal-assistants.runtime.title")} actions={action}>
        {noteLine}
        <SettingRow agents="none" source="host" label={t("personal-assistants.runtime.mode")} hint={t("personal-assistants.runtime.modeHint")}>
          <PermissionModeChoice name={`pa-mode-${a.id}`} value={mode} offered={MODES} disabled={readOnly || busy} onChange={setMode} />
        </SettingRow>
        <div className="text-caption/[inherit] text-subtle" data-pa-runtime-now={runtime.permissionMode ?? "unknown"}>
          {runtime.permissionMode === "custom" ? t("personal-assistants.runtime.nowCustom")
            : runtime.permissionMode ? t("personal-assistants.runtime.now", { mode: t(runtime.permissionMode === "auto" ? "personal-assistants.runtime.auto" : "personal-assistants.runtime.fullAccess") })
            : t("personal-assistants.runtime.nowUnknown")}
          {runtime.workspace ? ` · ${t("personal-assistants.runtime.workspace", { path: runtime.workspace })}` : ""}
        </div>
      </Section>
    </div>
  );
}
