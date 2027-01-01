import { isImeComposing } from "../lib/ime";
import { isEditableTarget } from "../lib/escInterrupt";
import { QuickChatPromoteDialog } from "./QuickChatPromoteDialog";
import { AgentMcpDialog } from "./AgentMcpDialog";
// Renders the global context menu and confirm / prompt dialogs (state in lib/contextMenu.ts).
import { createContext, memo, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { createPortal } from "react-dom";
import { translate, useI18n } from "../i18n";
import { ARMED_COUNTDOWN, ARMED_TIMEOUT_MS, showArmedExpired } from "../lib/armedConfirm";
import { closeDialog, closeMenu, normalizeEntries, runAction, selectStep, useOverlayState, watchMenuDismiss, type DialogCheck, type MenuAction, type MenuToggle } from "../lib/contextMenu";
import { foretellAfterDelay, setForetell } from "../lib/foretell";
import { MenuFlyout } from "./MenuFlyout";
import { MENU_ROW } from "../lib/menuRow";
import { MenuSeparator } from "./MenuParts";
import { floatAround, placeTip } from "../lib/tips";
import { MenuLayersContext, findMenuLayerElement, menuFlyoutRows, menuLayerContains, useMenuLayer, useMenuLayers } from "../lib/menuLayers";
import { AgentInfoDialog } from "./AgentInfoDialog";
import { FolderLookDialog } from "./FolderLookDialog";
import { SidebarViewDialog } from "./SidebarViewDialog";
import { StopIdleDialog } from "./StopIdleDialog";
import { UninstallDialog } from "./UninstallDialog";
import { openUninstallDialog, uninstallRequested } from "../lib/uninstallDialog";
import { ProjectDeleteDialog } from "./ProjectDeleteDialog";
import { BatchModelDialog } from "./BatchModelDialog";
import { useWorkflowStepDialog } from "../lib/workflowStepDialog";
import { lazyPage } from "../lib/lazyPage";
import { FolderBrowser } from "./FolderBrowser";
import { OwnerLayer } from "./OwnerLayer";
import { NativeDialogSurface } from "./NativeDialogSurface";
import { OwnerDocumentContext, useOwnerDocument, useOwnerWindow } from "../lib/ownerContext";
import { useStaggeredCount } from "../lib/useStagger";
import { InfoMark } from "./InfoMark";
import { btn } from "./Button";
import { Toggle } from "./settings/Form";
import { isElement } from "../lib/ownerWindow";
import { dialogPanel, dialogScrim } from "../lib/dialogShell";
import { useNativeOverlay } from "../lib/nativeOverlayLayer";

/** The rows' on / off buttons (MenuToggle), flipped by a click or by Space on the active row. */
interface Toggles {
  on(toggle: MenuToggle): boolean;
  flip(toggle: MenuToggle): void;
}
const TogglesContext = createContext<Toggles | null>(null);

function ContextMenuView({ x, y, items, above, minWidth, trigger }: { x: number; y: number; items: (MenuAction | "separator")[]; above?: boolean; minWidth?: number; trigger?: HTMLElement }) {
  const ref = useRef<HTMLDivElement>(null);
  const layers = useMenuLayers();
  // The window it opened in (a desk window's menu renders and listens there; components/OwnerLayer).
  const win = useOwnerWindow();
  const doc = win.document;
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const portal = useNativeOverlay(pos !== null, ref, "keyboard");
  const menuWindow = portal?.layer.win ?? win;
  const menuDoc = portal?.layer.root.ownerDocument ?? doc;
  useMenuLayer(ref, layers, true, portal?.layer.root);
  // Eligibility checks may insert a row. Keep keyboard focus on the same
  // action, rather than accidentally selecting whichever row takes its index.
  const [activeItem, setActiveItem] = useState<MenuAction | null>(null);
  const active = activeItem ? items.indexOf(activeItem) : -1;
  const setActive = (index: number) => {
    const item = items[index];
    setActiveItem(item && item !== "separator" ? item : null);
  };
  // Keyboard focus is inside the active row's flyout (→ entered it, ← leaves it).
  const [inFlyout, setInFlyout] = useState(false);
  const [flyoutClosed, setFlyoutClosed] = useState(false);
  // The `armed` row waiting for its second click (any menu level); disarms by itself.
  const [armed, setArmed] = useState<MenuAction | null>(null);
  // `prepare` rows: the text the row armed with, and a busy / 「没有…」 note on a row (see lib/contextMenu `prepare`).
  const [armedText, setArmedText] = useState<string | null>(null);
  const [note, setNote] = useState<RowNote | null>(null);
  const alive = useRef(true);
  // Set again on mount: StrictMode's dev remount runs the cleanup once, which left every `prepare` row on 查看中….
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const [flipped, setFlipped] = useState<ReadonlyMap<MenuToggle, boolean>>(new Map());
  const toggles: Toggles = {
    on: (toggle) => flipped.get(toggle) ?? toggle.on,
    flip(toggle) {
      const next = !(flipped.get(toggle) ?? toggle.on);
      setFlipped((m) => new Map(m).set(toggle, next));
      toggle.onToggle(next);
    },
  };
  const select = (item: MenuAction) => {
    if (item.prepare && !item.disabled && armed !== item) {
      if (note?.busy) return;
      setNote({ item, text: item.preparing ?? item.label, busy: true });
      void item.prepare().then(
        (r) => {
          if (!alive.current) return;
          if ("armed" in r) {
            setNote(null);
            setArmedText(r.armed);
            setArmed(item);
          } else {
            setNote({ item, text: r.empty, busy: false });
            setTimeout(() => alive.current && setNote((n) => (n?.item === item ? null : n)), 2500);
          }
        },
        () => alive.current && setNote(null),
      );
    } else if (selectStep(item, armed) === "arm") {
      setArmedText(null);
      setArmed(item);
    } else void runAction(item);
  };
  // Same as lib/armedConfirm's useArmed: Esc disarms (and leaves the menu open); running out leaves
  // the 「未开始」 note by the row (design 013).
  useEffect(() => {
    if (!armed) return;
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setArmed(null);
    };
    menuWindow.addEventListener("keydown", onKey, true);
    const timer = setTimeout(() => {
      const row = findMenuLayerElement(layers, "[data-armed]");
      if (row) showArmedExpired(row.getBoundingClientRect(), row.ownerDocument);
      setArmed(null);
    }, ARMED_TIMEOUT_MS);
    return () => {
      menuWindow.removeEventListener("keydown", onKey, true);
      clearTimeout(timer);
    };
  }, [armed, menuWindow, layers]);
  const enabled = (item: MenuAction | "separator", index: number) =>
    item !== "separator" && !item.disabled && !item.note && (!item.renderLive || ref.current?.querySelector<HTMLButtonElement>(`[data-menu-index="${index}"]`)?.disabled === false);

  // Keep the menu inside the window (an armed row may widen it); `above`: y is the bottom edge.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const top = above ? y - height : y;
    setPos({ left: Math.max(4, Math.min(x, win.innerWidth - width - 4)), top: Math.max(4, Math.min(top, win.innerHeight - height - 4)) });
  }, [x, y, above, armed, win]);

  /** The enabled rows of the open flyout (item submenu or custom flyout), in order. */
  const flyoutRows = () => menuFlyoutRows(layers);
  const opensFlyout = (item: MenuAction | "separator" | undefined) => !!item && item !== "separator" && !item.disabled && (!!item.submenu || item.flyout !== undefined);

  useLayoutEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!trigger?.contains(e.target as Node) && !menuLayerContains(layers, e.target)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key === "Escape") {
        closeMenu();
        return;
      }
      // A held key's auto-repeat never selects: the first Enter arms a row, confirming (删除, 允许 iPad 访问…) takes a
      // second, separate press. Also stops the focused flyout button's native activation. Held Space in a text field
      // (flyout search) still types.
      if (e.repeat && (e.key === "Enter" || (e.key === " " && !isEditableTarget(e.target)))) {
        e.preventDefault();
        return;
      }
      if (inFlyout) {
        const rows = flyoutRows();
        const at = rows.indexOf(menuDoc.activeElement as HTMLElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          if (!rows.length) return;
          rows[e.key === "ArrowDown" ? (at + 1) % rows.length : (at - 1 + rows.length) % rows.length]?.focus();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          setInFlyout(false);
          setFlyoutClosed(true);
          ref.current?.querySelector<HTMLElement>(`[data-menu-index="${active}"]`)?.focus();
        } else if ((e.key === "Enter" || e.key === " ") && at >= 0) {
          e.preventDefault();
          rows[at]!.click();
        }
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const actions = items.map((item, i) => ({ item, i })).filter(({ item, i }) => enabled(item, i));
        const at = actions.findIndex((a) => a.i === active);
        const next = e.key === "ArrowDown" ? (at + 1) % actions.length : (at - 1 + actions.length) % actions.length;
        setActive(actions[next]?.i ?? -1);
      } else if (active >= 0 && !enabled(items[active]!, active)) {
        if (e.key === "Enter" || e.key === " ") e.preventDefault();
      } else if ((e.key === "ArrowRight" || e.key === "Enter") && active >= 0 && opensFlyout(items[active])) {
        e.preventDefault();
        setFlyoutClosed(false);
        setInFlyout(true);
        // The flyout mounts with the active row; focus its first row once it is there.
        win.requestAnimationFrame(() => (findMenuLayerElement(layers, '[data-menu-search]') ?? flyoutRows()[0])?.focus());
      } else if (e.key === "Enter" && active >= 0) {
        e.preventDefault();
        select(items[active] as MenuAction);
      } else if (e.key === " " && active >= 0) {
        // Space flips the active row's on / off button (e.g. pin), the menu stays open.
        const toggle = (items[active] as MenuAction).toggle;
        if (toggle && !(items[active] as MenuAction).disabled) {
          e.preventDefault();
          toggles.flip(toggle);
        }
      }
    };
    doc.addEventListener("mousedown", onDown, true);
    menuDoc.addEventListener("keydown", onKey);
    // Not on any `scroll`: a streaming timeline scrolls itself to the bottom (lib/contextMenu.ts).
    const unwatch = watchMenuDismiss(() => ref.current, closeMenu, menuWindow, target => menuLayerContains(layers, target));
    return () => {
      doc.removeEventListener("mousedown", onDown, true);
      menuDoc.removeEventListener("keydown", onKey);
      unwatch();
    };
  });

  const content = (
    <div
      ref={ref}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      className="float fixed z-[160] min-w-48 p-1 text-ui"
      style={{ ...(pos ?? { left: x, top: y }), minWidth }}
    >
      <MenuLayersContext.Provider value={layers}><TogglesContext.Provider value={toggles}>
      <MenuItems
        items={items}
        active={active}
        flyoutClosed={flyoutClosed}
        setActive={(i) => {
          setFlyoutClosed(false);
          if (i !== active) setInFlyout(false);
          setActive(i);
        }}
        armed={armed}
        select={select}
        shown={{ armedText, note }}
      />
      </TogglesContext.Provider></MenuLayersContext.Provider>
    </div>
  );
  // In the window itself the menu goes to the end of <body> as it opens, so on the shared float tier (160) it sits
  // above a gutter popover portaled there before it (要处理's 「…」 and right-click menus were drawn under it).
  return portal
    ? createPortal(<OwnerDocumentContext.Provider value={menuDoc}>{content}</OwnerDocumentContext.Provider>, portal.layer.root)
    : createPortal(content, doc.body);
}

/** 动作预告 of the active row (hover or arrows), after the usual delay; gone when another row / nothing is active or the menu closes. */
function useRowForetell(items: (MenuAction | "separator")[], active: number): void {
  const owner = useRef<object>({}).current;
  const item = items[active];
  const row = item && item !== "separator" && !item.disabled && item.foretell ? item : null;
  const doc = useOwnerDocument();
  useEffect(() => {
    if (!row) return;
    const cancel = foretellAfterDelay(owner, row.foretell!(), doc === document ? null : doc);
    return () => {
      cancel();
      setForetell(owner, null);
    };
  }, [row, owner, doc]);
}

/** A row's busy / empty note while a `prepare` runs (lib/contextMenu). */
interface RowNote {
  item: MenuAction;
  text: string;
  busy: boolean;
}

interface Arming {
  armed: MenuAction | null;
  select(item: MenuAction): void;
  shown: { armedText: string | null; note: RowNote | null };
}

/** Rows of one menu level; a row with `submenu` / `flyout` opens it beside itself while it is the active row. */
function MenuItems({ items, active, setActive, armed, select, shown, flyoutClosed = false }: { items: (MenuAction | "separator")[]; active: number; setActive(i: number): void; flyoutClosed?: boolean } & Arming) {
  useRowForetell(items, active);
  const base = useId();
  // Long menus (an agent submenu of hundreds, each with its avatar): row icons mount in steps (lib/useStagger).
  const icons = useStaggeredCount(items.length);
  return (
    <>
      {items.map((item, i) =>
        item === "separator" ? (
          <MenuSeparator key={i} />
        ) : item.note ? (
          item.labelNode ? (
            <div key={i} className="max-w-72 px-2.5 py-1.5">{item.labelNode}</div>
          ) : (
            <div key={i} className="max-w-96 px-2.5 py-1.5 text-xs break-all text-muted select-text">
              {item.label}
              {item.hint && <div className="mt-0.5 break-normal text-subtle">{item.hint}</div>}
            </div>
          )
        ) : (
          <MenuEntryRow key={i} item={item} i={i} base={base} showIcon={i < icons} active={active === i} flyoutClosed={flyoutClosed} setActive={setActive} armed={armed} select={select} shown={shown} />
        ),
      )}
    </>
  );
}

/**
 * A menu row's ⓘ note (design 040 §2.1): the one tip look, beside the menu — outside its edge, level with the row —
 * so it never covers the rows below. In the owner window's body: the menu's fade-in transform would carry it along.
 */
function MenuInfoTip({ row: rowRef, children }: { row: { current: HTMLElement | null }; children: ReactNode }) {
  const win = useOwnerWindow();
  const tip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; side: string } | null>(null);
  useLayoutEffect(() => {
    const row = rowRef.current;
    const box = tip.current?.getBoundingClientRect();
    if (!row || !box) return;
    const menu = floatAround(row)?.getBoundingClientRect() ?? null;
    setAt(placeTip(row.getBoundingClientRect(), { width: box.width, height: box.height }, { width: win.innerWidth, height: win.innerHeight }, { float: menu }));
  }, [rowRef, win, children]);
  return createPortal(
    <div ref={tip} role="tooltip" aria-hidden data-menu-info-tip="" data-side={at?.side} className="tip fixed z-[180] w-max" style={{ left: at?.left ?? -9999, top: at?.top ?? -9999 }}>
      {children}
    </div>,
    win.document.body,
  );
}

type MenuRowProps = {
  item: MenuAction; i: number; base: string; showIcon?: boolean; active: boolean; flyoutClosed: boolean; setActive(i: number): void;
} & Arming;

function MenuEntryRow(props: MenuRowProps) {
  const { item } = props;
  if (!item.renderLive) return <MenuRow {...props} />;
  return item.renderLive((labelNode, reason) => (
    <MenuRow {...props} labelNode={labelNode} item={reason ? { ...item, disabled: true, info: reason } : item} />
  ));
}

/** Only the old and new active rows change while moving through a long submenu. */
const MenuRow = memo(function MenuRow({ item, labelNode = item.labelNode, i, base, showIcon = true, active, flyoutClosed, setActive, armed, select, shown }: MenuRowProps & { labelNode?: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  // A disabled row's reason (`title`) is its ⓘ too (owner 2026-11-05: why 分叉 is grey), shown on hover like any ⓘ.
  // While greyed it leads, then the row's own ⓘ on the next line (as 暂停项目 joins its lines): why it can't be used
  // first, what it does still there (e.g. 运行 › keeps its per-host summary).
  const info = item.disabled && item.title ? [item.title, item.info !== item.title && item.info].filter(Boolean).join("\n") : item.info;
  return (
    // The tip sits on the wrapper: a disabled button gets no hover. In a float, it goes outside the menu's edge.
    <div ref={row} className="relative" data-tip={info ? undefined : item.title} onMouseEnter={() => setActive(i)}>
      <button
        role="menuitem"
        data-menu-index={i}
        aria-haspopup={item.submenu || item.flyout !== undefined ? "menu" : undefined}
        aria-expanded={item.submenu || item.flyout !== undefined ? active && !flyoutClosed : undefined}
        disabled={item.disabled}
        aria-describedby={info ? `${base}-${i}` : undefined}
        data-armed={armed === item || undefined}
        onClick={() => (item.submenu || item.flyout !== undefined ? setActive(i) : select(item))}
        // Armed keeps the danger face while focused (it always is, after its first click): no focus:bg-* with it.
        className={`${MENU_ROW} ${
          armed === item ? `${ARMED_COUNTDOWN} ${item.armedTone === "accent" ? "bg-accent text-on-accent" : "bg-danger-solid text-white"}` : `press focus:bg-surface-2 ${active && !item.disabled ? "bg-surface-2" : ""} ${item.danger ? "text-danger" : ""}`
        }`}
      >
        {/* A rich row without an icon (e.g. the identity menu's avatar header) starts at the left edge. */}
        {(item.icon || !labelNode) && <span className={`flex min-w-4 shrink-0 justify-center ${armed === item ? (item.armedTone === "accent" ? "text-on-accent" : "text-white") : "text-muted"}`}>{showIcon && item.icon}</span>}
        {armed === item ? (
          <span className="max-w-80 min-w-0 flex-1" role="alert">
            {shown.armedText ?? item.armed}
          </span>
        ) : shown.note?.item === item ? (
          <span className={`min-w-0 flex-1 truncate text-muted ${shown.note.busy ? "animate-pulse" : ""}`} role="status">
            {shown.note.text}
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate">{labelNode ?? item.label}</span>
        )}
        {info && armed !== item && <Icon name="info" data-menu-info="" className={`shrink-0 ${active ? "text-muted" : "text-subtle"}`} />}
        {item.hint && armed !== item && (
          <span className="inline-flex items-center gap-0.5 text-xs text-subtle">
            {item.attention && <Icon name="warning" size="xs" data-menu-attention="" />}
            {item.hint}
          </span>
        )}
        {item.checked && armed !== item && <Icon name="checked" size="sm" data-menu-checked="" className="text-subtle" />}
        {(item.submenu || item.flyout !== undefined) && <Icon name="collapsed" className="shrink-0 text-subtle" />}
        {item.toggle && <span aria-hidden className="w-6 shrink-0" />}
      </button>
      {info && (
        <>
          <span id={`${base}-${i}`} className="sr-only">{info}</span>
          {active && armed !== item && (
            <MenuInfoTip row={row}>{info}</MenuInfoTip>
          )}
        </>
      )}
      {item.toggle && !item.disabled && <MenuToggleButton toggle={item.toggle} />}
      {item.submenu && active && !flyoutClosed && !item.disabled && <Submenu entries={item.submenu} armed={armed} select={select} shown={shown} />}
      {item.flyout !== undefined && active && !flyoutClosed && !item.disabled && <MenuFlyout>{item.flyout}</MenuFlyout>}
    </div>
  );
});

/** The row's trailing on / off button (lib/contextMenu MenuToggle): flips in place, the menu stays open. */
function MenuToggleButton({ toggle }: { toggle: MenuToggle }) {
  const toggles = useContext(TogglesContext);
  const on = toggles?.on(toggle) ?? toggle.on;
  const label = on ? toggle.onLabel : toggle.offLabel;
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      data-menu-toggle
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (toggles) toggles.flip(toggle);
        else toggle.onToggle(!on);
      }}
      className={`absolute top-1/2 right-1.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md press hover:bg-hover ${on ? "text-accent" : "text-subtle opacity-60 hover:opacity-100"}`}
    >
      {on ? toggle.onIcon : toggle.offIcon}
    </button>
  );
}

function Submenu({ entries, armed, select, shown }: { entries: NonNullable<MenuAction["submenu"]> } & Arming) {
  const [active, setActive] = useState(-1);
  const [loaded, setLoaded] = useState<{ source: typeof entries; items: (MenuAction | "separator")[] } | null>(null);
  useEffect(() => {
    if (typeof entries !== "function") return;
    let alive = true;
    void (async () => {
      try {
        const resolved = await entries();
        if (!alive) return;
        const result = normalizeEntries(resolved);
        const checked = await Promise.all(result.map(async (item) => {
          if (item === "separator" || !item.available) return item;
          try { return await item.available() ? item : null; }
          catch { return null; }
        }));
        if (alive) setLoaded({ source: entries, items: normalizeEntries(checked) });
      } catch (error) {
        if (alive) setLoaded({ source: entries, items: [{ label: error instanceof Error ? error.message : String(error), disabled: true, note: true, onSelect() {} }] });
      }
    })();
    return () => { alive = false; };
  }, [entries]);
  const items = useMemo(() => {
    if (typeof entries !== "function") return normalizeEntries(entries);
    if (loaded?.source !== entries) return [{ label: translate("sidebar.hostLoading"), disabled: true, note: true, onSelect() {} }];
    return loaded.items.length ? loaded.items : [{ label: "—", disabled: true, note: true, onSelect() {} }];
  }, [entries, loaded]);
  if (items.length === 0) return null;
  return (
    <MenuFlyout>
      <MenuItems items={items} active={active} setActive={setActive} armed={armed} select={select} shown={shown} />
    </MenuFlyout>
  );
}

/**
 * The optional on/off choice of a confirm / prompt dialog (「同时归档主管」…): one on/off option is a switch (owner
 * 2026-12-23), the label text toggles it too. Writes its state back into `check.checked`. The detail under it (e.g.
 * 「归档会中断当前回合」) is the switch's description, so a screen reader hears the consequence on focus.
 */
function DialogCheckbox({ check }: { check: DialogCheck }) {
  const [on, setOn] = useState(check.checked);
  const detailId = useId();
  return (
    <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm" data-dialog-check="">
      <span className="mt-0.5 flex shrink-0">
        <Toggle
          size="sm"
          checked={on}
          label={check.label}
          aria-describedby={check.detail ? detailId : undefined}
          onChange={(v) => {
            check.checked = v;
            setOn(v);
          }}
        />
      </span>
      <span className="min-w-0">
        <span className="block">{check.label}{check.info && <span data-dialog-check-info="" onClick={(e) => e.preventDefault()}><InfoMark text={check.info} className="ml-1 align-middle" /></span>}</span>
        {check.detail && <span id={detailId} className={`mt-0.5 block text-xs whitespace-pre-wrap ${on ? "text-muted" : "text-subtle opacity-60"}`}>{check.detail}</span>}
      </span>
    </label>
  );
}

function PromptView({ title, initial, placeholder, multiline, preservePastedLines, maxLength, validate, hint, check, expect, mismatch, danger, okLabel, resolve }: { title: string; initial: string; placeholder?: string; multiline?: boolean; preservePastedLines?: boolean; maxLength?: number; validate?: (value: string) => string | null; hint?: string; check?: DialogCheck; expect?: string; mismatch?: string; danger?: boolean; okLabel?: string; resolve(v: string | null): void }) {
  const { t } = useI18n();
  const [value, setValue] = useState(initial);
  // A typed confirmation that does not match stays open with the note (the owner corrects it, not starts over).
  const [wrong, setWrong] = useState(false);
  const invalid = validate?.(value);
  const done = (v: string | null) => {
    if (v !== null && invalid) return;
    if (v !== null && expect !== undefined && v !== expect) {
      setWrong(true);
      return;
    }
    closeDialog();
    resolve(v);
  };
  const field = {
    autoFocus: true,
    value,
    placeholder,
    maxLength,
    onChange: (e: { target: { value: string } }) => { setValue(e.target.value); setWrong(false); },
    onFocus: (e: { target: HTMLInputElement | HTMLTextAreaElement }) => e.target.select(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key === "Escape") done(null);
      else if (e.key === "Enter" && (!multiline || e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        done(value);
      }
    },
    className: "w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-accent",
  };
  return (
    <>
      <div className="mb-3 text-sm font-medium">{title}</div>
      {multiline || preservePastedLines ? <textarea rows={multiline ? 4 : 1} {...field} /> : <input {...field} />}
      {hint && !invalid && <div className="mt-1.5 text-xs text-subtle">{hint}</div>}
      {invalid && <div role="alert" className="mt-1.5 text-xs text-danger-text">{invalid}</div>}
      {wrong && <div role="alert" data-testid="prompt-mismatch" className="mt-1.5 text-xs text-danger">{mismatch ?? t("dialog.typeMismatch")}</div>}
      {check && <DialogCheckbox check={check} />}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={() => done(null)} className={btn({ variant: "ghost" })}>
          {t("dialog.cancel")}
        </button>
        <button onClick={() => done(value)} disabled={!!invalid} data-dialog-ok="" data-danger={danger ? "" : undefined} className={btn({ variant: "primary", danger })}>
          {okLabel ?? t("dialog.ok")}
        </button>
      </div>
    </>
  );
}

function ConfirmView({ message, danger, notice, safe, labels, check, resolve }: { message: string; danger: boolean; notice?: boolean; safe?: boolean; labels?: { ok: string; cancel: string }; check?: DialogCheck; resolve(ok: boolean): void }) {
  const { t } = useI18n();
  const doc = useOwnerDocument();
  const done = (ok: boolean) => {
    closeDialog();
    resolve(ok);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key === "Escape") done(false);
      // Enter on the dialog's own switch (「同时归档主管」…) or its (i) is that control's key: it toggles / opens, never
      // confirms with the old value (review 2026-12-23 P2: Enter there archived the Director instead of switching it off).
      else if (e.key === "Enter" && isElement(e.target) && e.target.closest("[data-dialog-check]")) return;
      // A permanent delete (safe): Enter activates the focused button only (取消 first), never confirms by itself.
      // Enter confirms here, so its default (the keypress / click on whatever has the focus next) must not follow:
      // the closing dialog gives the focus back to its opener (review 2026-12-18 P1).
      else if (e.key === "Enter" && !safe) {
        e.preventDefault();
        done(true);
      }
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  });
  return (
    <>
      <p className="text-sm whitespace-pre-wrap">{message}</p>
      {check && <DialogCheckbox check={check} />}
      <div className="mt-4 flex justify-end gap-2">
        {!notice && (
          <button autoFocus={safe} data-dialog-cancel="" onClick={() => done(false)} className={btn({ variant: "ghost" })}>
            {labels?.cancel ?? t("dialog.cancel")}
          </button>
        )}
        <button autoFocus={!safe} data-dialog-ok="" onClick={() => done(true)} className={btn({ variant: "primary", danger })}>
          {notice ? t("dialog.ok") : (labels?.ok ?? t("dialog.confirm"))}
        </button>
      </div>
    </>
  );
}

function ConfirmSurface({ native, children, onDismiss }: { native: boolean; children: ReactNode; onDismiss(): void }) {
  if (native) return <NativeDialogSurface onDismiss={onDismiss}>{children}</NativeDialogSurface>;
  return <div {...dialogScrim({ onDismiss })}>{children}</div>;
}

// 工作流步骤待确认 loads on first open (it reads the 需要你 view and the store; the overlay layer stays light).
const WorkflowStepApprovals = lazyPage(() => import("./WorkflowStepApprovals").then((m) => m.WorkflowStepApprovals));
function WorkflowStepApprovalsGate() {
  return useWorkflowStepDialog() ? <WorkflowStepApprovals /> : null;
}

export function Overlays() {
  const { menu, dialog, dialogDoc } = useOverlayState();
  // Windows 「设置 → 应用 → 卸载」 starts the app with `?uninstall=1`: open 卸载 cutex at once.
  useEffect(() => { if (uninstallRequested(window.location.search)) openUninstallDialog(); }, []);
  return (
    <>
      {/* In the window each was opened from (a desk window's menu / dialog renders in its document). */}
      {menu && <OwnerLayer doc={menu.doc}><ContextMenuView key={`${menu.x},${menu.y}`} {...menu} /></OwnerLayer>}
      {/* 停止空闲的智能体 (design 031): its own state (lib/stopIdle). */}
      <StopIdleDialog />
      {/* 卸载 cutex (docs/deploy/UNINSTALL.md): its own state (lib/uninstallDialog). */}
      <UninstallDialog />
      <ProjectDeleteDialog />
      {/* 批量换模型 (owner 2026-11-18): its own state (lib/batchModel). */}
      <BatchModelDialog />
      {/* 工作流步骤待确认 (cutex r349): its own state (lib/workflowStepDialog). */}
      <WorkflowStepApprovalsGate />
      {dialog && (
        <OwnerLayer doc={dialogDoc}>
        <ConfirmSurface native={dialog.kind === "confirm" && !dialog.danger && !dialog.check && !dialog.safe}
          onDismiss={() => { if (dialog.kind === "confirm") dialog.resolve(false); else dialog.resolve(null); closeDialog(); }}>
          {/* role: Esc anywhere else stops the running turn unless a dialog is open (lib/escInterrupt). */}
          <div role="dialog" aria-modal="true" className={dialog.kind === "agentInfo"
            // 编辑信息 (owner 2026-12-18): two columns at 48rem; it scrolls its own body and keeps 确定 at the bottom.
            ? dialogPanel({ width: null, scroll: false, className: "flex w-[48rem] flex-col overflow-hidden" })
            : dialogPanel({ width: dialog.kind === "folder" ? null : dialog.kind === "agentMcp" ? "md" : "sm", className: dialog.kind === "folder" ? "w-[34rem] p-4" : "p-4" })}>
            {dialog.kind === "confirm" ? (
              <ConfirmView {...dialog} />
            ) : dialog.kind === "folder" ? (
              <FolderBrowser start={dialog.start} hostId={dialog.hostId} resolve={dialog.resolve} />
            ) : dialog.kind === "agentMcp" ? (
              <AgentMcpDialog {...dialog} />
            ) : dialog.kind === "promoteChat" ? (
              <QuickChatPromoteDialog {...dialog} />
            ) : dialog.kind === "agentInfo" ? (
              <AgentInfoDialog {...dialog} />
            ) : dialog.kind === "folderLook" ? (
              <FolderLookDialog {...dialog} />
            ) : dialog.kind === "sidebarView" ? (
              <SidebarViewDialog {...dialog} />
            ) : (
              <PromptView {...dialog} />
            )}
          </div>
        </ConfirmSurface>
        </OwnerLayer>
      )}
    </>
  );
}
