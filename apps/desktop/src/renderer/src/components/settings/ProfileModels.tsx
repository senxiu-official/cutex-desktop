// Settings → Profiles → 模型与上下文 → 模型目录 (owner 2026-11-18): one table for every runtime — 模型 · 上下文 ·
// 自动压缩 · 操作, each value with where it comes from — the first rows on the profile page, all of them on the
// 全部 N 个模型 sub-page (ProfileModelsSubPage). Single models are edited in their dialog and saved at once.
import { resolutionShown } from "../../lib/effortDisplay";
import { rowResolution, presentClaudeRow } from "@cutex-desktop/cutex-client/models";
import { Icon } from "@cutex-desktop/ui-icons";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { deferWithUndo } from "../../lib/undoToast";
import { CopyPlus } from "lucide-react";
import type { CatalogModel, CatalogModelPatch, ProfileDetail, ProfileModelsView, ContextSource } from "../../../../shared/ipc";
import { hasLayers, pinnedSource, sourceKey } from "../../lib/contextLayers";
import { useI18n, type MessageKey } from "../../i18n";
import { formatWindow } from "../../lib/contextPresets";
import { localDateTime, upstreamModelsNotice } from "../../lib/profileKind";
import { modelLabel, useModelName } from "../../lib/modelDisplay";
import { canCreateModelVariant, claudeEffortLevels, MODEL_NAMES_FEATURE, modelListColumns, modelsSourceText, upstreamSource } from "../../lib/profileModels";
import { AddButton, Details, SettingRow, SettingsGroup, RemoveButton, Button, IconButton, InfoTip, SubPageRow } from "./Form";
import { rowHidden, viewCanHide } from "../../lib/modelVisibility";
import { ProfileModelDialog } from "./ProfileModelDialog";
import { useTargetApi, useTargetFeatures, useTargetHostId, useTargetSidebar } from "../../lib/targetHost";
import { agentsNeedingCatalogRestart } from "../../lib/modelCatalogRestart";
import { useApp } from "../../store";
import { openMenuFrom } from "../../lib/contextMenu";
import { canMoveProfile, dropProfile, moveProfile, type ProfileMove } from "../../lib/profileOrder";
import { arrangeModels, replaceModelSlots, useModelArrangement } from "../../lib/modelArrangement";
import { PIN_MAX } from "../../lib/models";
import { catalogOrder, catalogRows, orderedModels, usagePriority } from "../../lib/modelOrder";
import { changeModelVisibility, onVisibilityChange } from "../../lib/modelVisibilityChanges";
import { modalitiesAllowImages } from "../../lib/modelModalities";
import type { ClaudeCompaction, CompactionModels } from "../../../../shared/claudeCompaction";
import { claudeCompactsAt, formatTokens } from "../../lib/contextCompaction";
import { openSettingsShelf } from "../../lib/settingsShelf";
import { dataFlags, useSizeFlags, widthAtLeast } from "../../lib/sizeFlags";
import { Tag } from "../../components/Tag";

/** cutex `profile-catalog-overlay`: edited entries whose (base) model left upstream — kept, not launchable, removable. */
function UnavailableModels({ view, items, busy, onRemove }: { view: ProfileModelsView; items: NonNullable<ProfileModelsView["unavailableModels"]>; busy: boolean; onRemove(id: string, name: string): void }) {
  const { t } = useI18n();
  const modelName = useModelName();
  if (!items.length) return null;
  return (
    <div className="mt-2">
      <p className="mb-1 text-xs text-subtle">{t("agent-config.profile.unavailableHint")}</p>
      <div className="rounded-lg border border-dashed border-border px-3">
        {items.map((m) => {
          const name = modelLabel(m.id, m.displayName, m.entryDisplayName);
          return (
            <div key={m.id} className="group flex items-center gap-2 border-b border-border py-1.5 last:border-b-0">
              <span className="min-w-0 truncate font-mono text-sm text-muted line-through decoration-subtle" title={m.id}>{name}</span>
              <span className="min-w-0 truncate text-caption/[inherit] text-warn-text" title={m.requestModel ?? undefined}>
                {m.reason === "baseModelMissing" && m.requestModel
                  ? t("agent-config.profile.unavailable.baseModelMissing", { model: modelName(m.requestModel, null, view.profile.id) })
                  : t("agent-config.profile.unavailable.modelMissing")}
              </span>
              <span className="ml-auto shrink-0 opacity-60 group-focus-within:opacity-100 group-hover:opacity-100">
                <RemoveButton title={t("agent-config.profile.removeModel", { model: name })} disabled={busy} onRemove={() => onRemove(m.id, name)} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Upstream catalog vs the installed cute-codex — hidden when cutex omits the fields. Models missing from the
 * bundled offline catalog are benign (the server catalog carries their metadata): a quiet info line
 * (Director 2026-11-19). A cache written by a newer client stays a warning.
 */
function UpstreamNotice({ view }: { view: ProfileModelsView }) {
  const { t } = useI18n();
  const modelName = useModelName();
  const notice = upstreamModelsNotice(upstreamSource(view.modelsSource));
  if (!notice) return null;
  return (
    <>
      {notice.missing.length > 0 && (
        <p data-upstream-notice="missing" className="my-2 px-0.5 text-xs text-muted">
          {t("agent-config.profile.upstreamMissing", { models: notice.missing.map((id) => modelName(id, view.models.find((m) => m.id === id)?.displayName, view.profile.id)).join(t("agent-config.listSep")) })}
        </p>
      )}
      {notice.newer && (
        <p data-upstream-notice="newer" className="my-2 rounded-md bg-warn/10 px-2.5 py-1.5 text-xs text-warn">
          {t("agent-config.profile.upstreamNewer", { cache: notice.newer.cache, native: notice.newer.native })}
        </p>
      )}
    </>
  );
}

/** Every runtime: model, context, auto-compact, actions (owner 2026-11-18). */
const CATALOG_SIZES = { columns: widthAtLeast(24), actions: widthAtLeast(34) };

function CatalogGrid({ children }: { children: ReactNode }) {
  const [ref, flags] = useSizeFlags(CATALOG_SIZES);
  return <div ref={ref} {...dataFlags(flags)} data-medium={flags.columns && !flags.actions ? "" : undefined} className="group/catalog">{children}</div>;
}

const GRID = "grid grid-cols-2 group-data-[medium]/catalog:grid-cols-[minmax(0,1fr)_5rem_6.5rem] group-data-[actions]/catalog:grid-cols-[minmax(0,1fr)_5rem_6.5rem_9rem] items-center gap-2";

/**
 * Claude per-model compaction (cutex `claude-compaction-models`, docs/design/037): `table` = the stored table,
 * `profile` = the Profile default the other models follow (with its unsaved draft). A model's dialog saves its own
 * entry at once (like every other per-model edit); `onDetail` receives cutex's answer.
 */
export interface ClaudeModelCompaction {
  table: CompactionModels | null;
  profile: ClaudeCompaction | null;
  error?: string | null;
  disabled?: boolean;
  onDetail(detail: ProfileDetail): void;
}

/** Per-model edits save immediately; existing runtimes keep their launch snapshot. `limit`: rows shown before
 *  「全部 N 个模型」; `filter`: the sub-page's filter text. */
/** 使用此模型原设置: one click drops the upgrade-preserved value of that field. */
function RestoreLink({ disabled, onClick }: { disabled: boolean; onClick(): void }) {
  const { t } = useI18n();
  return (
    <button type="button" disabled={disabled} onClick={onClick} data-restore-preserved="" className="block w-full text-right text-caption/[inherit] text-accent hover:underline disabled:opacity-50">
      {t("settings.modelContext.restorePreserved" as MessageKey)}
    </button>
  );
}

export function ModelList({ profile, view, setView, claude, limit, filter, openHidden = false }: { profile: string; view: ProfileModelsView; setView(v: ProfileModelsView): void; claude?: ClaudeModelCompaction; limit?: number; filter?: string; openHidden?: boolean }) {
  const api = useTargetApi();
  const { t, locale } = useI18n();
  const m = (k: string, v?: Record<string, string | number>) => t(`settings.modelContext.${k}` as MessageKey, v);
  const features = useTargetFeatures();
  const sidebar = useTargetSidebar();
  const targetHost = useTargetHostId();
  const [editing, setEditing] = useState<{ model: CatalogModel | null; variant?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** `profile\nmodel id` of rows removed in the UI whose delete waits for the 撤销 toast to go. */
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const hiddenKey = (id: string) => `${profile}\n${id}`;
  const isHidden = (id: string) => hidden.has(hiddenKey(id));
  // The profile shown now: a delete that lands after the sub-page moved to another Profile must not replace its view.
  const shownProfile = useRef(profile);
  shownProfile.current = profile;
  /**
   * owner 2026-12-05 (undo, not click-twice): the row goes at once; the delete is sent when the 撤销 toast goes, and
   * 撤销 only shows it again (no inverse call: a deleted entry's own settings would be gone). A refused delete shows the
   * row again with the error.
   */
  const remove = (id: string, name: string) => {
    const key = hiddenKey(id);
    const forProfile = profile;
    const unhide = () => setHidden((h) => { const n = new Set(h); n.delete(key); return n; });
    setHidden((h) => new Set(h).add(key));
    deferWithUndo(t("undoToast.deleted", { name }), async () => {
      try {
        const next = await api.deleteModel(forProfile, id);
        if (shownProfile.current === forProfile) setView(next);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        unhide();
      }
    }, unhide);
  };
  const editable = view.catalogSupported;
  const variants = canCreateModelVariant(features, view);
  // profile-model-display-names: every entry (also read-only catalogs) can carry this profile's name.
  const names = features.has(MODEL_NAMES_FEATURE);
  // Hide / show in the composer's model menu: only a host that stores it (lib/modelVisibility); Claude menus keep theirs.
  const hideable = viewCanHide(features, view) && !modelListColumns(view).claude;
  // The view is fresher than the profile list right after an edit, so rows use its entry name.
  const rowName = (r: CatalogModel) => modelLabel(r.id, r.displayName, r.entryDisplayName);
  const discovery = view.discoverySupported ?? editable;
  const isClaude = modelListColumns(view).claude;
  // Claude (docs/design/024-model-list.md): one row per real model; an alias row stands for its newest
  // model (and that model's `[1m]` alias), shown under its name with the ids it covers.
  const folded = catalogRows(view);
  const order = catalogOrder(view, sidebar?.active ?? [], folded);
  const { users } = order;
  const all = (folded ? folded.map((r) => r.item) : view.models).filter((r) => !isHidden(r.id));
  const foldOf = (r: CatalogModel) => folded?.find((x) => x.item === r);
  const shownName = (r: CatalogModel) => {
    const row = foldOf(r);
    return row && !r.entryDisplayName ? presentClaudeRow(row, t).name : rowName(r);
  };
  const needle = filter?.trim().toLowerCase() ?? "";
  const matches = (...values: (string | null | undefined)[]) => !needle || values.some(s => s?.toLowerCase().includes(needle));
  const identify = (r: CatalogModel) => ({ id: r.id, primary: foldOf(r)?.primary });
  const { manual, legacy, save } = useModelArrangement(targetHost, profile, view.profile);
  const saved = manual?.ids ?? legacy;
  const ordered = arrangeModels(orderedModels(all, identify, order), saved, r => r.id);
  const matching = ordered.filter(r => matches(shownName(r), r.id, r.displayName, r.requestModel, ...(foldOf(r)?.folded ?? [])));
  const visible = matching.filter(r => !rowHidden(r));
  const concealed = matching.filter(rowHidden);
  const unavailable = (view.unavailableModels ?? []).filter(r => !isHidden(r.id) && matches(r.id, r.displayName, r.entryDisplayName, r.requestModel));
  const preview = limit !== undefined && visible.length > limit;
  const rows = preview ? visible.filter(r => manual || legacy?.includes(r.id) || usagePriority(identify(r), order) > 0).slice(0, limit) : visible;
  const shown = rows.map(r => r.id);
  const favorites = new Map(ordered.filter(r => !rowHidden(r)).slice(0, manual?.count ?? 0).map((r, i) => [r.id, i + 1]));
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);
  const endDrag = () => { setDragged(null); setDrop(null); };
  const reorder = (next: string[]) => {
    if (busy || next.every((id, i) => id === shown[i])) return;
    const full = [...new Set([...(saved ?? []), ...ordered.map(r => r.id)])];
    save(replaceModelSlots(full, next), manual?.count || PIN_MAX);
  };
  const afterRow = (event: DragEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY >= box.top + box.height / 2;
  };
  const handle = (r: CatalogModel, index: number) => {
    const move = (how: ProfileMove) => reorder(moveProfile(shown, r.id, how));
    const hint = t("agent-config.profile.reorderModel", { model: shownName(r) });
    return <button type="button" data-model-drag={r.id} draggable={!busy} disabled={busy}
      className="absolute top-1/2 left-0 flex size-6 -translate-y-1/2 cursor-grab items-center justify-center rounded text-subtle hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent active:cursor-grabbing"
      aria-label={hint} data-tip={hint} aria-haspopup="menu" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+Home"
      onDragStart={e => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", r.id);
        setDragged(r.id);
      }} onDragEnd={endDrag}
      onKeyDown={e => {
        if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const how = e.key === "ArrowUp" ? "up" : e.key === "ArrowDown" ? "down" : e.key === "Home" ? "top" : null;
        if (!how) return;
        e.preventDefault();
        e.stopPropagation();
        const button = e.currentTarget;
        move(how);
        button.ownerDocument.defaultView?.requestAnimationFrame?.(() => {
          if (button.isConnected) { button.focus({ preventScroll: true }); button.scrollIntoView?.({ block: "nearest" }); }
        });
      }}
      onClick={e => openMenuFrom(e.currentTarget, (["up", "down", "top"] as const).map(how => ({
        label: t(how === "up" ? "profiles.order.up" : how === "down" ? "profiles.order.down" : "profiles.order.top"),
        hint: how === "up" ? "Alt+↑" : how === "down" ? "Alt+↓" : "Alt+Home",
        disabled: !canMoveProfile(index, shown.length, how), onSelect: () => move(how),
      })))}><Icon name="dragHandle" size="sm" /></button>;
  };
  const managerLink = preview || (limit !== undefined && concealed.length > 0);
  const hiddenGroup = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openHidden) hiddenGroup.current?.scrollIntoView?.({ block: "start" });
  }, [openHidden]);
  useEffect(() => onVisibilityChange((host, next) => {
    if (host === targetHost && next.profile.id === view.profile.id) setView(next);
  }), [targetHost, view.profile.id, setView]);
  const windowOf = (r: CatalogModel) => r.effective.contextWindow ?? [...(foldOf(r)?.folded ?? []), ...(foldOf(r)?.follows ? [foldOf(r)!.follows!] : [])].map((id) => view.models.find((x) => x.id === id)?.effective.contextWindow).find((w) => w != null) ?? null;
  const effortName = (id: string) => { const key = `composer.effort.${id}` as MessageKey; return t(key) === key ? id : t(key); };
  // An alias row also covers the fixed model it follows (same model; that fixed id has its own row too).
  const idsOf = (r: CatalogModel) => [r.id, ...(foldOf(r)?.folded ?? []), ...(foldOf(r)?.follows ? [foldOf(r)!.follows!] : [])];
  const amount = (n: number) => formatTokens(n, locale);
  const run = async (fn: () => Promise<ProfileModelsView | void>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await fn();
      if (next) setView(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (r: CatalogModel) => void run(async () => {
    await changeModelVisibility(api, targetHost, profile, r, !rowHidden(r), t("agent-config.profile.modelHiddenToast", { model: shownName(r) }));
  });
  const source = editable
    ? view.discovery
      ? t("agent-config.profile.discoveredAt", { at: localDateTime(view.discovery.fetchedAt) })
      : modelsSourceText(t, view)
    : (modelsSourceText(t, view) ?? t("agent-config.profile.catalogUnsupported"));
  const src = upstreamSource(view.modelsSource);
  const sourceTitle = src?.kind === "nativeCache" && src.clientVersion ? `Codex ${src.clientVersion}` : src?.kind === "nativeBundled" && src.cliSha256 ? `sha256 ${src.cliSha256.slice(0, 12)}` : undefined;
  // The details live in the ⓘ (R7); the page shows the source and one line about saving.
  const notes = [
    editable ? t("agent-config.profile.entryHint") : names && t("agent-config.profile.entryNamesListHint"),
    isClaude && t("agent-config.profile.claudeContextHint"),
    !isClaude && t("settings.profileParity.catalogLimitsHint" as MessageKey),
    variants && t("agent-config.profile.variantsHint"),
    variants && t("agent-config.profile.variantSwitchHint"),
    view.followsUpstream && editable && t("agent-config.profile.followsUpstreamHint"),
  ].filter((n): n is string => !!n);
  const canEdit = editable || names || !!claude;
  const needRestart = agentsNeedingCatalogRestart(sidebar?.active ?? [], view.profile.id);
  // A save changes the catalog: read the agents again so cutex's restartRequired shows here and on each agent.
  const viewSeen = useRef(view);
  useEffect(() => {
    if (viewSeen.current === view) return;
    viewSeen.current = view;
    void useApp.getState().refreshHostSidebar(targetHost).catch(() => {});
  }, [view, targetHost]);
  /** cutex source tags, per field (window and compaction resolve independently; P13 B adds `preserved`). */
  const sourceText = (s: ContextSource | undefined) => m(sourceKey(s));
  const layered = view.models.some(hasLayers);
  /** P13 B: drop an upgrade-preserved value (one field, its own request: never together with an edit of it). */
  const restore = (r: CatalogModel, field: "window" | "compact") => {
    const patch: CatalogModelPatch = field === "window" ? { restorePreservedContextWindow: true } : { restorePreservedAutoCompaction: true };
    void run(() => api.patchModel(profile, r.id, patch));
  };
  /** The context cell: value + where it comes from. */
  const contextCell = (r: CatalogModel) => {
    if (isClaude) {
      const w = windowOf(r);
      return w == null
        ? { value: t("agent-config.profile.claudeWindowVaries"), from: m("source.model"), title: t("agent-config.profile.claudeWindowVariesTitle") }
        : { value: formatWindow(w), from: m("source.model") };
    }
    const s = r.effective.contextWindowSource;
    return { value: formatWindow(r.effective.contextWindow), from: sourceText(s), own: pinnedSource(s), preserved: s === "preserved" };
  };
  /** The auto-compact cell: where it compacts + where that comes from. */
  const compactCell = (r: CatalogModel) => {
    if (isClaude) {
      const own = idsOf(r).map((id) => claude?.table?.[id]).find((c) => !!c) ?? null;
      const shown = own ?? claude?.profile ?? null;
      const at = claudeCompactsAt(shown, windowOf(r));
      return { value: at ? `≈${amount(at)}` : "—", from: m(own ? "source.thisModel" : shown ? "source.profile" : "source.runtimeDefault"), own: !!own };
    }
    const e = r.effective;
    // A percentage (profile-model-context-v1) shows with its source; the value is the resolved token point.
    if (e.autoCompactPercent != null) return { value: formatWindow(e.autoCompactTokenLimit), from: `${e.autoCompactPercent}% · ${sourceText(e.autoCompactPercentSource)}`, own: pinnedSource(e.autoCompactPercentSource), preserved: e.autoCompactPercentSource === "preserved" };
    return { value: formatWindow(e.autoCompactTokenLimit), from: sourceText(e.autoCompactTokenLimitSource), own: pinnedSource(e.autoCompactTokenLimitSource), preserved: e.autoCompactTokenLimitSource === "preserved" };
  };
  const effortLine = (r: CatalogModel) => {
    const levels = isClaude ? claudeEffortLevels(r) : r.supportedReasoningEfforts;
    const head = levels.length
      ? t("settings.profileParity.modelEfforts" as MessageKey, { levels: levels.map(effortName).join(" / ") })
      : t((r.effortSupportKnown === true ? "agent-config.profile.effortNone" : "settings.profileParity.modelEffortsUnknown") as MessageKey);
    // The level a new agent on this row gets (cutex resolved-reasoning-effort: owner per-model → Profile → runtime
    // default), else (older host, Codex) the catalog's level for an unset effort — explicit levels only, never
    // 「默认」 (owner 2026-11-20, lib/effortDisplay).
    const resolution = rowResolution(r);
    const shown = resolution ? resolutionShown(resolution) : null;
    const dflt = shown?.level ? ` · ${t("effortLabel.inUse", { effort: effortName(shown.level) })}`
      : shown && levels.length ? ` · ${t("effortLabel.inUse", { effort: t(shown.none === "unsupported" ? "effortLabel.unsupportedShort" : "effortLabel.unreportedShort") })}`
      : !resolution && !isClaude && levels.length && r.defaultReasoningEffort ? ` · ${t("effortLabel.whenUnset", { effort: effortName(r.defaultReasoningEffort) })}` : "";
    return head + dflt;
  };
  const renderRows = (items: CatalogModel[], movable = false) => items.length > 0 && (
    <CatalogGrid>
      <div className={`${GRID} border-b border-border py-1.5 text-caption/[inherit] text-subtle`}>
        <span className="flex items-center gap-1">{t("agent-config.defaults.profileModel")}{hideable && <InfoTip>{t("agent-config.profile.visibilityInfo")}</InfoTip>}</span>
        <span className="hidden text-right group-data-[columns]/catalog:block">{t("agent-config.profile.colContext")}</span>
        <span className="hidden text-right group-data-[columns]/catalog:block">{t("agent-config.profile.colCompact")}</span>
        <span className="hidden group-data-[actions]/catalog:block" />
      </div>
      {items.map((r, index) => {
        const agents = users.get(r.id) ?? [];
        const hidden = rowHidden(r);
        const ctx = contextCell(r);
        const cmp = compactCell(r);
        return (
          <SettingsGroup key={r.id} agents={canEdit ? "next" : "none"} source="host" readOnly={!canEdit && !variants}>{decoration => <div {...decoration.attributes} className="border-b border-border last:border-b-0">
          <div className={`group relative ${GRID} py-1.5 ${movable ? "pl-7" : ""} ${dragged === r.id ? "opacity-50" : ""}`} data-model-row={r.id}
            onDragOver={e => {
              if (!movable || !dragged) return;
              e.preventDefault();
              const after = afterRow(e);
              if (drop?.id !== r.id || drop.after !== after) setDrop({ id: r.id, after });
            }}
            onDrop={e => {
              if (!movable || !dragged) return;
              e.preventDefault();
              reorder(dropProfile(shown, dragged, r.id, afterRow(e)));
              endDrag();
            }}>
            {movable && handle(r, index)}
            {movable && drop?.id === r.id && dragged !== r.id && <span aria-hidden className={`pointer-events-none absolute inset-x-0 h-0.5 rounded bg-accent ${drop.after ? "bottom-0" : "top-0"}`} />}
            <span className="col-span-full flex min-w-0 flex-col items-start gap-0.5 group-data-[columns]/catalog:col-span-1">
              <span className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <span className={hidden ? "flex min-w-0 max-w-full flex-wrap items-start gap-x-2 gap-y-1 group-data-[actions]/catalog:flex-nowrap" : "contents"}>
                {hidden && <Tag data-model-hidden="" data-tip={t("agent-config.profile.hiddenHint")}><Icon name="hide" size="xs" />{t("agent-config.profile.hidden")}</Tag>}
                <span className={`min-w-0 font-mono text-sm ${hidden ? "order-last w-full wrap-anywhere text-muted group-data-[actions]/catalog:order-none group-data-[actions]/catalog:w-auto" : "truncate"}`} title={[r.id, ...(foldOf(r)?.folded ?? [])].join(" · ")}>
                  {favorites.has(r.id) && <span data-model-rank={favorites.get(r.id)} className="mr-1.5 text-meta font-medium text-accent tabular-nums">{favorites.get(r.id)}</span>}
                  {shownName(r)}
                  {r.entryDisplayName && <span className="ml-1.5 text-caption/[inherit] text-subtle">{r.id}</span>}
                </span>
                {foldOf(r)?.alias && <span title={presentClaudeRow(foldOf(r)!, t).description}><Tag>{t("claudeModels.latestTag")}</Tag></span>}
                {decoration.marker}
              </span>
              {/* Every Claude model takes images: the tag says nothing there. */}
              {!isClaude && modalitiesAllowImages(r.inputModalities) && <Tag>{t("agent-config.profile.vision")}</Tag>}
              {agents.length > 0 && <span data-model-users={r.id} title={agents.map((s) => s.displayName ?? s.cutexSessionId).join("\n")}><Tag>{agents.length === 1 ? t("agent-config.profile.oneModelUser") : t("catalogRestart.rowUsers", { n: agents.length })}</Tag></span>}
              {r.id === order.defaultId && <span className="shrink-0 text-caption/[inherit] text-accent">{t("agent-config.profile.selected")}</span>}
              </span>
              <span className="text-caption/[inherit] text-subtle" data-model-effort={r.id}>{effortLine(r)}</span>
            </span>
            <span className={`text-xs tabular-nums group-data-[columns]/catalog:text-right ${"own" in ctx && ctx.own ? "text-foreground" : "text-muted"}`} title={ctx.title} data-model-window={r.id}>
              <span className="mr-1 text-subtle group-data-[columns]/catalog:hidden">{t("agent-config.profile.colContext")}</span>{ctx.value}<span className={`block text-caption/[inherit] ${"own" in ctx && ctx.own ? "text-accent" : "text-subtle"}`}>{ctx.from}</span>
              {"preserved" in ctx && ctx.preserved && <RestoreLink disabled={busy} onClick={() => restore(r, "window")} />}
            </span>
            <span className={`text-xs tabular-nums group-data-[columns]/catalog:text-right ${cmp.own ? "text-foreground" : "text-muted"}`} data-model-compact={r.id}>
              <span className="mr-1 text-subtle group-data-[columns]/catalog:hidden">{t("agent-config.profile.colCompact")}</span>{cmp.value}<span className={`block text-caption/[inherit] ${cmp.own ? "text-accent" : "text-subtle"}`}>{cmp.from}</span>
              {"preserved" in cmp && cmp.preserved && <RestoreLink disabled={busy} onClick={() => restore(r, "compact")} />}
            </span>
            <span className={`col-span-full flex flex-wrap items-center justify-end gap-1 whitespace-nowrap group-data-[actions]/catalog:col-span-1 ${hidden ? "" : "opacity-80 group-focus-within:opacity-100 group-hover:opacity-100"}`}>
              {hideable && (hidden
                ? <button type="button" aria-label={t("agent-config.profile.showInPicker", { model: rowName(r) })} className="rounded px-1 text-xs text-accent hover:underline" disabled={busy} onClick={() => toggle(r)}>{t("agent-config.profile.showModel")}</button>
                : <IconButton label={t("agent-config.profile.hideFromPicker", { model: rowName(r) })} disabled={busy} onClick={() => toggle(r)}><Icon name="hide" /></IconButton>)}
              {variants && <IconButton label={t("agent-config.profile.addVariantFor", { model: rowName(r) })} disabled={busy} onClick={() => setEditing({ model: r, variant: true })}><CopyPlus size={14} /></IconButton>}
              {canEdit && <button disabled={busy} onClick={() => setEditing({ model: r })} className="rounded px-1.5 text-xs hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none">{t("agent-config.profile.edit")}</button>}
              {editable && r.id !== order.defaultId && (
                <RemoveButton title={t("agent-config.profile.removeModel", { model: rowName(r) })} disabled={busy} onRemove={() => remove(r.id, rowName(r))} />
              )}
            </span>
          </div>
          </div>}</SettingsGroup>
        );
      })}
    </CatalogGrid>
  );
  return (
    <>
      <SettingRow agents={canEdit ? "next" : "none"} source="host" readOnly={!editable && !claude} label={m("catalog")}
        info={notes.length ? notes.join("\n") : undefined}
        hint={<>
          <span className="block" title={sourceTitle}>{source}{!editable && ` · ${t(names || claude ? "agent-config.profile.modelsNamesOnly" : "agent-config.profile.modelsReadOnly")}`}</span>
          <span className="block">{m("catalogSaveHint")}</span>
          {layered && <span className="block" data-profile-applies="">{m("profileAppliesHint")}</span>}
        </>}>
        {editable && (
          <span className="ml-auto flex shrink-0 gap-2">
            {discovery && <Button disabled={busy} onClick={() => void run(() => api.discoverModels(profile))}>
              <Icon name="refresh" size="xs" className="mr-1 -ml-0.5 inline align-[-2px]" />
              {t("agent-config.profile.discover")}
            </Button>}
            {discovery && <AddButton onClick={() => setEditing({ model: null })}>{t("agent-config.profile.addModel")}</AddButton>}
          </span>
        )}
      </SettingRow>
      <UpstreamNotice view={view} />
      {error && <p className="py-1 text-xs text-danger">{error}</p>}
      {/* r331: running agents still on the catalog they started with (lib/modelCatalogRestart); older cutex: none. */}
      {needRestart.length > 0 && <p className="py-1 text-xs text-warn" data-model-restart-needed="">{t("catalogRestart.profileNote", { n: needRestart.length, names: needRestart.map((s) => s.displayName ?? s.cutexSessionId).join(locale.startsWith("zh") ? "、" : ", ") })}</p>}
      {claude?.error && <p className="py-1 text-xs text-danger">{t("agent-config.profile.claudeCompaction.error", { error: claude.error })}</p>}
      {view.models.length === 0 ? (
        <p className="py-1 text-xs text-subtle">{editable ? t("agent-config.profile.noModels") : (view.modelsUnavailableReason ?? t("agent-config.profile.noModelsNative"))}</p>
      ) : (
        <div className="border-t border-border" data-model-catalog="">
          {(rows.length > 1 || manual) && <SettingsGroup agents="none" source="local">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-meta text-muted" data-model-sort="">
              <span>{t("agent-config.profile.orderHint", { n: manual?.count || PIN_MAX })}</span>
              {manual && <button type="button" data-model-order-reset="" className="ml-auto text-accent hover:underline" onClick={() => save(null)}>{t("agent-config.profile.resetOrder")}</button>}
            </div>
          </SettingsGroup>}
          {renderRows(rows, rows.length > 1)}
          {needle && !matching.length && !unavailable.length && <p className="py-2 text-xs text-subtle">{m("noMatch")}</p>}
          {managerLink && (
            <SubPageRow title={m("allModels", { n: all.length })} summary={m("allModelsSummary")} effect={{ agents: canEdit ? "next" : "none", source: "host" }} onOpen={() => openSettingsShelf({ tab: "profiles", profile, sub: "models" })} />
          )}
          {managerLink && concealed.length > 0 && (
            <SubPageRow title={<span className="flex items-center gap-2 font-medium"><Icon name="hide" />{t("agent-config.profile.hiddenLink", { n: concealed.length })}</span>} onOpen={() => openSettingsShelf({ tab: "profiles", profile, sub: "models", modelsGroup: "hidden" })} />
          )}
        </div>
      )}
      {!managerLink && <UnavailableModels view={view} items={unavailable} busy={busy} onRemove={remove} />}
      {limit === undefined && concealed.length > 0 && (
        <div ref={hiddenGroup} data-model-hidden-group="" className="mt-3 border-y border-border">
          <Details key={needle} defaultOpen={openHidden || !!needle} label={
            <span className="ml-1 flex items-center gap-2 text-ui font-semibold text-foreground">
              <Icon name="hide" />{t("agent-config.profile.hiddenGroup", { n: concealed.length })}
            </span>
          }>
            {renderRows(concealed)}
          </Details>
        </div>
      )}
      {editing && (
        <ProfileModelDialog
          profile={profile}
          view={view}
          model={editing.model}
          variant={editing.variant}
          catalog={editable}
          names={names}
          claude={claude && editing.model && !editing.variant ? { ...claude, ids: idsOf(editing.model), window: windowOf(editing.model) } : undefined}
          onClose={() => setEditing(null)}
          onSaved={(v) => {
            setView(v);
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
