import { useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { ANTIGRAVITY_PROFILES_FEATURE } from "../../../shared/antigravity";
import { isOperationRunning } from "../../../shared/components";
import { ANTIGRAVITY_PATH_KEYS, ANTIGRAVITY_SETUP_FEATURE, setupChoices, validHostPath, type AntigravityPaths, type SetupDependency } from "../../../shared/runtimeSetup";
import { api } from "../bridge";
import { useI18n } from "../i18n";
import { ANTIGRAVITY_LOGIN_COMMAND } from "../lib/antigravityGuide";
import { ANTIGRAVITY_RUNTIME_COMPONENT as name } from "../lib/componentCard";
import { useComponentStore } from "../lib/componentStore";
import { geminiSetup } from "../lib/geminiSetup";
import { checkGeminiSignIn, EMPTY_SETUP, loadRuntimeSetup, runtimeSetupAction, setupBusy, useRuntimeSetupStore } from "../lib/runtimeSetupStore";
import { captureHostAction, onHostReset } from "../lib/hostSwitch";
import { formatDownload } from "../lib/setupSize";
import { knownOr, messageWithCode } from "../lib/unknownCode";
import { featuresOf, useApp } from "../store";
import { btn } from "./Button";
import { ReasonButton } from "./ReasonButton";
import { Tag } from "./Tag";
import { TextInput } from "./settings/Form";
import { CommandLine } from "./settings/AntigravityStatus";

const choices = setupChoices();
const pathLabels = {
  agy: "antigravity.setup.agy",
  node: "antigravity.setup.node",
  npmPackages: "antigravity.setup.npmPackages",
} as const;
const small = btn({ size: "sm" });
const primary = btn({ size: "sm", variant: "primary" });
const useEntry = (hostId: string) => useRuntimeSetupStore((s) => s.byHost[hostId] ?? EMPTY_SETUP);

export function GeminiStage({ hostId }: { hostId: string }) {
  const { t } = useI18n();
  const entry = useEntry(hostId);
  const { state } = geminiSetup(entry);
  const running = entry.pending?.name === name || (entry.setup?.operation?.name === name && isOperationRunning(entry.setup.operation));
  return <Tag tone={running ? "accent" : state === "ready" ? "ok" : state === "checking" ? "neutral" : "attention"} data-gemini-stage={state}>
    {t(running ? "antigravity.setup.pending" : `antigravity.setup.${state}`)}
  </Tag>;
}

function PathEditor({ host, platform, deps, reason, save, cancel }: {
  host: string; platform?: string | null; deps: SetupDependency[]; reason: string | null;
  save(paths: AntigravityPaths): void; cancel(): void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<AntigravityPaths>(() => Object.fromEntries(ANTIGRAVITY_PATH_KEYS.map((id) => [id, deps.find((d) => d.id === id)?.path ?? ""])));
  const paths = Object.fromEntries(Object.entries(draft).filter(([, v]) => !!v));
  const invalid = (v?: string) => !!v && !validHostPath(v, platform);
  const invalidReason = t("antigravity.setup.invalid");
  return <div className="min-w-0 space-y-2 rounded-md border border-border bg-background p-2" data-gemini-paths="">
    <p className="text-muted">{t("antigravity.setup.edit", { host })}</p>
    {ANTIGRAVITY_PATH_KEYS.map((id) => {
      const label = t(pathLabels[id]);
      return <div key={id} className="space-y-1">
        <p>{label}</p>
        <TextInput mono label={label} width="w-full" value={draft[id] ?? ""} onChange={(v) => setDraft({ ...draft, [id]: v })} />
        {invalid(draft[id]) && <p className="text-danger-text" role="alert">{invalidReason}</p>}
      </div>;
    })}
    <div className="flex flex-wrap gap-1.5">
      <ReasonButton className={primary} data-gemini-save="" reason={reason ?? (Object.values(paths).some(invalid) ? invalidReason : null)} onClick={() => save(paths)}>{t("antigravity.setup.save")}</ReasonButton>
      <ReasonButton className={small} reason={reason} onClick={() => save({})}>{t("antigravity.setup.auto")}</ReasonButton>
      <button type="button" className={small} onClick={cancel}>{t("antigravity.setup.cancel")}</button>
    </div>
  </div>;
}

/**
 * All entry points use this host's setup, never the focus host's component install route. `inCard`: inside 运行时's
 * Gemini card, whose row already names the version new agents get (no second 「当前选用」).
 */
export function GeminiSetup({ hostId, showStage = false, onSignedIn, inCard = false }: { hostId: string; showStage?: boolean; onSignedIn?(): void; inCard?: boolean }) {
  const { t, locale } = useI18n();
  const host = useApp((s) => s.hosts?.hosts.find((h) => h.id === hostId)?.label) ?? hostId;
  const canCheck = useApp((s) => featuresOf(s, hostId).has(ANTIGRAVITY_PROFILES_FEATURE));
  const custom = useApp((s) => featuresOf(s, hostId).has(ANTIGRAVITY_SETUP_FEATURE));
  const entry = useEntry(hostId);
  const components = useComponentStore((s) => s.byHost[hostId]);
  const model = geminiSetup(entry, components);
  const { state, selected, selectedStage, configuring, deps, problems, source, version, receipt, installVersion, diagnostics, op, login } = model;
  const [editing, setEditing] = useState(false);
  // Signed in and working: nothing to do, so 检查登录状态 and 复制诊断信息 wait behind 诊断 (owner 2026-12-26: they stood
  // there although the mount had just checked). Not signed in, to verify or a failed check shows them as before.
  const [diagnosing, setDiagnosing] = useState(false);
  const quiet = selectedStage && state === "ready" && !entry.signIn?.error;
  const open = !quiet || diagnosing;
  useEffect(() => onHostReset((id) => { if (id === hostId) setEditing(false); }), [hostId]);
  const busy = setupBusy(entry) || !!entry.signIn?.busy || !!components?.pending || isOperationRunning(components?.list?.operation ?? null);
  const reason = busy ? t("antigravity.setup.busy") : null;
  const link = deps.find((d) => d.id === "agy")?.instructionsUrl ?? entry.setup?.components.find((c) => c.name === name)?.dependencies.find((d) => d.id === "agy")?.instructionsUrl;
  const size = formatDownload(version?.sizeBytes ?? null, locale);
  const loading = entry.pending?.action === "refresh" || isOperationRunning(entry.setup?.indexOperation ?? null);
  const noSignIn = !canCheck || entry.signIn?.missing;
  const selectedKey = selected ?? "";
  useEffect(() => {
    if (selectedStage && canCheck) void checkGeminiSignIn(hostId, selectedKey, false);
  }, [hostId, canCheck, selectedKey, selectedStage]);
  const detect = async (paths?: AntigravityPaths) => {
    const current = captureHostAction(hostId);
    const result = await runtimeSetupAction(hostId, "detect", { name, ...(paths && { paths }) }, choices);
    if (current() && result.ok) setEditing(false);
  };
  const inspect = (configuring && state !== "unsupported" && state !== "unmanaged") || (selectedStage && ["cliMissing", "componentMissing", "unavailable"].includes(login));
  const missing = problems.filter((d) => d.status === "missing").map((d) => d.id);
  const details = [...diagnostics, ...(model.notOffered && model.active ? ["component_not_offered"] : []), ...(inspect ? problems : []).map((d) => [d.id, d.status, d.reasonCode, d.message].filter(Boolean).join(" · "))].join("\n");
  const inProgress = op && isOperationRunning(op);
  const signIn = state === "login" || state === "verify";
  const installLabel = state === "missing" ? "start.setup.install.buttonNoSize"
    : state === "needsApply" ? "antigravity.setup.applyPaths"
    : model.applyPaths ? "antigravity.setup.apply" : "antigravity.setup.select";
  const notOfferedNote = model.notOffered && model.active;
  const toggle = quiet && <button type="button" aria-expanded={diagnosing} data-gemini-diagnose="" onClick={() => setDiagnosing(!diagnosing)}
    className={btn({ size: "sm", variant: "ghost" })}>{t("antigravity.setup.diagnose")}<Icon name={diagnosing ? "expand" : "collapsed"} size="xs" /></button>;
  const head = showStage || (selected && !inCard) || (configuring && login === "ready") || (receipt && receipt !== selected) || (version && source && (!selectedStage || model.candidate)) || (quiet && notOfferedNote) || toggle;
  return <div className={`min-w-0 space-y-2 ${inCard ? "py-0.5" : "py-2"} text-meta break-words [overflow-wrap:anywhere]`} data-gemini-setup={state}>
    {head && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">
      {showStage && <GeminiStage hostId={hostId} />}
      {selected && !inCard && <span>{t("antigravity.setup.current", { version: selected })}</span>}
      {configuring && login === "ready" && <span>{t("antigravity.status.ready")}</span>}
      {receipt && receipt !== selected && <span>{t("antigravity.setup.candidate", { version: receipt })}</span>}
      {version && source && (!selectedStage || model.candidate) && <span>{[t(source === "componentIndex" ? "antigravity.setup.componentIndex" : "antigravity.setup.releaseManifest"), !receipt && version.version, size].filter(Boolean).join(" · ")}</span>}
      {/* Working, only not in the channel: one quiet line (the version in use keeps working). */}
      {quiet && notOfferedNote && <span className="text-subtle" data-gemini-not-offered="short">{t("antigravity.setup.notOfferedShort")}</span>}
      {toggle}
    </div>}
    {model.manifestMissing && <p>{t("antigravity.setup.manifestMissing")}</p>}
    {model.needsSource && !loading && <p className="text-muted">{t(model.sourceIssue === "signature" ? "antigravity.setup.signature" : model.sourceIssue === "withdrawn" ? "antigravity.setup.withdrawn" : "antigravity.setup.noSource")}</p>}
    {notOfferedNote && !quiet && <p className="text-muted" data-gemini-not-offered="">{t("antigravity.setup.notOffered", { version: selected ?? "—" })}</p>}
    {diagnostics.length > 0 && <div role="alert" className="space-y-1 select-text text-danger-text">{diagnostics.map((line) => <p key={line}>{line === "component_not_offered" ? messageWithCode(t, t("antigravity.setup.notOfferedMissing"), line) : line}</p>)}</div>}
    {inspect && <>
      {state === "needsApply" ? <p className="text-muted">{t("antigravity.setup.applyHelp", { host })}</p>
        : state !== "downloaded" && <p className="text-muted">{t(selectedStage ? "antigravity.setup.checkFailed" : custom ? "antigravity.setup.why" : "antigravity.setup.legacy")}</p>}
      <ul className="space-y-1">
        {deps.map((d) => <li key={d.id} data-start-setup-dep={d.id} data-dep-status={d.status} className="select-text">
          <div className="flex flex-wrap items-center gap-x-2">
            <Icon name={d.status === "ready" ? "ok" : "warning"} size="xs" className={d.status === "ready" ? "text-ok" : "text-warn-text"} />
            <span>{ANTIGRAVITY_PATH_KEYS.some((k) => k === d.id) ? t(pathLabels[d.id as keyof AntigravityPaths]) : d.id}</span>
            <span className="text-muted">{knownOr(t, "start.setup.dep", d.status, "start.setup.dep.other")}</span>
          </div>
          {d.path && <p className="font-mono text-caption text-subtle">{d.path}</p>}
          {(d.reasonCode || d.message) && <p className="text-warn-text">{[d.reasonCode, d.message].filter(Boolean).join(" · ")}</p>}
        </li>)}
      </ul>
      {op?.action === "detect" && op.state !== "failed" && missing.length > 0 && !busy && <p className="text-warn-text" role="status" data-start-setup-still-missing="">{t("start.setup.external.stillMissing", { list: missing.join(", ") })}</p>}
    </>}
    {selectedStage && noSignIn && <p className="text-muted">{t("antigravity.setup.noSignIn")}</p>}
    {signIn && <div className="text-muted">
      <p>{t(state === "verify" ? "antigravity.setup.verifyHelp" : "antigravity.setup.signInHelp", { host })}</p>
      <CommandLine text={ANTIGRAVITY_LOGIN_COMMAND} />
    </div>}
    {inProgress && <p role="status">{knownOr(t, "start.setup.step", op.step ?? "other", "start.setup.step.other")} {op.totalBytes && op.downloadedBytes !== null ? t("start.setup.install.bytes", { done: formatDownload(op.downloadedBytes, locale)!, total: formatDownload(op.totalBytes, locale)! }) : null}</p>}
    {loading && <p role="status">{t("start.setup.index.checking")}</p>}
    {custom && editing && inspect && model.allowed && <PathEditor host={host} deps={deps} platform={entry.setup?.platform} reason={reason} save={detect} cancel={() => setEditing(false)} />}
    {(installVersion || inspect || (selectedStage && open) || model.needsSource || diagnostics.length > 0 || entry.error || ["unsupported", "unmanaged", "unavailable"].includes(state) || (details && open)) && <div className="flex flex-wrap items-center gap-1.5">
      {installVersion && (!editing || !inspect) && <ReasonButton reason={reason} className={primary} data-gemini-install={installVersion} onClick={() => void runtimeSetupAction(hostId, "install", { name, version: installVersion }, choices)}>
        {t(installLabel)}
      </ReasonButton>}
      {inspect && link && <button type="button" className={small} data-start-setup-guide="" data-start-runtime-download="" onClick={() => void api.openExternal(link)}>
        <Icon name="openExternal" size="xs" />{t("antigravity.setup.guide")}
      </button>}
      {inspect && model.allowed && !editing && <>
        {custom && <ReasonButton className={small} reason={reason} data-gemini-edit="" onClick={() => setEditing(true)}>{t("antigravity.setup.paths")}</ReasonButton>}
        <ReasonButton className={small} reason={reason} data-start-setup-detect="" onClick={() => void detect()}>{t("start.setup.external.detect")}</ReasonButton>
      </>}
      {selectedStage && open && <ReasonButton className={state === "selected" ? primary : small} reason={noSignIn ? t("antigravity.setup.noSignIn") : reason} data-gemini-login="" onClick={() => void checkGeminiSignIn(hostId, selectedKey, true).then((ok) => { if (ok) onSignedIn?.(); })}>{t("antigravity.setup.signIn")}</ReasonButton>}
      {(model.needsSource || (!model.active && !receipt && diagnostics.length > 0 && model.allowed)) && <ReasonButton className={small} reason={reason} data-gemini-refresh="" onClick={() => void runtimeSetupAction(hostId, "refresh", {}, choices)}>{t("antigravity.setup.check")}</ReasonButton>}
      {(entry.error || state === "unsupported" || state === "unmanaged" || state === "unavailable" && !model.needsSource) && <ReasonButton className={small} reason={reason} onClick={() => void loadRuntimeSetup(hostId, choices)}>{t("modules.retry")}</ReasonButton>}
      {details && open && <button type="button" className={btn({ size: "sm", variant: "ghost" })} data-gemini-copy="" onClick={() => void navigator.clipboard.writeText(details).catch(() => {})}><Icon name="copy" size="xs" />{t("antigravity.setup.copy")}</button>}
    </div>}
  </div>;
}
