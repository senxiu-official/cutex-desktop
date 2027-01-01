// A Shelf page's 名称、图标和颜色 popover (right-click a Rail page › 换图标 / 重命名, or a new page's ＋): its name, its
// Rail icon from the shared grouped set with its search (components/IconGroupGrid, the project icon picker's set;
// owner 2026-12-16: the earlier 24 fixed icons were a list of their own), 自动 (what the page shows: lib/shelfIcons
// pageGlyph), and a colour for the Rail icon from the shared colour picker (components/ColorChoices), not tinted by
// default. 图标 / 颜色 are two tabs of one box so the popover keeps its size. Everything it shows is in memory: it opens
// at once (docs/ui: menus never wait). A kept page takes each pick at once (the Rail is the preview); a new page's
// picks wait for 保留这一页. A page of several panes (a capsule) has no icon of its own (owner 2026-12-21): its 图标 tab
// lists the panes and each takes its own icon; the name and colour stay the page's.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@cutex-desktop/ui-icons";
import { useFaviconMaskable } from "../../lib/faviconMask";
import { useI18n } from "../../i18n";
import { iconGroupKey } from "../../lib/folderIcons";
import { isImeComposing } from "../../lib/ime";
import { pageLabel } from "../../lib/sideActions";
import { isEmptyLauncher, type PageIcon, type SideCard, type SidePage } from "../../lib/sideLayout";
import { pageIconById, pageIconGroups, pageInkStyle, type PageGlyph } from "../../lib/shelfIcons";
import { cancelPageLauncher, closePagePopover, renamePageTo, savePageLauncher, setPageColorTo, setPageIconTo, setPaneIconTo } from "../../lib/shelves";
import { isNode, ownerWindowOf } from "../../lib/ownerWindow";
import { inWindow, useWindowKey } from "../../lib/windowScope";
import { Button, PRESS_ICON } from "../Button";
import { ColorChoices, Swatch } from "../ColorChoices";
import { MyIcons } from "../MyIcons";
import { PackBitmap } from "../PackBitmap";
import { bindIcon, matchingIcons, pageBinding, pageIconKey, paneBinding, paneIconKey, useIconPacks } from "../../lib/iconPacks";
import { useSide } from "../../lib/sideLayoutStore";
import { IconGroupGrid } from "../IconGroupGrid";

const WIDTH = 288;
/** The tabs' body height: the icon grid scrolls inside it, the colour tab fits it (the box never jumps). */
const BODY_H = 212;

/**
 * A page glyph in the page's ink when it has a colour (owner 2026-12-16: every Rail icon alike): a line icon (its
 * strokes are currentColor, the fixed pages' marks included), or a favicon as a mask of that ink — or, for a favicon
 * with an opaque background, the line icon 自动 would draw. Without a colour a favicon is drawn as it is.
 */
export function GlyphView({ glyph, size, ink, privateKey }: { privateKey?: string; glyph: PageGlyph; size: "sm" | "md"; ink?: CSSProperties | null }) {
  if (privateKey) return <PackBitmap picture={{ key: privateKey }} size={size === "sm" ? 14 : 16} className={ink ? "folder-ink" : undefined} style={ink ?? undefined}>
    <StandardGlyph glyph={glyph} size={size} ink={ink} />
  </PackBitmap>;
  return <StandardGlyph glyph={glyph} size={size} ink={ink} />;
}

function StandardGlyph({ glyph, size, ink }: { glyph: PageGlyph; size: "sm" | "md"; ink?: CSSProperties | null }) {
  const maskable = useFaviconMaskable(glyph.kind === "image" && ink ? glyph.src : null);
  if (glyph.kind === "image") {
    const px = size === "sm" ? 14 : 16;
    if (!ink) return <img src={glyph.src} alt="" width={px} height={px} referrerPolicy="no-referrer" className="shrink-0" />;
    if (!maskable) return <Icon icon={glyph.fallback as never} size={size} className="folder-ink" style={ink} data-glyph-fallback="" />;
    const mask = `url("${glyph.src.replace(/"/g, "%22")}") center / contain no-repeat`;
    return <span aria-hidden data-glyph-mask="" className="folder-ink inline-block shrink-0 bg-current"
      style={{ ...ink, width: px, height: px, mask, WebkitMask: mask }} />;
  }
  return <Icon icon={glyph.Icon as never} size={size} className={ink ? "folder-ink" : undefined} style={ink ?? undefined} />;
}

type Tab = "icon" | "color";

/** One pane of a capsule in its popover: what 自动 draws for it, its name, whether it is the page's first pane. */
export interface PopoverPane { card: SideCard; name: string; first: boolean; auto: PageGlyph }

export function PagePopover({ page, index, anchor, toward, auto, panes = null, pane = null }: {
  page: SidePage;
  index: number;
  anchor: HTMLElement;
  toward: "left" | "right" | "up" | "down";
  /** What 自动 draws for this page now (lib/shelfIcons pageGlyph with no icon chosen). */
  auto: PageGlyph;
  /** A capsule's panes (two or more), each with its own icon; null for a page of one pane. */
  panes?: readonly PopoverPane[] | null;
  /** The pane to start on (the one right-clicked). */
  pane?: string | null;
}) {
  const win = ownerWindowOf(anchor);
  const windowKey = useWindowKey();
  const { t } = useI18n();
  const temporary = isEmptyLauncher(page);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(page.name ?? (temporary ? "" : pageLabel(page)));
  const { bindings, index: packIndex } = useIconPacks();
  const scope = useSide(s => s.scope);
  const binding = pageBinding(scope, page.id);
  const multi = !temporary && !!panes && panes.length > 1;
  const [paneId, setPaneId] = useState<string | null>(() => (panes?.some((p) => p.card.id === pane) ? pane : panes?.[0]?.card.id ?? null));
  const on = multi ? panes!.find((p) => p.card.id === paneId) ?? panes![0]! : null;
  // A page of one pane may still draw the icon its pane brought out of a capsule (lib/iconPacks pageIconKey): a pick
  // here replaces it.
  const carried = !multi && page.cards.length === 1 ? paneBinding(scope, page.cards[0]!.id) : null;
  const [draftPrivate, setDraftPrivate] = useState<string | null>(null);
  const privateKey = (temporary ? draftPrivate : on ? paneIconKey(bindings, scope, page.id, on.card.id, on.first) : pageIconKey(bindings, scope, page)) ?? undefined;
  const selectPrivate = (key: string | null) => {
    if (temporary) return setDraftPrivate(key);
    if (on) {
      bindIcon(paneBinding(scope, on.card.id), key);
      // The first pane's pick replaces one picked for the page before panes had their own.
      if (on.first) bindIcon(binding, null);
      return;
    }
    bindIcon(binding, key);
    if (carried) bindIcon(carried, null);
  };
  const [draftIcon, setDraftIcon] = useState<PageIcon | null>(page.icon ?? null);
  const [draftColor, setDraftColor] = useState<string | null>(page.color ?? null);
  const icon = temporary ? draftIcon : on ? (on.card.icon ?? null) : (page.icon ?? page.cards[0]?.icon ?? null);
  const autoShown = on ? on.auto : auto;
  const color = temporary ? draftColor : (page.color ?? null);
  const [tab, setTab] = useState<Tab>("icon");
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const w = box.current?.offsetWidth ?? WIDTH;
    const h = box.current?.offsetHeight ?? 360;
    // A horizontal rail (portrait): under the page button, or above it when the rail is at its Shelf's bottom.
    const left = toward === "left" ? r.left - w - 8 : toward === "right" ? r.right + 8 : r.left - 6;
    const top = toward === "down" ? r.bottom + 8 : toward === "up" ? r.top - h - 8 : r.top - 6;
    setPos({ left: Math.max(8, Math.min(left, win.innerWidth - w - 8)), top: Math.max(8, Math.min(top, win.innerHeight - h - 8)) });
  }, [anchor, toward, win]);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const done = (commit: boolean) => inWindow(windowKey, () => {
    if (temporary) {
      if (commit) { savePageLauncher(page.id, name, draftIcon, draftColor); bindIcon(binding, draftPrivate); }
      else cancelPageLauncher(page.id);
    } else if (commit) renamePageTo(page.id, name);
    closePagePopover();
  });
  const pickIcon = (value: PageIcon | null) => {
    selectPrivate(null);
    if (temporary) setDraftIcon(value);
    else if (on) inWindow(windowKey, () => setPaneIconTo(on.card.id, value));
    else inWindow(windowKey, () => setPageIconTo(page.id, value));
  };
  const pickColor = (value: string | null) => {
    if (temporary) setDraftColor(value);
    else inWindow(windowKey, () => setPageColorTo(page.id, value));
  };
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!box.current || !isNode(e.target) || box.current.contains(e.target) || anchor.contains(e.target)) return;
      // Leave the launcher in view so the same click can open a tool into it.
      if (temporary) inWindow(windowKey, closePagePopover);
      else done(true);
    };
    win.addEventListener("pointerdown", away, true);
    return () => win.removeEventListener("pointerdown", away, true);
  });
  const ink = pageInkStyle(color);
  const own = pageIconById(icon);
  const shown: PageGlyph = own ? { kind: "icon", Icon: own } : autoShown;
  const paneShown = (p: PopoverPane): { glyph: PageGlyph; key?: string } => {
    const picked = pageIconById(p.card.icon);
    return { glyph: picked ? { kind: "icon", Icon: picked } : p.auto, key: paneIconKey(bindings, scope, page.id, p.card.id, p.first) };
  };
  const groups = tab === "icon" ? pageIconGroups(icon, query, (g) => { const k = iconGroupKey(g); return k ? t(k) : g; }) : [];
  const chip = "rounded-md px-2.5 py-1 text-xs";
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={t("shelf.page.popoverTitle", { n: index })}
      data-shelf-popover={page.id}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !isImeComposing(e)) {
          e.preventDefault();
          e.stopPropagation();
          done(false);
        }
      }}
      className="float fixed z-[161] p-2.5"
      style={{ width: WIDTH, ...(pos ?? { left: -9999, top: 0 }) }}
    >
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
        {/* The page's icon as the Rail draws it (its colour included). */}
        <span data-shelf-popover-preview="" className="flex size-5 items-center justify-center rounded bg-surface">
          <GlyphView privateKey={privateKey} glyph={shown} size="sm" ink={ink} />
        </span>
        <span className="flex-1">{t("shelf.page.popoverTitle", { n: index })}</span>
        <button onClick={() => done(false)} aria-label={t("shelf.page.cancel")} className={`flex size-5 items-center justify-center rounded text-subtle hover:bg-hover ${PRESS_ICON}`}>
          <Icon name="close" size="xs" />
        </button>
      </div>
      <input
        ref={input}
        value={name}
        maxLength={80}
        placeholder={t("shelf.page.namePlaceholder")}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (isImeComposing(e)) return;
          e.stopPropagation();
          if (e.key === "Enter") done(true);
          if (e.key === "Escape") done(false);
        }}
        className="mb-2 h-7 w-full rounded-md border border-border bg-surface px-2 text-ui/[inherit] outline-none focus:border-accent"
      />
      <div className="mb-1.5 flex items-center gap-1" role="tablist">
        {(["icon", "color"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} data-shelf-popover-tab={k} onClick={() => setTab(k)}
            className={`${chip} flex shrink-0 items-center gap-1.5 whitespace-nowrap ${tab === k ? "bg-surface-2 font-medium text-foreground" : "text-muted hover:text-foreground"}`}>
            {t(k === "icon" ? "shelf.page.tabIcon" : "shelf.page.tabColor")}
            {k === "color" && color && <span aria-hidden className="size-2.5 rounded-full border border-foreground/20" style={{ background: color }} />}
          </button>
        ))}
      </div>
      <div style={{ height: BODY_H }} className="flex flex-col">
        {tab === "icon" ? (
          <>
            {multi && (
              // A capsule: which pane's icon the choices below set (each pane has its own; owner 2026-12-21).
              <div role="radiogroup" aria-label={t("shelf.page.paneList")} className="mb-1.5 flex items-center gap-1" data-shelf-popover-panes="">
                {panes!.map((p) => {
                  const look = paneShown(p);
                  const sel = p.card.id === on!.card.id;
                  return (
                    <button key={p.card.id} type="button" role="radio" aria-checked={sel} data-shelf-popover-pane={p.card.id} data-tip={p.name} onClick={() => setPaneId(p.card.id)}
                      className={`press flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md border px-1.5 text-xs ${sel ? "border-accent/60 bg-accent/10 text-foreground" : "border-border text-muted hover:text-foreground"}`}>
                      <GlyphView privateKey={look.key} glyph={look.glyph} size="sm" ink={ink} />
                      <span className="min-w-0 truncate">{p.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="mb-1.5 flex items-center gap-1.5">
              <button type="button" aria-pressed={!privateKey && !icon} data-shelf-icon-auto="" data-tip={t("shelf.page.iconAuto")} onClick={() => pickIcon(null)}
                className={`press flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-border px-2 text-xs ${!privateKey && !icon ? "bg-accent/15 text-accent ring-1 ring-accent/50" : "text-muted hover:text-foreground"}`}>
                <GlyphView glyph={autoShown} size="sm" />
                {t("shelf.page.iconAutoShort")}
              </button>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("section.lookIconSearch")} aria-label={t("section.lookIconSearch")}
                onKeyDown={(e) => { if (!isImeComposing(e) && e.key !== "Escape") e.stopPropagation(); }}
                className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-accent" />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border p-1" data-shelf-icon-grid="">
              <MyIcons query={query} selected={privateKey} onPick={item => selectPrivate(item.key)} />
              {(groups.length > 0 || !matchingIcons(packIndex.values(), query).length) &&
                <IconGroupGrid groups={groups} selected={privateKey ? null : icon} onPick={pickIcon} empty={t("section.lookIconNoMatch")} data="data-shelf-icon" />}
            </div>
          </>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto" data-shelf-color="">
            <ColorChoices value={color} onChange={(c) => pickColor(c)}
              presets={<Swatch color="var(--surface)" selected={!color} label={t("shelf.page.colorNone")} aria-pressed={!color} data-shelf-color-none="" onClick={() => pickColor(null)}
                style={{ backgroundImage: "linear-gradient(to top right, transparent calc(50% - 1px), var(--fg-subtle) 50%, transparent calc(50% + 1px))" }} />} />
          </div>
        )}
      </div>
      {temporary && (
        <div className="mt-2 flex justify-end">
          <Button size="sm" variant="primary" onClick={() => done(true)}>{t("shelf.page.keep")}</Button>
        </div>
      )}
    </div>,
    win.document.body,
  );
}
