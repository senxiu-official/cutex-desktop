// The runtime card (owner 2026-12-09): once 开始使用's four items are done, the next conversation opened shows it once at
// the top (with 接下来可以试试's frame) — what this host uses now, what else it could add (with cutex's status for each,
// 添加 opening the same short Profile form) and where they are managed. Only 「我知道了」 closes it; 帮助 → 开始使用 shows it
// again. Without cutex runtime-setup it is not shown.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { ONBOARDING_PATHS, setupChoices, type SetupChoice } from "../../../../shared/runtimeSetup";
import { api } from "../../bridge";
import { btn } from "../../components/Button";
import { GeminiSetup } from "../../components/GeminiSetup";
import { Tag } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { profileKindLabel } from "../../lib/profileCards";
import { profileKind } from "../../lib/profileKind";
import { cachedProfileList, loadProfileList, onProfileListChange } from "../../lib/profileSnapshot";
import { EMPTY_SETUP, runtimeSetupAction, setupBusy, useRuntimeSetupStore, watchRuntimeSetup } from "../../lib/runtimeSetupStore";
import type { NewProfileStart } from "../../lib/newProfileModel";
import { useProfilePresets } from "../../lib/useProfilePresets";
import { useApp } from "../../store";
import { formatDownload, optionState, rowStatus, type OptionState } from "./setupView";
import { CHOICE_LABEL, STATUS_LABEL } from "./setupLabels";
import { dismissRuntimeCard } from "./state";

/** The account ways a host can add (API keys are always possible: not listed as an addition). */
const ADDABLE: Record<string, NewProfileStart> = { chatgpt: "chatgpt", claude: "claude", google: "antigravity", kimiAccount: "kimiAccount" };
const TONE = { checking: "neutral", ready: "ok", install: "attention", installing: "accent", external: "attention", update: "attention", unsupported: "neutral", attention: "attention" } as const;

export function RuntimeCard({ hostId }: { hostId: string }) {
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  const choices = useMemo(() => setupChoices(ONBOARDING_PATHS), []);
  const entry = useRuntimeSetupStore((s) => s.byHost[hostId] ?? EMPTY_SETUP);
  const profiles = useSyncExternalStore(onProfileListChange, () => cachedProfileList(hostId));
  useEffect(() => watchRuntimeSetup(hostId, choices), [hostId, choices]);
  useEffect(() => void loadProfileList(hostId).catch(() => {}), [hostId]);
  const presets = useProfilePresets();
  const items = profiles?.profiles ?? [];
  const now = [...new Set(items.map((p) => profileKindLabel(p, t("agent-config.profile.preset.custom"), presets)))];
  const kinds = new Set(items.map((p) => profileKind(p) as string));
  const more = choices.filter((c) => ADDABLE[c.id] && c.profileKind && !kinds.has(c.profileKind)).map((c) => {
    const state = optionState(entry.byChoice[c.id], entry.setup, entry.detected[c.component ?? ""]);
    return { choice: c, state, status: rowStatus(state) };
  }).filter((x) => x.status !== "unsupported");
  return (
    <section data-start-runtime-card="" aria-label={t("start.runtime.title")} className="pointer-events-auto mt-2 rounded-card border border-border bg-surface px-4 py-3 shadow-e2">
      <h3 className="text-ui font-semibold">{t("start.runtime.title")}</h3>
      <p className="mt-0.5 text-meta text-muted">{now.length ? t("start.runtime.now", { list: now.join(t("start.runtime.listSep")) }) : t("start.runtime.nowNone")}</p>
      {more.length > 0 && (
        <>
          <p className="mt-2 text-meta text-muted">{t("start.runtime.more")}</p>
          <ul className="mt-1 space-y-1">
            {more.map(({ choice, state, status }) => (
              <li key={choice.id} className="flex flex-wrap items-center gap-2 text-meta" data-start-runtime-more={choice.id}>
                <span className="min-w-0 flex-1 truncate text-foreground">{t(CHOICE_LABEL[choice.id])}</span>
                {entry.setup && choice.id !== "google" && (
                  <>
                    <Tag tone={TONE[status]}>{t(STATUS_LABEL[status])}</Tag>
                    <RowAction hostId={hostId} state={state} choices={choices} />
                  </>
                )}
                <button type="button" className={btn({ size: "sm" })} data-start-runtime-add={choice.id} onClick={() => openSettings("profiles", { create: true, simple: true, createKind: ADDABLE[choice.id]! })}>{t("start.runtime.add")}</button>
                {choice.id === "google" && entry.setup && <div className="basis-full"><GeminiSetup key={hostId} hostId={hostId} showStage /></div>}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="text-meta text-accent hover:underline" onClick={() => openSettings("runtime")}>{t("start.runtime.manage")}</button>
        <button type="button" className={btn({ variant: "primary", size: "sm" })} onClick={dismissRuntimeCard} data-start-runtime-ok="">{t("start.runtime.ok")}</button>
      </div>
    </section>
  );
}

/**
 * What gets an option ready, next to 添加 (owner 2026-12-09: the card may jump to installing): install the signed
 * component here, open the official download page of an external program and check again, or open the backend update.
 * Other states have nothing to do from the card (开始使用 step 2 explains them).
 */
function RowAction({ hostId, state, choices }: { hostId: string; state: OptionState; choices: readonly SetupChoice[] }) {
  const { t, locale } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  const entry = useRuntimeSetupStore((s) => s.byHost[hostId] ?? EMPTY_SETUP);
  const busy = setupBusy(entry);
  if (state.kind === "install" && state.running) return <Icon name="loading" size="xs" className="animate-spin text-accent" />;
  if (state.kind === "install" && state.version) {
    const size = formatDownload(state.version.sizeBytes, locale);
    const version = state.version.version;
    return (
      <button type="button" className={btn({ size: "sm" })} disabled={busy} data-start-runtime-install={state.component} onClick={() => void runtimeSetupAction(hostId, "install", { name: state.component, version }, choices)}>
        {size ? t("start.setup.install.button", { size }) : t("start.setup.install.buttonNoSize")}
      </button>
    );
  }
  if (state.kind === "external") {
    const link = state.dependencies.find((d) => d.instructionsUrl)?.instructionsUrl ?? null;
    const detecting = entry.pending?.action === "detect";
    return (
      <>
        {link && (
          <button type="button" className={btn({ size: "sm" })} data-start-runtime-download="" onClick={() => void api.openExternal(link)}>
            <Icon name="openExternal" size="xs" />
            {t("start.runtime.download")}
          </button>
        )}
        <button type="button" className={btn({ size: "sm" })} disabled={busy} data-start-runtime-detect="" onClick={() => void runtimeSetupAction(hostId, "detect", { name: state.component }, choices)}>
          {t(detecting ? "start.setup.external.detecting" : "start.setup.external.detect")}
        </button>
      </>
    );
  }
  if (state.kind === "update") return <button type="button" className={btn({ size: "sm" })} onClick={() => openSettings("backend")}>{t("start.runtime.update")}</button>;
  return null;
}