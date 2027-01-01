// 开始使用 step 2 「你想用什么？」 (owner 2026-12-09, cutex runtime-setup-v1): one list of ways to use AI. Each row says
// what this host still needs (cutex's requirement: ready / install with size / a program to install by hand / a cutex
// update / not here); the picked one opens below it with what to do — install in place (no second confirmation; the
// size is on the button), the official page and 重新检测 for an external program, why it cannot work and what to do
// instead. A component installed from here can be uninstalled again while nothing uses it (SetupUninstall, on hosts with
// runtime-setup-uninstall-v1). 继续 opens the short Profile form on that choice (a provider for API key). The word 「运行时」 is not used;
// component names and codes are in the (i) tips. Old hosts keep the three tiles (StartCard).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { isOperationRunning } from "../../../../shared/components";
import { isGeminiPreset, ONBOARDING_PATHS, RUNTIME_SETUP_UNINSTALL_FEATURE, setupChoices, type SetupChoice } from "../../../../shared/runtimeSetup";
import { btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { InfoTip } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { ChoiceCard, ChoiceGroup } from "../../components/ChoiceCard";
import { useI18n, type MessageKey } from "../../i18n";
import type { NewProfileStart } from "../../lib/newProfileModel";
import { useProfilePresets } from "../../lib/useProfilePresets";
import { EMPTY_SETUP, runtimeSetupAction, useRuntimeSetupStore, watchRuntimeSetup } from "../../lib/runtimeSetupStore";
import { knownOr, messageWithCode } from "../../lib/unknownCode";
import { featuresOf, useApp } from "../../store";
import { installReceipt } from "../../lib/setupInstallReceipts";
import { SetupUninstall } from "./SetupUninstall";
import { geminiSetup } from "../../lib/geminiSetup";
import { GeminiSetup, GeminiStage } from "../../components/GeminiSetup";
import { SetupDependencies } from "../../components/SetupDependencies";
import { platformName } from "../../lib/runtimePlatform";
import { CHOICE_HINT, CHOICE_LABEL, STATUS_LABEL } from "./setupLabels";
import { formatDownload, optionState, progressOf, rowStatus, uninstallEnded, uninstallOffer, type OptionState, type RowStatus } from "./setupView";

/** The new-Profile form's start for each choice (lib/newProfileModel choiceForStart). */
const START: Record<string, NewProfileStart> = { chatgpt: "chatgpt", claude: "claude", google: "antigravity", kimiAccount: "kimiAccount", apiKey: "apiKey", custom: "custom", dsh: "apiKey" };
/** Relay presets cutex already ships, named only as examples (owner 2026-12-09: no gateway is recommended). */
const RELAY_EXAMPLES = ["openrouter"];

const TONE: Record<RowStatus, "ok" | "attention" | "neutral" | "danger" | "accent"> = {
  checking: "neutral", ready: "ok", install: "attention", installing: "accent", external: "attention", update: "attention", unsupported: "neutral", attention: "attention",
};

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
      <ChoiceGroup label={t("start.setup.listLabel")} className="mt-2 flex flex-col gap-1.5">
        {choices.map((c) => {
          const state = stateOf(c);
          // No runtime-setup route on this host after all: no status words (继续 still works).
          const status = state && entry.setup !== null ? rowStatus(state) : null;
          const pendingPaths = c.id === "google" && geminiSetup(entry).state === "needsApply";
          const on = c.id === choice.id;
          const size = state?.kind === "install" ? formatDownload(state.version?.sizeBytes ?? null, locale) : null;
          return (
            <ChoiceCard key={c.id} checked={on} data-start-setup-choice={c.id} data-status={pendingPaths ? "needsApply" : status ?? ""} onClick={() => setPicked(c.id)} label={t(CHOICE_LABEL[c.id])} hint={t(CHOICE_HINT[c.id])}
              trailing={c.id === "google" && entry.setup ? <GeminiStage hostId={hostId} /> : status && (
                <Tag tone={TONE[status]} data-start-setup-status={status}>
                  {status === "install" && size ? t("start.setup.status.installSize", { size }) : t(STATUS_LABEL[status])}
                </Tag>
              )}
              detail={on && (
                <div data-start-setup-detail={c.id}>
                  {c.id === "other" ? <OtherProvider onCustom={() => setPicked("custom")} /> : <ChoiceDetail hostId={hostId} choice={c} state={state!} choices={choices} />}
                </div>
              )} />
          );
        })}
      </ChoiceGroup>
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
  // An uninstall's failure and refusal are said by SetupUninstall, in its own words.
  const failed = last && last.name === choice.component && last.state === "failed" && last.action !== "uninstall" ? last : null;
  const uninstallOn = useApp((s) => featuresOf(s, hostId).has(RUNTIME_SETUP_UNINSTALL_FEATURE));
  const offer = uninstallOn ? uninstallOffer(entry.setup, choice.component, installReceipt(hostId, choice.component ?? "")) : null;
  const uninstallRefusal = refusal?.action === "uninstall" ? refusal.error : null;
  // Only this desktop's own uninstall, in this run (another desktop's or an old outcome is not news here).
  const lastUninstall = uninstallOn ? uninstallEnded(entry.setup, choice.component) : null;
  const ended = lastUninstall?.id && entry.uninstalls?.includes(lastUninstall.id) ? lastUninstall : null;
  const key = choice.id === "apiKey";
  // API-key presets cutex lists for new users (Gemini ones only while Gemini is on).
  const providers = useMemo(() => {
    if (!key) return [];
    const ids = new Set((entry.setup?.requirements ?? []).filter((r) => r.profileKind === "apiKey" && r.presetId && r.status !== "unsupported").map((r) => r.presetId!));
    return presets.filter((p) => (ids.size ? ids.has(p.id) : true) && p.baseUrl && !(isGeminiPreset(p.id) && !ONBOARDING_PATHS.gemini));
  }, [key, entry.setup, presets]);
  const google = choice.id === "google" && entry.setup !== null;
  const canCreate = google ? (req?.canCreateProfile ?? true) : state.kind === "checking" ? true : state.kind !== "unsupported" && (req?.canCreateProfile ?? true);
  const go = () => openSettings("profiles", { create: true, simple: true, createKind: START[choice.id] ?? "apiKey", ...(key && preset ? { createPreset: preset } : {}) });
  const action = (kind: "install" | "uninstall" | "detect" | "refresh", body: { name?: string; version?: string } = {}) => void runtimeSetupAction(hostId, kind, body, choices);

  let body: ReactNode = null;
  if (google) body = <GeminiSetup key={hostId} hostId={hostId} />;
  else switch (state.kind) {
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
          {state.external.length > 0 && <SetupDependencies hostId={hostId} component={state.component} dependencies={state.external} platform={platform} choices={choices} />}
        </div>
      );
      break;
    }
    case "external":
      body = <SetupDependencies hostId={hostId} component={state.component} dependencies={state.dependencies} platform={platform} choices={choices} />;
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
  const uninstall = (offer || uninstallRefusal || ended) && (
    <SetupUninstall hostId={hostId} offer={offer} name={componentLabel(t, choice.component ?? "")} refusal={uninstallRefusal} ended={ended}
      busy={busy} onUninstall={() => offer && action("uninstall", { name: offer.component, version: offer.version })} />
  );
  // Once it is uninstalled, what just happened comes before the install button.
  const uninstallFirst = !!ended && !offer;

  return (
    <div className="space-y-2">
      {uninstallFirst && uninstall}
      {body}
      {/* The last install / detect of this component ended in a failure: its words and code (the button above retries). */}
      {!google && failed && !refusal && (
        <p className="text-meta text-danger" role="alert" data-start-setup-failed={failed.errorCode ?? ""}>
          {t("start.setup.failed", { error: messageWithCode(t, failed.error, failed.errorCode ?? "failed") })}
        </p>
      )}
      {!uninstallFirst && uninstall}
      {!google && refusal && refusal.action !== "refresh" && refusal.action !== "uninstall" && (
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
      {(google ? entry.setup && geminiSetup(entry).showCreateHint : state.kind !== "ready" && state.kind !== "checking" && state.kind !== "unsupported") && canCreate && <p className="text-meta text-subtle">{t(google ? "antigravity.setup.create" : "start.setup.canCreate")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <ReasonButton reason={canCreate ? null : t(google ? "antigravity.setup.blocked" : "start.setup.continueReason")} className={`${btn({ variant: "primary" })} aria-disabled:cursor-not-allowed`} data-start-setup-continue={choice.id} onClick={go}>
          {t("start.setup.continue")}
        </ReasonButton>
        <span className="text-meta text-subtle">{t("start.profile.waiting")}</span>
      </div>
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
