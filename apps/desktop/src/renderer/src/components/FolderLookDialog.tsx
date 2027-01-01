// 外观… (folder menu, owner 2026-11-06): a sidebar folder's colour and icon, each 自动 (picked from the folder's id)
// or one the owner chose, with the folder header as a live preview in the current theme. Colours: 自动, the shared
// colour range (lib/colorRange, as projects, Profiles and avatars; owner 2026-12-03), the colours the owner's other
// folders use, and any custom colour (the native colour input — no network, fine under the renderer's CSP — or a hex). A colour outside the
// palette gets its own ink (lib/folderInk), so the name stays ≥ 4.5:1; the preview shows it. Icons: lib/folderIcons in
// groups, with a search, in a scrolling area so the dialog keeps its size.
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { useI18n, type MessageKey } from "../i18n";
import { closeDialog } from "../lib/contextMenu";
import { searchFolderIcons } from "../lib/folderIcons";
import { cleanFolderColor, folderColor, folderIcon, folderLook, folderStyle, type FolderLookChoice } from "../lib/folderLook";
import { SHARED_COLOR_HEXES } from "../lib/colorRange";
import { ColorChoices } from "./ColorChoices";
import { isImeComposing } from "../lib/ime";
import { MyIcons } from "./MyIcons";
import { PackBitmap } from "./PackBitmap";
import { bindIcon, groupBinding, matchingIcons, useIconPacks } from "../lib/iconPacks";
import { useUiPrefs } from "../lib/prefs";
import { btn } from "./Button";

const LABEL = "mb-1.5 text-xs text-muted";
const SELECTED = "ring-2 ring-foreground ring-offset-2 ring-offset-surface";
const KNOWN = new Set<string>(SHARED_COLOR_HEXES.map((c) => c.toUpperCase()));

export function FolderLookDialog({ id, name, initial, resolve }: { id: string; name: string; initial: FolderLookChoice | undefined; resolve(value: { look: FolderLookChoice | null } | null): void }) {
  const { t } = useI18n();
  const { sidebarSections } = useUiPrefs();
  // A stored value this build does not know is shown (and saved back) as automatic.
  const [color, setColor] = useState<string | null>(folderColor(initial?.color));
  const [icon, setIcon] = useState<string | null>(folderIcon(initial?.icon) ? initial!.icon! : null);
  const { bindings, index } = useIconPacks();
  const [privateKey, setPrivateKey] = useState(bindings[groupBinding(id)] ?? null);
  const chooseIcon = (value: string | null) => { setPrivateKey(null); setIcon(value); };
  const [query, setQuery] = useState("");
  const auto = folderLook(id);
  const look = folderLook(id, { color: color ?? undefined, icon: icon ?? undefined });
  // Custom colours the owner's other folders use (not this one's, not a swatch): one click to reuse.
  const used = useMemo(() => [...new Set(sidebarSections.map((s) => cleanFolderColor(s.look?.color)).filter((c): c is string => !!c && !KNOWN.has(c)))].slice(0, 8), [sidebarSections]);
  const groups = searchFolderIcons(query, (g) => t(`section.iconGroup.${g}` as MessageKey));
  const pick = (c: string | null) => {
    setColor(c);
  };
  const done = (v: { look: FolderLookChoice | null } | null) => {
    closeDialog();
    resolve(v);
  };
  const save = () => {
    bindIcon(groupBinding(id), privateKey);
    done({ look: color || icon ? { ...(color && { color }), ...(icon && { icon }) } : null });
  };
  const autoChip = (on: boolean, onClick: () => void, mark: ReactNode) => (
    <button type="button" onClick={onClick} aria-pressed={on} data-tip={t("section.lookAutoHint")}
      className={`press flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-border px-2 text-xs ${on ? `${SELECTED} text-foreground` : "text-muted hover:text-foreground"}`}>
      {mark}
      {t("section.lookAuto")}
    </button>
  );
  return (
    <div
      aria-label={t("section.lookTitle", { name })}
      className="space-y-3"
      data-folder-look-dialog=""
      onKeyDown={(e) => {
        if (isImeComposing(e)) return;
        if (e.key === "Escape") done(null);
        else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
      }}
    >
      <h2 className="truncate text-sm font-medium">{t("section.lookTitle", { name })}</h2>
      {/* The folder header as the sidebar draws it (Sidebar.tsx FolderHeader), in the current theme. */}
      <div className="flex min-w-0 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1.5" style={folderStyle(look)} data-folder-look-preview="">
        <span className="folder-ink flex h-5 w-[18px] shrink-0 items-center justify-center">{privateKey ? <PackBitmap picture={{ key: privateKey }} size={14}><look.icon size={14} strokeWidth={2.2} aria-hidden /></PackBitmap>
          : <look.icon size={14} strokeWidth={2.2} aria-hidden />}</span>
        <span className="folder-ink min-w-[2.5em] truncate text-ui font-semibold">{name}</span>
        <span className="min-w-2 flex-1" aria-hidden />
      </div>
      <div>
        <p className={LABEL}>{t("section.lookColor")}</p>
        {/* The shared range (lib/colorRange) after 自动; the custom colours other folders use, one click to reuse. */}
        <ColorChoices value={color} fallback={auto.color} recent={used} onChange={(c) => pick(cleanFolderColor(c))}
          leading={autoChip(color === null, () => pick(null), <span aria-hidden className="h-3 w-3 rounded-full" style={{ background: auto.color }} />)} />
        {look.ink && <p className="mt-1 text-caption text-subtle" data-folder-ink-hint="">{t("section.lookInkHint")}</p>}
      </div>
      <div>
        <p className={LABEL}>{t("section.lookIcon")}</p>
        <div className="mb-2 flex items-center gap-2">
          {autoChip(!privateKey && icon === null, () => chooseIcon(null), <auto.icon size={13} strokeWidth={2.2} aria-hidden />)}
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("section.lookIconSearch")} aria-label={t("section.lookIconSearch")}
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-accent" />
        </div>
        {/* A fixed height: the dialog keeps its size while scrolling or searching. */}
        <div className="h-[208px] overflow-y-auto rounded-md border border-border p-1" style={folderStyle(look)} data-folder-icon-grid="">
          <MyIcons query={query} selected={privateKey ?? undefined} onPick={item => setPrivateKey(item.key)} />
          {groups.map((g) => (
            <section key={g.id} data-icon-group={g.id}>
              <p className="px-1 pt-1 text-caption text-subtle">{t(`section.iconGroup.${g.id}` as MessageKey)}</p>
              <div className="flex flex-wrap gap-0.5">
                {g.icons.map((i) => (
                  <button key={i.id} type="button" onClick={() => chooseIcon(i.id)} aria-pressed={!privateKey && icon === i.id} aria-label={i.id} data-tip={i.id}
                    className={`press flex h-7 w-7 items-center justify-center rounded-md hover:bg-surface-2 ${!privateKey && icon === i.id ? "folder-ink bg-surface-2 ring-1 ring-accent" : "text-muted hover:text-foreground"}`}>
                    <i.Icon size={16} strokeWidth={2} />
                  </button>
                ))}
              </div>
            </section>
          ))}
          {groups.length === 0 && !matchingIcons(index.values(), query).length && <p className="px-1 py-8 text-center text-xs text-subtle">{t("section.lookIconNoMatch")}</p>}
        </div>
      </div>
      <div className="flex items-center gap-2 pt-1">
        {(color || icon || privateKey) && (
          <button type="button" onClick={() => { pick(null); chooseIcon(null); }} className={btn({ variant: "ghost", size: "sm" })}>
            {t("section.lookReset")}
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={() => done(null)} className={btn({ variant: "ghost", size: "sm" })}>{t("dialog.cancel")}</button>
        <button type="button" autoFocus onClick={save} className={btn({ variant: "primary", size: "sm" })}>{t("settings.save")}</button>
      </div>
    </div>
  );
}
