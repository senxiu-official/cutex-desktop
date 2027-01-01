// Settings → 模块, signed module packs (docs/desktop-modules.md §23.9): the index status line, each
// module's tags (ModuleTags, modules/moduleTags.ts), Download / Update / Remove / other versions, and the
// install progress + error in the same shape as 主机后端更新 (step rows, red error + 重试).
import { useEffect, useSyncExternalStore } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../i18n";
import { bridge } from "../../bridge";
import { confirmDialog, openMenuFrom } from "../../lib/contextMenu";
import { Button, ListRow, ScopeChip, SettingsGroup } from "../../components/settings/Form";
import { applyPackView, packRuntime, usePackRuntime, type PackRow } from "../packs";
import { installSize } from "../desktopInstall";
import { deferWithUndo } from "../../lib/undoToast";
import type { ModuleFacts } from "../moduleTags";
import { useSlot } from "../react";
import { moduleSettingsRoute } from "../moduleSettingsRoute";
import { useApp } from "../../store";
import type { ModulePacksView, PackStep } from "../../../../shared/modulePacks";

const STEPS: PackStep[] = ["download", "verify", "unpack"];

function Tag({ children, tone = "muted", title }: { children: React.ReactNode; tone?: "muted" | "ok" | "warn" | "danger" | "accent"; title?: string }) {
  const color = tone === "ok" ? "bg-ok/15 text-ok-text" : tone === "warn" ? "bg-warn/15 text-warn-text" : tone === "danger" ? "bg-danger/12 text-danger" : tone === "accent" ? "bg-accent/12 text-accent" : "bg-surface-2 text-muted";
  return (
    <span className={`shrink-0 truncate rounded px-1.5 py-0.5 text-caption/[inherit] ${color}`} title={title}>
      {children}
    </span>
  );
}

async function run(call: () => Promise<ModulePacksView> | undefined): Promise<void> {
  try {
    const view = await call();
    if (view) applyPackView(view);
  } catch (error) {
    console.warn("[module-packs]", error);
  }
}

// Downloaded modules whose 移除 waits for its toast to go (ids): the row says 正在移除… and offers nothing meanwhile.
let removing: ReadonlySet<string> = new Set();
const removingListeners = new Set<() => void>();
function setRemoving(id: string, on: boolean): void {
  if (removing.has(id) === on) return;
  const next = new Set(removing);
  if (on) next.add(id);
  else next.delete(id);
  removing = next;
  for (const l of removingListeners) l();
}
function useRemoving(id: string): boolean {
  return useSyncExternalStore(
    (l) => {
      removingListeners.add(l);
      return () => removingListeners.delete(l);
    },
    () => removing.has(id),
  );
}

/** The index status line at the top of Settings → 模块 (checks once when the page opens). */
export function PackIndexHeader() {
  const { t } = useI18n();
  const rt = usePackRuntime();
  const view = rt.view;
  const api = bridge.modulePacks;
  useEffect(() => {
    if (api && view && !view.index && !view.checking && !view.check) void run(() => api.check());
    // Once per page visit (view arrives asynchronously the first time).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, !!view]);
  if (!api || !view) return null;
  const olderIndex = !view.checking && view.check?.olderIndex;
  const status = (() => {
    if (view.checking) return t("modules.pack.checking");
    if (olderIndex) return t("modules.setup.olderIndex", olderIndex);
    if (view.check?.kind === "noRelease") return t("modules.pack.noRelease");
    if (view.check?.error === "offline_index_invalid") return t("modules.setup.badOffline");
    if (view.check) return t("modules.pack.checkFailed", { error: view.check.error });
    if (view.index?.offline) return t("modules.setup.offlineReady", { count: view.index.packs.length });
    if (view.index) return t("modules.pack.checkedAt", { time: new Date(view.index.checkedAt).toLocaleString() });
    return t("modules.pack.neverChecked");
  })();
  return (
    <SettingsGroup agents="none" source="local"><ListRow
      title={
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{t("modules.pack.indexTitle")}</span>
          {view.testKey && (
            <Tag tone="warn" title={t("modules.pack.testKeyHint")}>
              {t("modules.pack.testKey")}
            </Tag>
          )}
        </span>
      }
      detail={!olderIndex && <span className={view.check && view.check.kind !== "noRelease" ? "text-danger" : undefined} title={status}>{status}</span>}
      below={olderIndex && <p role="status" className="pb-1 text-xs text-warn-text">{status}</p>}
      actions={
        <div className="flex flex-wrap justify-end gap-2">
        {api.checkOffline && <Button onClick={() => void run(() => api.checkOffline?.())} reason={view.checking || view.operation ? t("modules.setup.wait") : null}>
          {t("modules.setup.offline")}
        </Button>}
        <Button onClick={() => void run(() => api.check())} reason={view.checking || view.operation ? t("modules.setup.wait") : null}>
          {view.checking ? <Icon name="loading" className="animate-spin" /> : t("modules.pack.check")}
        </Button>
        </div>
      }
    /></SettingsGroup>
  );
}

/** Local modules (§23.14): the switch and the install both open main's own dialogs; this only asks. */
export function LocalPacksGroup() {
  const { t } = useI18n();
  const view = usePackRuntime().view;
  const api = bridge.modulePacks;
  if (!api || !view) return null;
  const { allowed, safeStart, held, error } = view.local;
  const busy = !!view.operation;
  const heldText = (h: (typeof held)[number]) =>
    h.reason === "failed" ? t("modules.pack.local.heldFailed", { version: h.version, error: h.detail ?? "" }) : t(h.reason === "off" ? "modules.pack.local.heldOff" : "modules.pack.local.heldSafe", { version: h.version });
  // Main asks in its own dialog, together with what to do about the module's data (§30.6).
  const remove = (id: string) => run(() => api.remove({ id }));
  return (
    <SettingsGroup agents="none" source="local">
      <ListRow
        title={t("modules.pack.local.title")}
        detail={t(allowed ? "modules.pack.local.onDetail" : "modules.pack.local.offDetail")}
        below={
          safeStart || error ? (
            <div className="space-y-1 pb-1 text-xs">
              {safeStart && <p className="text-warn-text">{t(safeStart.reason === "crashes" ? "modules.pack.local.safeCrashes" : "modules.pack.local.safeArgument")}</p>}
              {error && <p className="break-words text-danger">{t("modules.pack.local.error", { message: error })}</p>}
            </div>
          ) : undefined
        }
        actions={
          allowed ? (
            <>
              <Button onClick={() => void run(() => api.installLocal())} disabled={busy}>
                {t("modules.pack.local.install")}
              </Button>
              <Button onClick={() => void run(() => api.allowLocal({ allow: false }))} disabled={busy}>
                {t("modules.pack.local.turnOff")}
              </Button>
            </>
          ) : (
            <Button onClick={() => void run(() => api.allowLocal({ allow: true }))} disabled={busy}>
              {t("modules.pack.local.allow")}
            </Button>
          )
        }
      />
      {held.map((h) => (
        <ListRow
          key={h.id}
          title={
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{h.id}</span>
              <Tag tone={h.reason === "failed" ? "danger" : "warn"}>{t("modules.pack.local.badge")}</Tag>
            </span>
          }
          detail={heldText(h)}
          actions={<Button onClick={() => void remove(h.id)}>{t("modules.pack.remove")}</Button>}
        />
      ))}
    </SettingsGroup>
  );
}

/** Download / Update / ⋯ (other versions, Remove) for one module. */
export function PackActions({ row, name }: { row: PackRow; name: string }) {
  const { t } = useI18n();
  const api = bridge.modulePacks;
  const view = usePackRuntime().view;
  const busy = !!view?.operation || !!view?.checking;
  const offered = row.available.find(pack => pack.version === row.offer?.version);
  const pendingRemoval = useRemoving(row.id);
  if (!api || pendingRemoval) return null;
  const install = async (version: string, older: boolean) => {
    if (older && row.installed && !(await confirmDialog(t("modules.pack.downgradeConfirm", { name, version, current: row.installed.version }), true))) return;
    await run(() => api.install({ id: row.id, version, ...(older && row.installed ? { allowOlder: true } : {}) }));
  };
  const remove = async () => {
    // A local module: main asks in its own dialog, together with what to do about its data (§30.6). A bundled one falls
    // back to its bundled copy: removed at once, as before.
    if (row.bundled || row.installed?.local) return run(() => api.remove({ id: row.id }));
    // owner 2026-12-05 (「二次确认太过分」): a downloaded module goes on one click with 撤销 in the toast. Removing deletes
    // its files (getting it back means downloading it again, maybe no longer offered), so it is removed only when the
    // toast goes; the row says 正在移除… meanwhile. Not installed any more by then, or made a local one → nothing to do.
    const id = row.id;
    setRemoving(id, true);
    deferWithUndo(t("undoToast.removed", { name }), async () => {
      const view = packRuntime().view;
      const installed = view?.installed.find((p) => p.id === id);
      try {
        if ((installed && !installed.local) || (!installed && view?.broken.some((b) => b.id === id))) await run(() => api.remove({ id }));
      } finally {
        setRemoving(id, false);
      }
    }, () => setRemoving(id, false));
  };
  const canRemove = !!row.installed || !!row.broken;
  const menu = [
    ...row.others.map((o) => ({ label: t(o.older ? "modules.pack.installVersionOlder" : "modules.pack.installVersion", { version: o.version }), onSelect: () => void install(o.version, o.older) })),
    ...(canRemove ? [row.others.length ? ("separator" as const) : null, { label: t("modules.pack.remove"), danger: true, onSelect: () => void remove() }] : []),
  ];
  return (
    <>
      {row.offer && !row.error && (
        <Button primary onClick={() => void install(row.offer!.version, false)} reason={busy ? t("modules.setup.wait") : null}>
          {view?.index?.offline ? t("modules.setup.import") : row.offer.kind === "download" ? t("modules.pack.download") : t("modules.pack.update", { version: row.offer.version })}
          {offered && ` · ${installSize(offered.size)}`}
        </Button>
      )}
      {menu.length > 0 && (
        <button
          type="button"
          className="rounded p-1 text-muted hover:bg-hover disabled:opacity-50"
          aria-label={t("modules.pack.otherVersions")}
          title={t("modules.pack.otherVersions")}
          disabled={busy}
          onClick={(e) => openMenuFrom(e.currentTarget, menu)}
        >
          <Icon name="more" size="md" />
        </button>
      )}
    </>
  );
}

const stepKey = (step: PackStep) => `modules.pack.step.${step}` as MessageKey;

/** Progress (step rows) or the last error (+ 重试) under a module row. */
export function PackBelow({ row }: { row: PackRow }) {
  const { t } = useI18n();
  const api = bridge.modulePacks;
  const pendingRemoval = useRemoving(row.id);
  if (pendingRemoval) return <p className="pb-1 pl-[18px] text-xs text-subtle">{t("modules.pack.removing")}</p>;
  if (row.operation) {
    if (row.operation.action === "remove") return <p className="pb-1 pl-[18px] text-xs text-subtle">{t("modules.pack.removing")}</p>;
    const current = row.operation.step ? STEPS.indexOf(row.operation.step) : -1;
    return (
      <ol className="space-y-1 pb-1 pl-[18px]">
        {STEPS.map((step, i) => (
          <li key={step} className="flex items-center gap-2 text-xs">
            <span className="flex w-4 shrink-0 justify-center">
              {i < current ? <Icon name="checked" className="text-ok" /> : i === current ? <Icon name="loading" className="animate-spin text-accent" /> : <Icon name="stopped" className="text-subtle/60" />}
            </span>
            <span className={i > current ? "text-subtle" : undefined}>{t(stepKey(step))}</span>
          </li>
        ))}
      </ol>
    );
  }
  if (row.error && api) {
    // The same request again (an explicitly chosen older version stays that version).
    const retry = () => void run(() => (row.error!.action === "remove" ? api.remove({ id: row.id }) : api.install({ id: row.id, ...row.error!.retry })));
    return (
      <div className="flex items-start gap-2 pb-1 pl-[18px]">
        <p className="min-w-0 flex-1 text-xs break-words text-danger">{row.error.message === "offline_archive_invalid" ? t("modules.setup.badArchive") : t("modules.pack.error", { action: t(`modules.pack.action.${row.error.action}`), message: row.error.message })}</p>
        <Button onClick={retry}>{t("modules.pack.retry")}</Button>
      </div>
    );
  }
  const note = migrationNote(row);
  if (note) return <p className="pb-1 pl-[18px] text-xs text-subtle" data-pack-migration={row.migration ?? ""}>{t(note)}</p>;
  return null;
}

/**
 * A bundled module moving to its signed pack (main, at start-up; docs/desktop-optional-collections.md):
 * done once a signed copy is in use; the bundled copy still serving when no payload was usable; busy = try at next start.
 * A signed copy the owner removed afterwards is not brought back, so then nothing is said; nor for a kept copy the owner
 * installed from a file (kept covers both): its 本地安装 chip says what runs.
 */
function migrationNote(row: PackRow): MessageKey | null {
  const m = row.migration;
  if (!m) return null;
  if ((m === "installed" || m === "kept" || m === "complete") && row.activeVersion && !row.installed?.local) return "modules.pack.migration.done";
  if ((m === "seed_missing" || m === "seed_invalid") && row.bundled && !row.activeVersion) return "modules.pack.migration.bundled";
  if (m === "busy" && !row.activeVersion) return "modules.pack.migration.busy";
  return null;
}


/**
 * A module row's tags after its name, in the one order (modules/moduleTags.ts): origin chip → version (muted text) →
 * trust / risk / state chips. Each chip is the settings ScopeChip: a click floats its explanation, Esc closes it.
 * `packable`: a bundled module with its own pack version; `bundled`: a failed pack falls back to the bundled copy;
 * `dev`: running from a developer folder.
 */
export function ModuleTags({ facts, packable = false, bundled = false, dev = false }: { facts: ModuleFacts; packable?: boolean; bundled?: boolean; dev?: boolean }) {
  const { t } = useI18n();
  const o = facts.origin;
  const originBody = o === "bundled" && packable ? t("modules.tag.bundledPack.body") : o === "local" && dev ? t("modules.tag.localDev.body") : t(`modules.tag.${o}.body` as MessageKey);
  const body = (kind: ModuleFacts["tags"][number]["kind"], error = ""): string => {
    if (kind === "internal") return t("modules.pack.internalHint");
    if (kind === "experimental") return t("modules.pack.experimentalHint");
    if (kind === "unverified") return t("modules.tag.unverified.body");
    if (kind === "failed") return t(bundled ? "modules.tag.failed.bundled" : "modules.tag.failed.body", { error });
    return t(`modules.tag.${kind}.body` as MessageKey, { error });
  };
  const optional = facts.tags.find((tag) => tag.kind === "optional")?.optional;
  const chip = (tag: ModuleFacts["tags"][number]) => {
    const key = tag.kind === "optional" && tag.optional ? `modules.tag.optional.${tag.optional}` : `modules.tag.${tag.kind}`;
    return (
      <span key={tag.kind} className="inline-flex" data-module-tag={tag.kind} data-module-optional={tag.optional}>
        <ScopeChip tone={tag.tone} icon={null} label={t(key as MessageKey)} title={t(`${key}.title` as MessageKey, { version: tag.version ?? "" })} body={tag.kind === "optional" ? t(`${key}.body` as MessageKey) : body(tag.kind, tag.error)} />
      </span>
    );
  };
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5" data-module-tags="">
      {/* An optional module's chip (可选 · 随应用提供 / 可选 · 未下载) says where it comes from: the origin chip's place. */}
      {optional ? chip(facts.tags.find((tag) => tag.kind === "optional")!) : (
        <span className="inline-flex" data-module-tag={o}>
          <ScopeChip tone="plain" icon={null} label={t(`modules.tag.${o}` as MessageKey)} title={t(`modules.tag.${o}.title` as MessageKey)} body={originBody} />
        </span>
      )}
      {facts.version && (
        <span className="shrink-0 text-caption text-subtle tabular-nums" data-module-version={facts.versionOf ?? ""} data-tip={t(facts.versionOf === "app" ? "modules.version.app" : "modules.version.module", { version: versionLabel(facts.version) })}>
          {versionLabel(facts.version)}
        </span>
      )}
      {facts.tags.filter((tag) => !(optional && tag.kind === "optional")).map(chip)}
    </span>
  );
}

/** "v1.2.0"; a source build's commit (even "89c3643") stays as it is. */
const versionLabel = (v: string) => (/^\d+\.\d+/.test(v) ? `v${v}` : v);

/** A module that exists only as a pack (in the index or installed, not built in and not loaded): its names. */
export function packOnlyIds(view: ModulePacksView, known: ReadonlySet<string>): string[] {
  return [...new Set([...(view.index?.packs.map((p) => p.id) ?? []), ...view.installed.map((p) => p.id), ...view.broken.map((b) => b.id)])].filter((id) => !known.has(id)).sort();
}

/**
 * 「设置」 on a module's row (docs/desktop-modules.md §5.1): opens the module's own settings while it contributes them
 * (on, and the page available on this host). Nothing for a disabled module or a page without its capability.
 */
export function ModuleSettingsButton({ moduleId, name }: { moduleId: string; name: string }) {
  const { t } = useI18n();
  const route = moduleSettingsRoute(moduleId, useSlot("settings.page"), useSlot("settings.section"));
  const openSettings = useApp((s) => s.openSettings);
  if (!route) return null;
  return (
    <span data-module-settings={moduleId} className="inline-flex">
      <Button title={t("modules.list.settings.label", { name })} onClick={() => openSettings(route.page, route.anchor ? { anchor: route.anchor } : undefined)}>{t("modules.list.settings")}</Button>
    </span>
  );
}

/** One pack-only row (no switch: nothing is loaded to turn on). */
export function PackOnlyRow({ row, name, detail, facts }: { row: PackRow; name: string; detail?: string; facts: ModuleFacts }) {
  return (
    <SettingsGroup agents="none" source="local"><ListRow
      leading={<span className="h-2 w-2 shrink-0 rounded-full border border-subtle/60" aria-hidden />}
      title={
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate">{name}</span>
          <ModuleTags facts={facts} />
        </span>
      }
      detail={detail}
      below={<PackBelow row={row} />}
      actions={<><ModuleSettingsButton moduleId={row.id} name={name} /><PackActions row={row} name={name} /></>}
    /></SettingsGroup>
  );
}
