// Model picker in the composer row: the owner's pinned models up front, in the owner's order (number keys 1–9;
// owner 2026-11-29: arrange the 4–5 most used, at most PIN_MAX), the rest in a 「更多模型」 flyout, like Claude.
// Pins are per host and Profile. Each row's ⋯ (or right-click) holds pin / unpin, move up / down and, when the host
// stores it, 在菜单里隐藏; pinned rows also drag, and Alt+↑ / Alt+↓ moves the focused one.
// Big catalogues (lib/modelMenu): without pins the default, most used and newest fill the top; 「更多模型」 groups
// by series, newest first, snapshots folded into +N, specialised models collapsed last, a filter above 12 rows.
// Claude runtime lists keep their family folding (cutex-client models/claudeModels: primary rows up front).
// The composer uses it as the combined "profile / model" chip: `trigger` shows both and `header`
// puts the profile section above the model list (ZCode-style merged chip).
// Row names go through the model display-name rules (lib/modelDisplay); values stay the raw ids.
import { useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { arrangeModels, replaceModelSlots, useModelArrangement } from "../lib/modelArrangement";
import { orderedModels } from "../lib/modelOrder";
import { modelMenu, SMALL, type MenuLine } from "../lib/modelMenu";
import { openSettingsShelf } from "../lib/settingsShelf";
import type { ModelOption } from "../../../shared/ipc";
import { useI18n } from "../i18n";
import { DEFAULT_PINNED, PIN_MAX, pinDropped, pinMoved, pinToggled, splitPinned, withPins } from "../lib/models";
import { rawIdTitle, useModelName } from "../lib/modelDisplay";
import { useProfileVisibility } from "../lib/profileVisibility";
import { getUiPrefs, setUiPref } from "../lib/prefs";
import { Popover } from "./Menu";
import { Tag } from "./Tag";
import { MenuFlyout } from "./MenuFlyout";
import { useComposerHost } from "../lib/targetHost";
import { Icon } from "@cutex-desktop/ui-icons";

/** `primary` (a folded Claude list, cutex-client models/claudeModels): without pins, the primary rows are up front. `tag`: a small
 *  label after the name (Claude alias rows: 「跟随最新」, so an alias and its fixed model of the same version differ). */
type Item = Pick<ModelOption, "model" | "displayName" | "description" | "hidden"> & Partial<Pick<ModelOption, "id" | "isDefault" | "specialty">> & { primary?: boolean; tag?: string };

/** `note`: a line under the title (e.g. the agent's runtime is offline: no model list to show yet). */
export function ModelPicker({ profile, models: listed, current, label, trigger, triggerTitle, header, note, unavailable = false, onOpen, onSelect, openSignal }: { profile: string | null; models: Item[]; current: string | null; label: string; trigger?: ReactNode; triggerTitle?: string; header?: (close: () => void) => ReactNode; note?: string; unavailable?: boolean; onOpen(): void; onSelect(model: string): void; openSignal?: number }) {
  const { t } = useI18n();
  const modelName = useModelName();
  const key = profile ?? "";
  // Pins are per host: the open agent's.
  const hostId = useComposerHost();
  // The Profile's current visibility wins over the runtime's list (a running Native may keep the catalogue it
  // started with); hidden here this session shows at once.
  const visibility = useProfileVisibility(hostId, profile);
  const { manual, legacy, legacyKey, save } = useModelArrangement(hostId, key, visibility.account);
  const [hiddenNow, setHiddenNow] = useState<ReadonlySet<string>>(new Set());
  const marked = listed.map((m) => {
    const id = m.id ?? m.model;
    const hidden = hiddenNow.has(m.model) || (visibility.overlay?.get(id) ?? visibility.overlay?.get(m.model) ?? m.hidden);
    const specialty = m.specialty ?? visibility.specialty.get(id);
    return hidden === m.hidden && specialty === m.specialty ? m : { ...m, hidden, specialty };
  });
  // Hidden rows (Profile page) are not offered, except the current model.
  const claude = marked.some(m => m.primary !== undefined);
  const menu = claude || manual ? null : modelMenu(marked, { current, order: visibility.order, pins: legacy });
  const automatic = menu?.models ?? orderedModels(marked.filter(m => !m.hidden || m.model === current),
    m => ({ id: m.id ?? m.model, isDefault: m.isDefault, primary: m.primary }), visibility.order);
  const rowId = (m: Item) => m.id ?? m.model;
  // A hidden current value remains selectable but must not displace a visible favorite.
  const models = manual ? [...arrangeModels(automatic.filter(m => !m.hidden), manual.ids, rowId), ...automatic.filter(m => m.hidden)] : automatic;
  const pins = manual ? models.filter(m => !m.hidden).slice(0, Math.min(PIN_MAX, manual.count)).map(m => m.model) : legacy;
  const primaries = claude ? models.filter((m) => m.primary).length : undefined;
  const split = menu ? null : splitPinned(models, pins, primaries ?? DEFAULT_PINNED);
  const pinned = menu ? menu.top : manual && !claude && models.length <= SMALL ? models : split!.pinned.slice(0, PIN_MAX);
  const pinnedCount = menu ? menu.pinnedCount : Math.min(PIN_MAX, split!.pinned.length);
  const rest = models.filter((m) => !pinned.includes(m));
  // The pin list an action edits: the stored pins, else what is shown pinned (auto top / Claude primaries), so the
  // first pin or move keeps the rows in view.
  const shownPins = pinned.slice(0, pinnedCount).map((m) => m.model);
  const basePins = pins ? pins.filter((p) => models.some((m) => m.model === p)) : shownPins;
  const isPinned = (m: Item) => pinned.indexOf(m) >= 0 && pinned.indexOf(m) < pinnedCount;
  const savePins = (next: string[]) => {
    if (!manual) return setUiPref("modelPins", withPins(getUiPrefs().modelPins, hostId, legacyKey, next));
    const sorted = arrangeModels(models.filter(m => !m.hidden), next, m => m.model);
    save(replaceModelSlots(manual.ids, sorted.map(rowId)), next.length === shownPins.length ? manual.count : next.length);
  };
  // Pinning a new model from an auto top keeps room for it.
  const togglePin = (model: string) => {
    const next = pinToggled(pins || basePins.includes(model) ? basePins : basePins.slice(0, PIN_MAX - 1), model);
    if (next) savePins(next);
  };
  const pinFull = (m: Item) => !isPinned(m) && !!pins && basePins.length >= PIN_MAX;
  const move = (model: string, delta: number) => savePins(pinMoved(basePins, model, delta));
  const hideModel = visibility.hide;
  const canHide = !!hideModel && !claude;
  const [error, setError] = useState<string | null>(null);
  const hide = (m: Item) => {
    setHiddenNow((s) => new Set([...s, m.model]));
    const label = modelName(m.model, m.displayName, profile);
    void hideModel!(m.id ?? m.model, t("agent-config.profile.modelHiddenToast", { model: label })).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : String(e));
    }).finally(() => setHiddenNow(s => new Set([...s].filter(x => x !== m.model))));
  };
  const [more, setMore] = useState(false);
  const [filter, setFilter] = useState("");
  const [openLines, setOpenLines] = useState<ReadonlySet<string>>(new Set());
  const [showSpecial, setShowSpecial] = useState(false);
  const [actions, setActions] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ model: string; before: string | null } | null>(null);
  const select = onSelect;

  const actionItem = (icon: ReactNode, text: string, run: () => void, opts: { disabled?: boolean; hint?: string; name: string }) => (
    <button key={opts.name} type="button" role="menuitem" data-model-action={opts.name} disabled={opts.disabled}
      onClick={() => { run(); setActions(null); }}
      className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2 disabled:opacity-50 disabled:hover:bg-transparent">
      <span className="mt-0.5 shrink-0 text-subtle">{icon}</span>
      <span className="min-w-0 flex-1">{text}{opts.hint && <span className="block text-xs text-subtle">{opts.hint}</span>}</span>
    </button>
  );
  const actionsMenu = (m: Item) => {
    const pinnedRow = isPinned(m);
    const at = shownPins.indexOf(m.model);
    return (
      <MenuFlyout className="w-56">
        <div data-model-actions={m.model}>
          {actionItem(pinnedRow ? <Icon name="unpin" /> : <Icon name="pin" />, t(pinnedRow ? "composer.model.unpin" : "composer.model.pin"), () => togglePin(m.model),
            { name: pinnedRow ? "unpin" : "pin", disabled: pinFull(m), hint: pinFull(m) ? t("composer.model.pinFull", { n: String(PIN_MAX) }) : undefined })}
          {pinnedRow && actionItem(<Icon name="send" />, t("composer.model.moveUp"), () => move(m.model, -1), { name: "up", disabled: at <= 0 })}
          {pinnedRow && actionItem(<Icon name="moveDown" />, t("composer.model.moveDown"), () => move(m.model, 1), { name: "down", disabled: at < 0 || at >= shownPins.length - 1 })}
          {canHide && <div className="my-1 border-t border-border" />}
          {canHide && actionItem(<Icon name="hide" />, t("composer.model.hide"), () => hide(m), { name: "hide", hint: t("composer.model.hideHint") })}
        </div>
      </MenuFlyout>
    );
  };

  const dragProps = (m: Item) => {
    if (!isPinned(m) || shownPins.length < 2) return {};
    const target = (e: DragEvent<HTMLDivElement>) => {
      const box = e.currentTarget.getBoundingClientRect();
      if (e.clientY < box.top + box.height / 2) return m.model;
      return shownPins[shownPins.indexOf(m.model) + 1] ?? null;
    };
    return {
      draggable: true,
      onDragStart: (e: DragEvent<HTMLDivElement>) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", m.model); setActions(null); setDrag({ model: m.model, before: null }); },
      onDragOver: (e: DragEvent<HTMLDivElement>) => { if (!drag) return; e.preventDefault(); const before = target(e); if (before !== drag.before) setDrag({ ...drag, before }); },
      onDrop: (e: DragEvent<HTMLDivElement>) => { if (!drag) return; e.preventDefault(); savePins(pinDropped(basePins, drag.model, target(e))); setDrag(null); },
      onDragEnd: () => setDrag(null),
    };
  };
  const onRowKey = (m: Item) => (e: ReactKeyboardEvent) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || !isPinned(m)) return;
    e.preventDefault();
    e.stopPropagation();
    move(m.model, e.key === "ArrowUp" ? -1 : 1);
  };

  const row = (m: Item, close: () => void, index: number | null, extra?: ReactNode) => {
    const shown = modelName(m.model, m.displayName, profile);
    const movable = isPinned(m) && shownPins.length > 1;
    const dropLine = drag && drag.model !== m.model && drag.before === m.model;
    const actionable = !manual || !m.hidden;
    const open = actionable && actions === m.model;
    return (
      <div key={m.model} data-model-row={m.model} data-model-pinned={isPinned(m) ? "" : undefined} {...dragProps(m)}
        onContextMenu={(e) => { if (!actionable) return; e.preventDefault(); setActions(m.model); }} onKeyDown={onRowKey(m)}
        className={`group relative flex items-center rounded-lg hover:bg-surface-2 ${open ? "bg-surface-2" : ""} ${drag?.model === m.model ? "opacity-50" : ""}`}>
        {dropLine && <span aria-hidden className="pointer-events-none absolute inset-x-2 -top-px h-0.5 rounded bg-accent" />}
        {movable && <Icon name="dragHandle" size="xs" className="absolute left-0.5 cursor-grab text-subtle opacity-0 group-hover:opacity-100" />}
        <button
          onClick={() => {
            select(m.model);
            close();
          }}
          title={movable ? t("composer.model.moveKeys") : undefined}
          className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-1.5 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className={`block text-sm ${index === null ? "[overflow-wrap:anywhere]" : "truncate"}`} title={rawIdTitle(m.model, shown)}>{shown}{m.tag && <Tag className="ml-1.5 align-middle" data-model-tag="">{m.tag}</Tag>}</span>
            {m.description && <span className="block text-xs text-subtle">{m.description}</span>}
          </span>
          <span className="flex w-3 justify-center text-accent">{m.model === current && <Icon name="checked" size="xs" />}</span>
          {index !== null && <span className={`w-3 text-right text-xs text-subtle ${open ? "hidden" : "group-hover:hidden group-focus-within:hidden"}`}>{index < 9 ? index + 1 : ""}</span>}
        </button>
        {extra}
        {actionable && <button
          type="button"
          onClick={() => setActions(open ? null : m.model)}
          aria-label={t("composer.model.actions", { model: shown })}
          aria-haspopup="menu"
          aria-expanded={open}
          data-tip={t("composer.model.actions", { model: shown })}
          data-model-actions-button=""
          className={`mr-1.5 rounded p-1 text-subtle hover:bg-hover hover:text-foreground focus-visible:opacity-100 ${open ? "block" : index !== null ? "hidden group-hover:block group-focus-within:block" : "opacity-0 group-hover:opacity-100"}`}
        >
          <Icon name="more" size="xs" />
        </button>}
        {open && actionsMenu(m)}
      </div>
    );
  };

  const lineRows = (line: MenuLine<Item>, close: () => void) => {
    // A pinned row is up front, not here: the next of its line leads instead.
    const [main, ...older] = [line.main, ...line.older].filter((m) => !pinned.includes(m));
    if (!main) return null;
    const open = openLines.has(line.main.model);
    const chip = older.length > 0 && (
      <button data-model-older="" title={t("composer.model.older", { n: String(older.length) })}
        onClick={() => setOpenLines((s) => { const n = new Set(s); if (open) n.delete(line.main.model); else n.add(line.main.model); return n; })}
        className={`mr-0.5 flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-xs hover:bg-hover ${open ? "text-foreground" : "text-subtle"}`}>
        +{older.length}{open ? <Icon name="expand" size="xs" /> : <Icon name="collapsed" size="xs" />}
      </button>
    );
    return (
      <div key={line.main.model} data-model-line={line.main.model}>
        {row(main, close, null, chip)}
        {open && <div className="ml-3 border-l border-border/60 pl-1">{older.map((m) => row(m, close, null))}</div>}
      </div>
    );
  };
  const manage = (close: () => void) => canHide && (
    <button data-model-manage="" onClick={() => { close(); openSettingsShelf({ tab: "profiles", profile: profile!, sub: "models" }); }} className="mt-1 flex w-full items-center border-t border-border px-2.5 pt-2 pb-1.5 text-left text-xs text-subtle hover:text-foreground">
      {t("composer.model.manage")}
    </button>
  );
  const moreBody = (close: () => void) => {
    if (!menu && !manual) return rest.map((m) => row(m, close, null));
    const q = filter.trim().toLowerCase();
    const head = rest.length > 12 && (
      <input autoFocus value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("composer.model.filter")} data-model-filter=""
        className="mb-1 w-full rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" onKeyDown={(e) => e.stopPropagation()} />
    );
    if (q) {
      const hits = rest.filter((m) => `${m.model} ${modelName(m.model, m.displayName, profile)}`.toLowerCase().includes(q));
      return <>{head}{hits.length ? hits.map((m) => row(m, close, null)) : <p className="px-2.5 py-1.5 text-xs text-subtle">{t("composer.model.noMatch")}</p>}</>;
    }
    if (!menu) return <>{head}{rest.map(m => row(m, close, null))}{manage(close)}</>;
    const groups = menu.groups.filter((g) => g.lines.some((l) => [l.main, ...l.older].some((m) => !pinned.includes(m))));
    const special = menu.specialised.filter((m) => !pinned.includes(m));
    return (
      <>
        {head}
        {groups.map((g) => (
          <div key={g.lines[0]!.main.model} data-model-group={g.stem}>
            {groups.length > 1 && <div className="px-2.5 pt-2 pb-0.5 text-xs text-subtle">{g.stem}</div>}
            {g.lines.map((l) => lineRows(l, close))}
          </div>
        ))}
        {special.length > 0 && (
          <div className="mt-1 border-t border-border pt-1" data-model-specialised="">
            <button onClick={() => setShowSpecial(!showSpecial)} className="flex w-full items-center gap-1 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-surface-2">
              {showSpecial ? <Icon name="expand" className="text-subtle" /> : <Icon name="collapsed" className="text-subtle" />}
              <span className="flex-1">{t("composer.model.specialised")}<span className="block text-xs text-subtle">{t("composer.model.specialisedHint")}</span></span>
              <span className="text-xs text-subtle">{special.length}</span>
            </button>
            {showSpecial && special.map((m) => row(m, close, null))}
          </div>
        )}
        {manage(close)}
      </>
    );
  };

  return (
    <Popover
      align="right"
      width="w-80"
      openSignal={openSignal}
      onOpen={() => {
        setMore(false);
        setFilter("");
        setActions(null);
        setError(null);
        visibility.refresh();
        onOpen();
      }}
      trigger={<span className={unavailable ? "inline-flex min-w-0 items-center gap-1 text-warn" : "contents"} data-model-unlisted={unavailable ? "" : undefined}>
        {unavailable && <Icon name="warning" size="xs" className="shrink-0" />}{trigger ?? <span>{label}</span>}
        {unavailable && <span className="sr-only">{t("composer.model.chooseAvailable")}</span>}
      </span>}
      triggerTitle={unavailable ? `${t("composer.model.unlisted")}\n${t("composer.model.chooseAvailable")}` : triggerTitle}
      triggerLabel={unavailable ? t("composer.model.chooseAvailable") : undefined}
      onKey={(e, close) => {
        if (!/^[1-9]$/.test(e.key)) return false;
        const m = pinned[Number(e.key) - 1];
        if (!m) return false;
        select(m.model);
        close();
        return true;
      }}
    >
      {(close) => (
        <>
          {header?.(close)}
          {unavailable && current && <div data-model-unavailable aria-disabled="true" className="mb-1 border-b border-border px-2.5 py-2 text-warn" title={t("composer.model.unlisted")}>
            <span className="block break-all text-sm">{current}</span>
            <span className="block text-xs">{t("composer.model.unavailable")}</span>
          </div>}
          <div className="px-2.5 pt-1.5 pb-1 text-xs text-subtle">{t("composer.modelTitle")}</div>
          {/* A drop below the last pinned row puts the dragged one last. */}
          <div data-model-top="" onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={(e) => { if (drag && e.target === e.currentTarget) { savePins(pinDropped(basePins, drag.model, null)); setDrag(null); } }}>
            {pinned.map((m, i) => row(m, close, i))}
          </div>
          {note && <p className="px-2.5 py-1.5 text-xs text-subtle" data-model-note="">{note}</p>}
          {pinned.length === 0 && !(note && models.length === 0) && <p className="px-2.5 py-1.5 text-xs text-subtle">{t("composer.model.noPins")}</p>}
          {error && <p className="px-2.5 py-1.5 text-xs text-warn" data-model-error="">{error}</p>}
          {rest.length > 0 && (
            <div className="relative mt-1 border-t border-border pt-1" onMouseEnter={() => setMore(true)} onMouseLeave={() => setMore(false)}>
              <button onClick={() => setMore(!more)} className={`flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-surface-2 ${more ? "bg-surface-2" : ""}`}>
                <span className="flex-1">{t("composer.model.more")}</span>
                <span className="mr-1 text-xs text-subtle">{rest.length}</span>
                <Icon name="collapsed" className="text-subtle" />
              </button>
              {more && (
                <MenuFlyout align="bottom" className="w-80">{moreBody(close)}</MenuFlyout>
              )}
            </div>
          )}
          {!rest.length && (menu || manual) && manage(close)}
        </>
      )}
    </Popover>
  );
}
