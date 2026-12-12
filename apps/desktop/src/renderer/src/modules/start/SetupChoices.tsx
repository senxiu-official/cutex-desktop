// 开始使用 step 2 「你想用什么？」 (owner 2026-12-09, cutex runtime-setup-v1): one list of ways to use AI. Each row says
// what this host still needs (cutex's requirement: ready / install with size / a program to install by hand / a cutex
// update / not here); the picked one opens below it with what to do — install in place (no second confirmation; the
// size is on the button), the official page and 重新检测 for an external program, why it cannot work and what to do
// instead. 继续 opens the short Profile form on that choice (a provider for API key). The word 「运行时」 is not used;
// component names and codes are in the (i) tips. Old hosts keep the three tiles (StartCard).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { isOperationRunning } from "../../../../shared/components";
import { isGeminiPreset, ONBOARDING_PATHS, setupChoices, type SetupChoice, type SetupDependency } from "../../../../shared/runtimeSetup";
import { api } from "../../bridge";
import { btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { InfoTip } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { useI18n, type MessageKey } from "../../i18n";
import type { NewProfileStart } from "../../lib/newProfileModel";
import { useProfilePresets } from "../../lib/useProfilePresets";
import { EMPTY_SETUP, runtimeSetupAction, useRuntimeSetupStore, watchRuntimeSetup } from "../../lib/runtimeSetupStore";
import { knownOr, messageWithCode } from "../../lib/unknownCode";
import { useApp } from "../../store";
import { CHOICE_HINT, CHOICE_LABEL, STATUS_LABEL } from "./setupLabels";
import { formatDownload, optionState, platformName, progressOf, rowStatus, type OptionState, type RowStatus } from "./setupView";

/** The new-Profile form's start for each choice (lib/newProfileModel choiceForStart). */
const START: Record<string, NewProfileStart> = { chatgpt: "chatgpt", claude: "claude", google: "antigravity", kimiAccount: "kimiAccount", apiKey: "apiKey", custom: "custom", dsh: "apiKey" };
/** Relay presets cutex already ships, named only as examples (owner 2026-12-09: no gateway is recommended). */
const RELAY_EXAMPLES = ["openrouter"];

const TONE: Record<RowStatus, "ok" | "attention" | "neutral" | "danger" | "accent"> = {
  checking: "neutral", ready: "ok", install: "attention", installing: "accent", external: "attention", update: "attention", unsupported: "neutral", attention: "attention",
};

const ROW = "flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors";

export function SetupChoices({ hostId }: { hostId: string }) {
  const { t, locale } = useI18n();
  const choices = useMemo(() => setupChoices(ONBOARDING_PATHS), []);
  const entry = useRuntimeSetupStore((s) => s.byHost[hostId] ?? EMPTY_SETUP);
  const [picked, setPicked] = useState<SetupChoice["id"]>("chatgpt");
  useEffect(() => watchRuntimeSetup(hostId, choices), [hostId, choices]);
  const choice = choices.find((c) => c.id === picked) ?? choices[0]!;
  const stateOf = (c: SetupChoice): OptionState | null => (c.profileKind ? optionState(entry.byChoice[c.id], entry.setup, c.component ? entry.detected[c.component] : undefined) : null);
  return (
    <div data-start-setup="" className="mt-1">
      <p className="text-meta text-muted">{t("start.setup.lead")}</p>
      {entry.error && !entry.setup && <p className="mt-1 text-meta text-danger">{t("start.setup.failed", { error: entry.error })}</p>}
      <div className="mt-2 space-y-1.5" role="radiogroup" aria-label={t("start.setup.listLabel")}>
        {choices.map((c) => {
          const state = stateOf(c);
          // No runtime-setup route on this host after all: no status words (继续 still works).
          const status = state && entry.setup !== null ? rowStatus(state) : null;
          const on = c.id === choice.id;
          const size = state?.kind === "install" ? formatDownload(state.version?.sizeBytes ?? null, locale) : null;
          return (
            <div key={c.id} className={`rounded-lg ${on ? "bg-accent/5 ring-1 ring-accent" : ""}`}>
              <button type="button" role="radio" aria-checked={on} data-start-setup-choice={c.id} data-status={status ?? ""} onClick={() => setPicked(c.id)} className={`${ROW} ${on ? "border-transparent" : "border-border bg-background hover:bg-hover"}`}>
                <span aria-hidden className={`mt-1 size-3 shrink-0 rounded-full border-2 ${on ? "border-accent bg-accent" : "border-border"}`} />
                <span className="min-w-0 flex-1">
                  <b className="block text-ui font-semibold text-foreground">{t(CHOICE_LABEL[c.id])}</b>
                  <span className="block text-meta text-muted">{t(CHOICE_HINT[c.id])}</span>
                </span>
                {status && (
                  <Tag tone={TONE[status]} data-start-setup-status={status}>
                    {status === "install" && size ? t("start.setup.status.installSize", { size }) : t(STATUS_LABEL[status])}
                  </Tag>
                )}
              </button>
              {on && (
                <div className="px-3 pt-1 pb-2.5" data-start-setup-detail={c.id}>
                  {c.id === "other" ? <OtherProvider onCustom={() => setPicked("custom")} /> : <ChoiceDetail hostId={hostId} choice={c} state={state!} choices={choices} />}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Code({ code }: { code: string }) {
  const { t } = useI18n();
  return <span className="font-mono text-caption text-subtle">{t("start.setup.code", { code })}</span>;
}

function ChoiceDetail({ hostId, choice, state, choices }: { hostId: string; choice: SetupChoice; state: OptionState; choices: readonly SetupChoice[] }) {
  const { t, locale } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  const entry = useRuntimeSetupStore((s) => s.byHost[hostId] ?? EMPTY_SETUP);
  const presets = useProfilePresets();
  const [preset, setPreset] = useState<string | null>(null);
  const req = entry.byChoice[choice.id];
  const platform = platformName(entry.setup?.platform ?? null);
  const refusal = entry.refusal && (entry.refusal.name === (choice.component ?? "") || entry.refusal.action === "refresh") ? entry.refusal : null;
  const busy = !!entry.pending;
  const last = entry.setup?.operation;
  const failed = last && last.name === choice.component && last.state === "failed" ? last : null;
  const key = choice.id === "apiKey";
  // API-key presets cutex lists for new users (Gemini ones only while Gemini is on).
  const providers = useMemo(() => {
    if (!key) return [];
    const ids = new Set((entry.setup?.requirements ?? []).filter((r) => r.profileKind === "apiKey" && r.presetId && r.status !== "unsupported").map((r) => r.presetId!));
    return presets.filter((p) => (ids.size ? ids.has(p.id) : true) && p.baseUrl && !(isGeminiPreset(p.id) && !ONBOARDING_PATHS.gemini));
  }, [key, entry.setup, presets]);
  const canCreate = state.kind === "checking" ? true : state.kind !== "unsupported" && (req?.canCreateProfile ?? true);
  const go = () => openSettings("profiles", { create: true, simple: true, createKind: START[choice.id] ?? "apiKey", ...(key && preset ? { createPreset: preset } : {}) });
  const action = (kind: "install" | "detect" | "refresh", body: { name?: string; version?: string } = {}) => void runtimeSetupAction(hostId, kind, body, choices);

  let body: ReactNode = null;
  switch (state.kind) {
    case "checking":
      body = <p className="text-meta text-subtle" role="status">{t("start.setup.status.checking")}</p>;
      break;
    case "ready":
      body = <p className="text-meta text-muted">{t(key || choice.id === "custom" ? "start.setup.readyKey" : "start.setup.ready")}</p>;
      break;
    case "index":
      body = isOperationRunning(entry.setup?.indexOperation ?? null) || entry.pending?.action === "refresh" || state.code === "component_index_not_checked" && !refusal ? (
        <p className="text-meta text-subtle" role="status">{t("start.setup.index.checking")}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-meta">
          <span className="text-danger">{t("start.setup.index.failed")}</span>
          <button type="button" className={btn({ size: "sm" })} disabled={busy} onClick={() => action("refresh")}>{t("start.setup.index.retry")}</button>
          <Code code={refusal?.error.code ?? state.code} />
        </div>
      );
      break;
    case "install": {
      const name = componentLabel(t, state.component);
      const size = formatDownload(state.version?.sizeBytes ?? null, locale);
      const op = state.running;
      const progress = progressOf(op);
      body = (
        <div className="space-y-1.5 text-meta" data-start-setup-install={state.component}>
          {!state.version && !op ? (
            <p className="text-muted">{t("start.setup.install.none", { name })}</p>
          ) : (
            <p className="text-muted">
              {state.version ? t(size ? "start.setup.install.what" : "start.setup.install.whatNoSize", { name, version: state.version.version, size: size ?? "" }) : null}
              <InfoTip>{`${state.component}${state.version?.signatureStatus ? ` · ${state.version.signatureStatus}` : ""}`}</InfoTip>
            </p>
          )}
          {op ? (
            <div role="status" data-start-setup-progress="">
              <div className="flex items-center gap-2">
                <Icon name="loading" size="xs" className="animate-spin text-accent" />
                <span>{knownOr(t, "start.setup.step", op.step ?? "other", "start.setup.step.other")}</span>
                {progress !== null && <span className="text-subtle tabular-nums">{t("start.setup.install.bytes", { done: formatDownload(op.downloadedBytes, locale)!, total: formatDownload(op.totalBytes, locale)! })}</span>}
              </div>
              {progress !== null && (
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-border">
                  <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${progress * 100}%` }} />
                </div>
              )}
              <p className="mt-0.5 text-subtle">{t("start.setup.install.leave")}</p>
            </div>
          ) : (
            state.version && (
              <button type="button" className={btn({ variant: "primary", size: "sm" })} disabled={busy} data-start-setup-install-button="" onClick={() => action("install", { name: state.component, version: state.version!.version })}>
                {busy && entry.pending?.action === "install" && <Icon name="loading" size="xs" className="animate-spin" />}
                {size ? t("start.setup.install.button", { size }) : t("start.setup.install.buttonNoSize")}
              </button>
            )
          )}
          {state.external.length > 0 && <External hostId={hostId} component={state.component} dependencies={state.external} platform={platform} choices={choices} />}
        </div>
      );
      break;
    }
    case "external":
      body = <External hostId={hostId} component={state.component} dependencies={state.dependencies} platform={platform} choices={choices} />;
      break;
    case "update":
      body = (
        <div className="flex flex-wrap items-center gap-2 text-meta">
          <span className="text-muted">{t("start.setup.update.what", { name: componentLabel(t, state.component) })}</span>
          <button type="button" className={btn({ size: "sm" })} onClick={() => openSettings("backend")}>{t("start.setup.update.button")}</button>
          <Code code={state.code} />
        </div>
      );
      break;
    case "unsupported":
      body = (
        <p className="text-meta text-muted">
          {platform ? t("start.setup.unsupported.what", { platform }) : t("start.setup.unsupported.whatNoPlatform")} <Code code={state.code} />
        </p>
      );
      break;
    case "unmanaged":
      body = <p className="text-meta text-muted">{t("start.setup.unmanaged")} <Code code="unmanaged_install" /></p>;
      break;
    case "unknown":
      body = <p className="text-meta text-muted">{t("start.setup.unknown")} <Code code={[state.status, ...state.codes].join(", ")} /></p>;
      break;
  }
  if (entry.setup === null) body = null;

  return (
    <div className="space-y-2">
      {body}
      {/* The last install / detect of this component ended in a failure: its words and code (the button above retries). */}
      {failed && !refusal && (
        <p className="text-meta text-danger" role="alert" data-start-setup-failed={failed.errorCode ?? ""}>
          {t("start.setup.failed", { error: messageWithCode(t, failed.error, failed.errorCode ?? "failed") })}
        </p>
      )}
      {refusal && refusal.action !== "refresh" && (
        <p className="text-meta text-danger" role="alert" data-start-setup-refusal={refusal.error.code}>
          {t("start.setup.failed", { error: messageWithCode(t, refusal.error.message, refusal.error.code) })}
        </p>
      )}
      {key && providers.length > 0 && (
        <div>
          <p className="text-meta text-muted">{t("start.setup.providers")}</p>
          <div className="mt-1 flex flex-wrap gap-1" role="radiogroup" aria-label={t("start.setup.providers")}>
            {providers.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} data-start-setup-preset={p.id} onClick={() => setPreset(preset === p.id ? null : p.id)} className={`rounded-chip border px-2 py-0.5 text-meta ${preset === p.id ? "border-accent bg-accent/10 text-foreground" : "border-border text-muted hover:bg-hover"}`}>
                {p.label}
              </button>
            ))}
          </div>
          {!preset && <p className="mt-0.5 text-caption text-subtle">{t("start.setup.providersLater")}</p>}
        </div>
      )}
      {state.kind !== "ready" && state.kind !== "checking" && state.kind !== "unsupported" && canCreate && <p className="text-meta text-subtle">{t("start.setup.canCreate")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <ReasonButton reason={canCreate ? null : t("start.setup.continueReason")} className={`${btn({ variant: "primary" })} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`} data-start-setup-continue={choice.id} onClick={go}>
          {t("start.setup.continue")}
        </ReasonButton>
        <span className="text-meta text-subtle">{t("start.profile.waiting")}</span>
      </div>
    </div>
  );
}

/** An external program: official page → install on this host → 重新检测 (cutex detects; nothing is downloaded here). */
function External({ hostId, component, dependencies, platform, choices }: { hostId: string; component: string; dependencies: readonly SetupDependency[]; platform: string | null; choices: readonly SetupChoice[] }) {
  const { t } = useI18n();
  const entry = useRuntimeSetupStore((s) => s.byHost[hostId] ?? EMPTY_SETUP);
  const detecting = entry.pending?.action === "detect" || (entry.setup?.operation?.action === "detect" && isOperationRunning(entry.setup.operation));
  const link = dependencies.find((d) => d.instructionsUrl)?.instructionsUrl ?? null;
  // 重新检测 ran and some program is still not found: say so (else the rows look the same as before).
  const missing = entry.detected[component] && !detecting ? dependencies.filter((d) => d.status !== "ready").map((d) => d.id) : [];
  return (
    <div className="space-y-1.5 text-meta" data-start-setup-external={component}>
      <p className="text-muted">{t("start.setup.external.what")}</p>
      <ul className="space-y-0.5">
        {dependencies.map((d) => (
          <li key={d.id} className="flex items-center gap-2" data-start-setup-dep={d.id} data-dep-status={d.status}>
            <Icon name={d.status === "ready" ? "ok" : "warning"} size="xs" className={d.status === "ready" ? "text-ok" : "text-warn-text"} />
            <span className="font-mono">{d.id}</span>
            <span className="text-subtle">{knownOr(t, "start.setup.dep", d.status, "start.setup.dep.other")}</span>
            {d.reasonCode && <Code code={d.reasonCode} />}
          </li>
        ))}
      </ul>
      <ol className="list-decimal space-y-1 pl-5 text-muted">
        <li>
          {link ? (
            <button type="button" className={`${btn({ size: "sm" })} align-middle`} onClick={() => void api.openExternal(link)} data-start-setup-guide="">
              <Icon name="openExternal" size="xs" />
              {t("start.setup.external.step1")}
            </button>
          ) : (
            <>{t("start.setup.external.step1")} · <span className="text-subtle">{t("start.setup.external.noLink")}</span></>
          )}
        </li>
        <li>{platform ? t("start.setup.external.step2", { platform }) : t("start.setup.external.step2NoPlatform")}</li>
        <li>
          {t("start.setup.external.step3")}{" "}
          <button type="button" className={`${btn({ size: "sm" })} align-middle`} disabled={detecting} data-start-setup-detect="" onClick={() => void runtimeSetupAction(hostId, "detect", { name: component }, choices)}>
            {detecting && <Icon name="loading" size="xs" className="animate-spin" />}
            {t(detecting ? "start.setup.external.detecting" : "start.setup.external.detect")}
          </button>
        </li>
      </ol>
      {missing.length > 0 && <p className="text-warn-text" role="status" data-start-setup-still-missing="">{t("start.setup.external.stillMissing", { list: missing.join(", ") })}</p>}
    </div>
  );
}

/** 「我的服务商不在上面」: why first, then what to do, in plain words (owner 2026-12-09). */
function OtherProvider({ onCustom }: { onCustom(): void }) {
  const { t } = useI18n();
  const presets = useProfilePresets();
  const examples = presets.filter((p) => RELAY_EXAMPLES.includes(p.id)).map((p) => p.label);
  return (
    <div className="space-y-2 text-meta" data-start-setup-other="">
      <section>
        <h4 className="font-semibold text-foreground">{t("start.setup.other.why")}</h4>
        <p className="text-muted">{t("start.setup.other.whyText")}</p>
      </section>
      <section>
        <h4 className="font-semibold text-foreground">{t("start.setup.other.how")}</h4>
        <ol className="list-decimal space-y-0.5 pl-5 text-muted">
          <li>{t("start.setup.other.how1")}</li>
          <li>{examples.length ? t("start.setup.other.how2", { examples: examples.join(t("start.runtime.listSep")) }) : t("start.setup.other.how2None")}</li>
          <li>{t("start.setup.other.how3")}</li>
        </ol>
      </section>
      <button type="button" className={btn({ size: "sm" })} onClick={onCustom} data-start-setup-use-custom="">{t("start.setup.other.useCustom")}</button>
    </div>
  );
}

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** A component in words for a new user (「Claude 支持」); its raw name stays in the tip. */
function componentLabel(t: T, name: string): string {
  return knownOr(t, "start.setup.component", name, "start.setup.component.other");
}
