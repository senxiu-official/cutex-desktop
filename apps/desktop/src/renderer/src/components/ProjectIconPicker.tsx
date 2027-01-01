// The project icon picker (ChatGPT-style, opened from the badge left of the project name in
// 项目设置): a popover with 表情符号 / 图标 / 自定义 tabs, a search box and the colour swatches
// (shared project presets and a custom RGB field). The emoji / icon / custom text choice
// goes to the host's project presentation on a cutex with `project-icon` (lib/projectIconSync), else to
// the device-local pref (lib/projectIcons); the colour is applied through `onColor` — cutex
// presentation.color, so it follows the project across devices.
// Controlled (`onIcon`): the 新建项目 form, before the project exists — the choice stays in the form
// and is written to the pref once the project is created.
import { useEffect, useRef, useState } from "react";
import { MyIcons } from "./MyIcons";
import { matchingIcons, useIconPacks } from "../lib/iconPacks";
import { isImeComposing } from "../lib/ime";
import { createPortal } from "react-dom";
import { useI18n, type MessageKey } from "../i18n";
import { parseCustomIcon, projectIcon, projectIconGroups, searchProjectEmoji, type ProjectIconChoice } from "../lib/projectIcons";
import { ProjectColorPicker } from "./ProjectColorPicker";
import { canWriteProjectPicture } from "../../../shared/users";
import { useHostAccess } from "../lib/hostAccess";
import { pictureScopeOf, restoreProjectPicture, setProjectIconOn, useProjectIcons } from "../lib/projectIconSync";
import { useApp } from "../store";
import { useTrackOverlay } from "../lib/openOverlays";
import { ProjectBadge } from "./ProjectBadge";
import { IconGroupGrid } from "./IconGroupGrid";
import { btn } from "./Button";
import { isNode, ownerWindowOf } from "../lib/ownerWindow";

const WIDTH = 288;
const GRID_H = 200;

type IconTarget =
  /** An existing project: the choice goes to its host (`project-icon`) or its device-local pref. */
  | { hostId: string; projectId: string; value?: undefined; onIcon?: undefined }
  /** Controlled (a project still being created): `value` is shown, `onIcon` receives the choice (null: reset). */
  | { hostId: string; projectId?: undefined; value: ProjectIconChoice | null; onIcon(icon: ProjectIconChoice | null): void };

/** The badge button (the current icon) + its popover. */
/** `colorHex`: the host has `project-color-hex` (components/ProjectColorPicker `hex`). */
export function ProjectIconPicker({ canSyncPicture, badge, color, onColor, colorHex, disabled, ...target }: IconTarget & { canSyncPicture?: boolean; badge: string; color: string; onColor(c: string): void; colorHex: boolean; disabled?: boolean }) {
  const { t } = useI18n();
  const icons = useProjectIcons();
  const access = useHostAccess(target.hostId);
  const scope = useApp(s => pictureScopeOf(s, target.hostId));
  const current = target.onIcon ? target.value : projectIcon(icons, target.hostId, target.projectId);
  const choose = (icon: ProjectIconChoice | null) => {
    if (target.onIcon) return target.onIcon(icon);
    const picture = icon?.picture;
    const choice = icon && picture && "key" in picture ? { ...icon, picture: { ...picture, target: scope } } : icon;
    void setProjectIconOn(target.hostId, target.projectId, choice, () => useApp.getState().notify(t("projects.icon.saveFailed"), "error"));
  };
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  useTrackOverlay(open);
  const close = () => setOpen(false);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        data-project-icon-picker=""
        disabled={disabled}
        onClick={() => setOpen(!open)}
        data-tip={t("projects.icon.title")} aria-label={t("projects.icon.title")}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="rounded-md p-0.5 hover:bg-surface-2"
      >
        <ProjectBadge icon={current} badge={badge} color={color} size="lg" />
      </button>
      {open && anchor.current && (
        <PickerPanel
          key={JSON.stringify([scope, target.projectId])}
          canSyncPicture={canSyncPicture && canWriteProjectPicture(access)}
          anchor={anchor.current}
          badge={badge}
          current={current}
          color={color}
          onPick={(icon) => {
            choose(icon);
            close();
          }}
          disabled={disabled}
          colorHex={colorHex}
          onColor={onColor}
          onReset={() => {
            if (!target.onIcon && current?.picture && "key" in current.picture) restoreProjectPicture(target.hostId, target.projectId);
            else choose(null);
            close();
          }}
          onClose={close}
        />
      )}
    </>
  );
}

type Tab = "emoji" | "icon" | "custom";

function PickerPanel({ canSyncPicture, anchor, badge, current, color, onPick, onColor, onReset, onClose, disabled, colorHex }: { canSyncPicture?: boolean; disabled?: boolean; colorHex: boolean; anchor: HTMLElement; badge: string; current: ProjectIconChoice | null; color: string; onPick(icon: ProjectIconChoice): void; onColor(c: string): void; onReset(): void; onClose(): void }) {
  const win = ownerWindowOf(anchor);
  const { t } = useI18n();
  const { index } = useIconPacks();
  const selected = current?.picture;
  // Only a draft can carry an explicit opt-in. A host image may have come from another device.
  const [sync, setSync] = useState(!!canSyncPicture && !!selected && "key" in selected && !!selected.sync);
  const ref = selected && ("key" in selected ? selected.key : Array.from(index.values()).find(i => i.images.image === selected.image.version)?.key);
  const [tab, setTab] = useState<Tab>(selected || current?.kind === "icon" ? "icon" : current?.kind === "text" ? "custom" : "emoji");
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  // Below the badge, clamped into the window; rows low on the screen open upwards instead.
  const rect = anchor.getBoundingClientRect();
  const below = win.innerHeight - rect.bottom - 14;
  const above = rect.top - 14;
  const style = below >= above ? { top: rect.bottom + 6, maxHeight: Math.max(100, below) } : { bottom: win.innerHeight - rect.top + 6, maxHeight: Math.max(100, above) };
  const left = Math.max(8, Math.min(rect.left, win.innerWidth - WIDTH - 8));
  const emoji = tab === "emoji" ? searchProjectEmoji(query) : null;
  // The folders' icon set in groups (owner 2026-12-03, r317 takes every id); the first 30 ids still draw.
  const groups = tab === "icon" ? projectIconGroups(current?.kind === "icon" ? current.value : null, query, (g) => t(`section.iconGroup.${g}` as MessageKey)) : null;

  // Esc closes; so does a click outside (the badge itself re-clicks through onClick above).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!isNode(e.target) || (!panel.current?.contains(e.target) && !anchor.contains(e.target))) onClose();
    };
    win.addEventListener("keydown", onKey, true);
    win.document.addEventListener("mousedown", onDown, true);
    return () => {
      win.removeEventListener("keydown", onKey, true);
      win.document.removeEventListener("mousedown", onDown, true);
    };
  }, [anchor, onClose, win]);

  const chip = "rounded-md px-2.5 py-1 text-xs";
  return createPortal(
    <div
      ref={panel}
      data-project-icon-picker=""
      role="dialog"
      aria-label={t("projects.icon.title")}
      style={{ left, width: WIDTH, ...style }}
      className="float fixed z-[160] flex flex-col overflow-y-auto"
    >
      {/* Tabs on their own row (never wrapped: a squeezed chip broke 表情符号 into 表情符/号);
       * the search box gets the full row below, so every locale fits the 288px panel. */}
      <div className="border-b border-border">
        <div className="flex items-center gap-1 px-2 pt-1.5">
          {(["emoji", "icon", "custom"] as const).map((k) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`${chip} shrink-0 whitespace-nowrap ${tab === k ? "bg-surface-2 font-medium text-foreground" : "text-muted hover:text-foreground"}`}>
              {t(k === "emoji" ? "projects.icon.tabEmoji" : k === "icon" ? "projects.icon.tabIcons" : "projects.icon.tabCustom")}
            </button>
          ))}
        </div>
        {tab !== "custom" && (
          <div className="px-2 pb-1.5 pt-1">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(tab === "emoji" ? "projects.icon.searchEmoji" : "projects.icon.searchIcon")}
              className="w-full rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-accent"
            />
          </div>
        )}
      </div>
      {tab === "custom" ? (
        <CustomPanel badge={badge} current={current} color={color} onPick={onPick} />
      ) : (
        <div className="flex flex-wrap content-start gap-0.5 overflow-y-auto p-1.5" style={{ maxHeight: GRID_H }}>
          {emoji?.map((e) => (
            <button
              key={e.value}
              type="button"
              onClick={() => onPick({ kind: "emoji", value: e.value })}
              aria-pressed={current?.kind === "emoji" && current.value === e.value}
              className={`flex h-7 w-7 items-center justify-center rounded-md text-base hover:bg-surface-2 ${current?.kind === "emoji" && current.value === e.value ? "bg-surface-2 ring-1 ring-accent" : ""}`}
            >
              {e.value}
            </button>
          ))}
          {groups && <>
            {!!index.size && <div className="flex w-full flex-wrap items-center gap-1 px-1 pb-1 text-caption">
              {(canSyncPicture ? [true, false] : [false]).map(host => (
                <button key={String(host)} type="button" aria-pressed={host === (!!canSyncPicture && sync)} onClick={() => setSync(host)}
                  data-tip={t(host ? "iconPacks.syncHint" : "iconPacks.localHint")}
                  className={`rounded-md px-1.5 py-1 hover:bg-surface-2 ${(!!canSyncPicture && sync) === host ? "bg-surface-2 text-foreground" : "text-muted"}`}>
                  {t(host ? "iconPacks.sync" : "iconPacks.local")}
                </button>
              ))}
            </div>}
            <MyIcons query={query} selected={ref} onPick={item => onPick({ kind: "icon", value: "", picture: { key: item.key, sync: !!canSyncPicture && sync } })} />
          </>}
          {groups && (groups.length > 0 || !matchingIcons(index.values(), query).length) && <IconGroupGrid groups={groups} selected={!selected && current?.kind === "icon" ? current.value : null} onPick={(id) => onPick({ kind: "icon", value: id })} empty={t("projects.icon.noMatch")} data="data-project-icon" />}
          {emoji?.length === 0 && <p className="w-full px-1 py-6 text-center text-xs text-subtle">{t("projects.icon.noMatch")}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-2 py-1.5">
        <ProjectColorPicker value={color} onChange={onColor} hex={colorHex} disabled={disabled} />
        {current && (
          <button type="button" onClick={onReset} title={t(selected && "key" in selected ? "iconPacks.restore" : "projects.icon.resetTitle")} className="ml-auto rounded-md px-2 py-1 text-xs text-muted hover:bg-surface-2 hover:text-foreground">
            {t(selected && "key" in selected ? "iconPacks.restore" : "projects.icon.reset")}
          </button>
        )}
      </div>
    </div>,
    win.document.body,
  );
}

/** The 自定义 tab: any pasted emoji, a single hanzi or 1–2 letters, with a live preview. */
function CustomPanel({ badge, current, color, onPick }: { badge: string; current: ProjectIconChoice | null; color: string; onPick(icon: ProjectIconChoice): void }) {
  const { t } = useI18n();
  const [value, setValue] = useState(current?.kind === "emoji" || current?.kind === "text" ? current.value : "");
  const [composing, setComposing] = useState(false);
  const parsed = composing ? null : parseCustomIcon(value);
  const confirm = () => parsed && onPick(parsed);
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center gap-2">
        <ProjectBadge icon={parsed} badge={badge} color={color} size="lg" />
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={(e) => !composing && !isImeComposing(e) && e.key === "Enter" && confirm()}
          placeholder={t("projects.icon.customHint")}
          aria-label={t("projects.icon.customHint")}
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-accent"
        />
        <button type="button" disabled={!parsed} onClick={confirm} className={btn({ variant: "primary", size: "sm" })}>
          {t("projects.icon.customUse")}
        </button>
      </div>
      <p className={`text-xs ${!composing && value && !parsed ? "text-danger" : "text-subtle"}`}>{!composing && value && !parsed ? t("projects.icon.customInvalid") : t("projects.icon.customHint")}</p>
    </div>
  );
}
