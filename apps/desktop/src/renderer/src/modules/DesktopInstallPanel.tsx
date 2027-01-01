import { useCallback, useState, useSyncExternalStore } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { DESKTOP_CHOICES, type DesktopInstallPreset } from "../../../shared/desktopInstall";
import { bridge } from "../bridge";
import { ChoiceCard, ChoiceGroup } from "../components/ChoiceCard";
import { ListPager } from "../components/ListPager";
import { ReasonButton } from "../components/ReasonButton";
import { Button, TextInput } from "../components/settings/Form";
import { useI18n } from "../i18n";
import { usePagedList } from "../lib/listPages";
import { useOwnerWindow } from "../lib/ownerContext";
import { useApp } from "../store";
import { appModules, hostInput } from "./app";
import { DESKTOP_RECEIPT, applyDesktopPlan, desktopPlan, installSize, receiptFrom, undoDesktopPlan, type DesktopActions, type DesktopReceipt } from "./desktopInstall";
import { packRuntime, settlePackView, usePackRuntime } from "./packs";
import { useModuleStatuses } from "./react";

const listeners = new Set<() => void>();
const presetKeys = { slim: "modules.setup.slim", standard: "modules.setup.standard", custom: "modules.setup.custom" } as const;
const hintKeys = { slim: "modules.setup.slimHint", standard: "modules.setup.standardHint", custom: "modules.setup.customHint" } as const;
const blockKeys = {
  host: "modules.setup.block.host", managed: "modules.setup.block.managed", dependency: "modules.setup.block.dependency",
  unlisted: "modules.setup.block.unlisted", incompatible: "modules.setup.block.incompatible",
} as const;
const sourceKeys = {
  bundled: "modules.setup.source.bundled", installed: "modules.setup.source.installed",
  online: "modules.setup.source.online", offline: "modules.setup.source.offline",
} as const;
const resultKeys = {
  pending: "modules.setup.result.pending", enabled: "modules.setup.result.enabled", kept: "modules.setup.result.kept",
  failed: "modules.setup.result.failed", skipped: "modules.setup.result.skipped", restored: "modules.setup.result.restored", retained: "modules.setup.result.retained",
} as const;
let working = false;
function changed() { for (const listener of listeners) listener(); }
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function readReceipt() {
  try { return localStorage.getItem(DESKTOP_RECEIPT); } catch { return null; }
}

export function DesktopInstallPanel({ settings = false, firstChat = false }: { settings?: boolean; firstChat?: boolean }) {
  const owner = useOwnerWindow();
  const subscribeReceipt = useCallback((listener: () => void) => {
    const unsubscribe = subscribe(listener);
    const onStorage = (event: StorageEvent) => { if (event.key === DESKTOP_RECEIPT || event.key === null) listener(); };
    owner.addEventListener("storage", onStorage);
    return () => { unsubscribe(); owner.removeEventListener("storage", onStorage); };
  }, [owner]);
  const receipt = receiptFrom(useSyncExternalStore(subscribeReceipt, readReceipt, () => null));
  if (!receipt || (firstChat && receipt.state === "existing") || !bridge.modulePacks?.installMissing) return null;
  return <InstallChoices receipt={receipt} settings={settings} />;
}

function InstallChoices({ receipt, settings }: { receipt: DesktopReceipt; settings: boolean }) {
  const { t, locale } = useI18n();
  const [preset, setPreset] = useState<DesktopInstallPreset>("standard");
  const [custom, setCustom] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const busy = useSyncExternalStore(subscribe, () => working, () => false);
  const openSettings = useApp(state => state.openSettings);
  const hosts = useApp(state => state.hosts);
  const features = useApp(state => state.features);
  const featuresKnown = useApp(state => state.featuresKnown);
  const focus = hostInput({ hosts, features, featuresKnown });
  const label = hosts?.hosts.find(item => item.id === focus.id)?.label ?? focus.id;
  const host = appModules();
  const runtime = usePackRuntime();
  useModuleStatuses();
  const api = bridge.modulePacks!;
  const title = (id: string) => {
    if (id === "codex-config") return t("modules.setup.modelConfig");
    const module = host.modules.find(def => def.id === id);
    if (module) return module.displayName ?? t(module.titleKey);
    const pack = runtime.view?.index?.packs.find(item => item.id === id);
    return pack?.title?.[locale] ?? pack?.title?.en ?? (id === "baidu-pan" ? t("baidu-pan.title") : id === "nci" ? t("nci.title") : id);
  };
  const names = (ids: readonly string[]) => ids.map(title).join(locale.startsWith("zh") ? "、" : ", ");
  const waiting = busy || !runtime.view || runtime.view.checking || !!runtime.view.operation;
  const reason = waiting ? t("modules.setup.wait") : null;
  const run = async (action: (actions: DesktopActions) => Promise<void>) => {
    if (working) return;
    working = true;
    setError(false);
    changed();
    try {
      await action({ storage: localStorage, host, runtime: packRuntime, api, settle: settlePackView, changed });
    } catch { setError(true); }
    finally { working = false; changed(); }
  };
  const choosing = receipt.state === "new" || receipt.state === "undone";
  const standard = desktopPlan("standard", [], host, focus, runtime);
  const standardCount = standard.items.filter(item => !item.block).length;
  const plan = preset === "standard" ? standard : desktopPlan(preset, custom, host, focus, runtime);
  const available = plan.items.filter(item => !item.block);
  const unavailable = (preset === "standard" || plan.items.length > 0) && !available.length;
  const applyReason = plan.waitingForHost ? t("modules.waitingHost") : reason || (unavailable ? t("modules.setup.unavailable") : null);
  const list = usePagedList(DESKTOP_CHOICES.filter(id => !host.modules.find(def => def.id === id)?.required), {
    id: "desktop-install", text: id => [title(id), id],
  });
  const incomplete = receipt.state === "applying" || receipt.state === "undoing";
  const failed = receipt.entries.filter(entry => entry.result === "failed" || entry.result === "skipped");
  const retained = receipt.entries.filter(entry => entry.result === "retained");
  const automatic = plan.items.filter(item => !plan.requested.includes(item.id));
  const manage = !settings && <Button onClick={() => openSettings("modules")}>{t("modules.title")}</Button>;
  const review = receipt.state === "existing" || (settings && choosing);
  return (
    <div className="my-2 min-w-0 rounded-lg border border-border p-3 text-meta text-muted" data-desktop-install={receipt.state}>
      {review ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{t(receipt.state === "existing" ? "modules.setup.existing" : receipt.state === "undone" ? "modules.setup.undone" : "modules.setup.pending")}</span>
          {manage}
        </div>
      ) : choosing ? (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <strong className="font-medium text-foreground">{t("modules.setup.title")}</strong>
            <span className="min-w-0 truncate">{t("modules.setup.host", { host: label })}</span>
          </div>
          <ChoiceGroup label={t("modules.setup.title")} className="mt-2 grid grid-cols-3 gap-1.5">
            {(["slim", "standard", "custom"] as const).map(mode => (
              <ChoiceCard key={mode} data-desktop-preset={mode} checked={preset === mode} label={t(presetKeys[mode])}
                hint={mode === "standard" && standard.waitingForHost ? t("modules.missing.waiting") : t(hintKeys[mode], { count: standardCount })}
                onClick={() => setPreset(mode)} />
            ))}
          </ChoiceGroup>
          {preset === "custom" && (
            <div className="mt-2">
              <div role="search" aria-label={t("modules.list.search")}>
                <TextInput search width="w-full" value={list.query} onChange={list.setQuery} label={t("modules.list.search")} placeholder={t("modules.list.search")} />
              </div>
              <div key={list.view} className="my-1 grid max-h-44 grid-cols-2 gap-1 overflow-auto">
                {list.rows.map(id => {
                  const item = desktopPlan("custom", [id], host, focus, runtime).items.find(choice => choice.id === id)!;
                  const checked = custom.includes(id);
                  const dependency = automatic.find(choice => choice.id === id);
                  const why = checked ? null : dependency ? t("modules.setup.needed", { names: names(dependency.requiredBy) })
                    : item.block ? t(blockKeys[item.block]) : null;
                  return (
                    <ReasonButton key={id} type="button" role="checkbox" aria-checked={checked || !!dependency} reason={why}
                      className="flex min-w-0 items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-hover aria-disabled:opacity-60"
                      data-desktop-choice={id} onClick={() => setCustom(checked ? custom.filter(value => value !== id) : [...custom, id])}>
                      <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center rounded border border-border text-accent">{(checked || dependency) && <Icon name="checked" size="xs" />}</span>
                      <span className="min-w-0 truncate">{title(id)}</span>
                    </ReasonButton>
                  );
                })}
              </div>
              <ListPager list={list} />
              <div className="mt-1 flex flex-wrap gap-2">
                <Button reason={reason} onClick={() => void run(async actions => actions.settle(await api.check()))}>{t("modules.pack.check")}</Button>
                {api.checkOffline && <Button reason={reason} onClick={() => void run(async actions => actions.settle(await api.checkOffline!()))}>{t("modules.setup.offline")}</Button>}
              </div>
              {runtime.view?.check && <p className="mt-1 text-warn-text">
                {runtime.view.check.olderIndex ? t("modules.setup.olderIndex", runtime.view.check.olderIndex)
                  : t(runtime.view.check.error === "offline_index_invalid" ? "modules.setup.badOffline" : "modules.setup.noIndex")}
              </p>}
              {runtime.view?.index?.offline && <p className="mt-1">{t("modules.setup.offlineReady", { count: runtime.view.index.packs.length })}</p>}
            </div>
          )}
          <p className="mt-2">{t("modules.setup.core")}</p>
          {!!available.length && <p className="mt-1 break-words">{t("modules.setup.selected", { count: available.length, names: names(available.map(item => item.id)) })}</p>}
          {automatic.map(item => <p key={item.id}>{t("modules.setup.required", { module: title(item.id), names: names(item.requiredBy) })}</p>)}
          {plan.items.filter(item => item.block).map(item => <p key={item.id} className="text-warn-text">{title(item.id)} · {t(blockKeys[item.block!])}</p>)}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button primary wrap data-desktop-apply="" reason={applyReason}
              onClick={() => void run(actions => applyDesktopPlan(actions, plan, focus.id))}>
              {/* The tiers choose which functions are on (owner 2026-12-26): a size only when something is fetched or unpacked. */}
              {plan.waitingForHost ? t("modules.missing.waiting") :
                plan.bytes ? t("modules.setup.apply", { size: installSize(plan.bytes) }) : t("modules.setup.applyLocal")}
            </Button>
            <span>{plan.expanded ? t("modules.setup.space", { size: installSize(plan.expanded) }) : t("modules.setup.undoable")}</span>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <strong className="font-medium text-foreground">{incomplete ? t(busy ? "modules.setup.working" : "modules.setup.interrupted") :
              t("modules.setup.done", { preset: t(presetKeys[receipt.preset!]), count: receipt.entries.filter(item => item.result === "enabled").length })}</strong>
            <Button data-desktop-undo="" reason={reason} onClick={() => void run(undoDesktopPlan)}>{t("modules.setup.undo")}</Button>
            {manage}
          </div>
          {!!failed.length && <p className="mt-1 text-warn-text">{t("modules.setup.failed", { names: names(failed.map(entry => entry.id)) })}</p>}
          {settings && !!receipt.entries.length && <details className="mt-1">
            <summary className="cursor-pointer">{t("modules.setup.receipt")}</summary>
            {receipt.entries.map(entry => <p key={entry.id}>{title(entry.id)} · {t(sourceKeys[entry.source])} {entry.version} · {t(resultKeys[entry.result])}</p>)}
          </details>}
        </>
      )}
      {receipt.state === "undone" && !settings && <p className="mt-1 text-ok-text">{t("modules.setup.undone")}</p>}
      {!!retained.length && <p className="mt-1">{t("modules.setup.retained", { names: names(retained.map(entry => entry.id)) })}</p>}
      {error && <p role="alert" className="mt-1 text-danger-text">{t("modules.setup.error")}</p>}
    </div>
  );
}
