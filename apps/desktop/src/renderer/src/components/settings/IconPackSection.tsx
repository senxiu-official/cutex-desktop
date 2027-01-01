import { useState } from "react";
import type { IconPackResult, IconPacksBridge, PackFailure, PackPreview, PackReview } from "../../../../shared/iconPacks";
import { useI18n } from "../../i18n";
import { acceptCatalog, iconText, useIconPacks } from "../../lib/iconPacks";
import { settingsAnchorId } from "../../lib/settingsNav";
import { ReasonButton } from "../ReasonButton";
import { ArmedButton } from "../ArmedButton";
import { btn } from "../Button";
import { MyIcons } from "../MyIcons";
import { PackBitmap } from "../PackBitmap";
import { Section, SettingsGroup } from "./Form";

const errorKeys = {
  invalid: "iconPacks.error.invalid", limit: "iconPacks.error.limit", unsafe: "iconPacks.error.unsafe",
  empty: "iconPacks.error.empty", decode: "iconPacks.error.decode", busy: "iconPacks.error.busy",
  storage: "iconPacks.error.storage", missing: "iconPacks.error.missing",
} as const;

export function IconPackSection() {
  const { t, locale } = useI18n();
  const { packs, index, bindings, unavailable } = useIconPacks();
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState("");
  const [group, setGroup] = useState("");
  const [replace, setReplace] = useState<string>();
  const [preview, setPreview] = useState<PackPreview>();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [failure, setFailure] = useState<PackFailure>();
  const [skipped, setSkipped] = useState(0);
  const replacing = packs.find(p => p.id === replace);
  const run = async (work: (api: IconPacksBridge) => Promise<IconPackResult | PackReview>, removed?: { pack: string; entry?: string }) => {
    if (busy || !window.cutex?.iconPacks) return;
    setBusy(true); setFailure(undefined); setSkipped(0);
    try {
      const result = await work(window.cutex.iconPacks);
      setPreview(undefined);
      if (!result) return;
      if ("preview" in result) { setPreview(result.preview); return; }
      if ("error" in result) { setFailure(result.error); return; }
      acceptCatalog(result, removed);
      setSkipped(result.skipped ?? 0);
      setQuery(""); setReplace(undefined); setChoice("");
    } catch { setFailure("storage"); }
    finally { setBusy(false); }
  };
  const pendingReason = preview ? t("iconPacks.pending") : null;
  const remove = (pack: string, label: string, entry?: string) => preview
    ? <ReasonButton reason={pendingReason} className="shrink-0 rounded-md px-2 py-1 text-xs text-muted">
        {t(entry ? "iconPacks.removeIcon" : "iconPacks.remove")}
      </ReasonButton>
    : <ArmedButton
        shape="press shrink-0 rounded-md px-2 py-1 text-xs" idle="text-muted hover:bg-surface-2 hover:text-danger"
        hint={t("iconPacks.removeHint", { name: label })} resetKey={entry ?? pack} disabled={busy}
        onConfirm={() => { void run(api => api.remove(pack, entry), { pack, entry }); }}>
        {t(entry ? "iconPacks.removeIcon" : "iconPacks.remove")}
      </ArmedButton>;
  if (!window.cutex?.iconPacks) return null;
  // Where it applies: the standard place tag (this desktop, 「桌面应用」), not a hand-written one (settings-rules §2).
  return <Section id={settingsAnchorId("icon-packs")} title={t("iconPacks.title")} info={t("iconPacks.about")}>
    <SettingsGroup agents="none" source="local">
    <div className="space-y-3 px-3 py-3" data-icon-packs="">
      {preview ? <div className="space-y-1.5 rounded-lg border border-border p-3 text-xs" data-icon-review="">
        <div className="break-words font-medium">{iconText(preview.name, locale)}</div>
        <p className="text-muted">{t("iconPacks.summary", { added: preview.added, updated: preview.updated, removed: preview.removed })}</p>
        {preview.skipped > 0 && <p className="text-subtle">{t("iconPacks.skipped", { count: preview.skipped })}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" disabled={busy} className={btn({ variant: "ghost", size: "sm" })}
            onClick={() => void run(api => api.finish(preview.token, false))}>{t("dialog.cancel")}</button>
          <button type="button" disabled={busy} className={btn({ variant: "primary", size: "sm" })}
            onClick={() => void run(api => api.finish(preview.token, true))}>{t(preview.replace ? "iconPacks.replace" : "iconPacks.import")}</button>
        </div>
      </div> : <div data-icon-drop="" className={`flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-3 ${over ? "border-accent bg-surface-2" : "border-border"}`}
        onDragOver={e => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy"; setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          e.preventDefault(); e.stopPropagation(); setOver(false);
          const files = e.dataTransfer.files;
          const file = files[0];
          if (files.length !== 1 || !file) { setFailure("invalid"); return; }
          void run(api => api.drop(replace));
        }}>
        <div className="min-w-0 flex-1 basis-52">
          <p className="text-sm font-medium">{t("iconPacks.drop")}</p>
          <p className="mt-0.5 text-xs text-subtle">{t("iconPacks.formats")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">{(["folder", "zip"] as const).map(kind => <button key={kind} type="button" disabled={busy}
          onClick={() => void run(api => api.choose(kind, replace))} className={btn({ variant: "secondary", size: "sm" })}>
          {t(kind === "folder" ? "iconPacks.folder" : "iconPacks.zip")}
        </button>)}</div>
      </div>}
      {replacing && <div className="flex items-center justify-between gap-2 text-xs">
        <span>{t("iconPacks.replacing", { name: iconText(replacing.name, locale) })}</span>
        {!preview && <button type="button" className={btn({ variant: "ghost", size: "sm" })} onClick={() => setReplace(undefined)}>{t("dialog.cancel")}</button>}
      </div>}
      {failure || unavailable ? <p role="alert" className="text-xs text-danger">{t(errorKeys[failure ?? "storage"])}</p>
        : (busy || skipped > 0) && <p role="status" className="text-xs text-muted">{busy ? t("iconPacks.processing") : t("iconPacks.skipped", { count: skipped })}</p>}
      {!!packs.length && <div role="search" aria-label={t("iconPacks.search")}>
        <input className="w-full rounded-md border border-border bg-background px-2 py-1 text-xs"
          aria-label={t("iconPacks.search")} value={query} placeholder={t("iconPacks.search")} onChange={e => setQuery(e.target.value)} />
      </div>}
      {packs.map(pack => {
        const label = iconText(pack.name, locale);
        const selected = index.get(choice);
        const item = selected?.pack === pack ? selected : null;
        const used = Object.values(bindings).filter(k => k.startsWith(pack.id + "/")).length;
        return <div key={pack.id} className="space-y-1.5 border-t border-border pt-2" data-icon-pack={pack.id}>
          <div className="flex flex-wrap items-center gap-1">
            <h4 className="truncate text-sm font-medium">{label}</h4>
            <span className="mr-auto text-xs text-subtle">{t("iconPacks.count", { count: pack.entries.length })}{used ? " · " + t("iconPacks.used", { count: used }) : ""}</span>
            <ReasonButton reason={pendingReason} disabled={busy} onClick={e => {
              setReplace(pack.id);
              e.currentTarget.closest("[data-icon-packs]")?.querySelector("[data-icon-drop]")?.scrollIntoView({ block: "nearest" });
            }} className={btn({ variant: "ghost", size: "sm" })}>{t("iconPacks.replace")}</ReasonButton>
            {remove(pack.id, label)}
          </div>
          <div className="max-h-44 overflow-y-auto p-1">
            <MyIcons pack={pack.id} query={query} manage={false} selected={choice} onPick={i => {
              setChoice(i.key);
              setGroup(i.group ? iconText(i.group, locale) : "");
            }} />
          </div>
          {item && <div className="flex flex-wrap items-center gap-2 text-xs">
            {(["light", "dark"] as const).map(mode => <span key={mode} aria-label={t(mode === "dark" ? "iconPacks.dark" : "iconPacks.light")} data-tip={t(mode === "dark" ? "iconPacks.dark" : "iconPacks.light")}
              className={`flex h-9 items-center gap-2 rounded-lg border border-border px-2 ${mode === "dark" ? "bg-[#20232b] text-[#e5e7eb]" : "bg-[#fff] text-[#252933]"}`}>
              <PackBitmap size={16} picture={{ key: item.key }} preview={mode} />
              <PackBitmap size={24} picture={{ key: item.key }} preview={mode} />
            </span>)}
            <span className="truncate">{iconText(item.name, locale)}</span>
            <span className="mr-auto text-subtle">{t(item.mode === "mask" ? "iconPacks.mask" : "iconPacks.original")}</span>
            {remove(pack.id, iconText(item.name, locale), item.id)}
            <SettingsGroup agents="none" source="local">
              <div className="flex w-full min-w-0 items-center gap-2">
                <label className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="shrink-0 text-muted">{t("iconPacks.group")}</span>
                  <input maxLength={128} className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1"
                    value={group} onChange={e => setGroup(e.target.value)} placeholder={t("iconPacks.noGroup")} />
                </label>
                {group.trim() !== (item.group ? iconText(item.group, locale) : "") &&
                  <ReasonButton reason={pendingReason} disabled={busy} className={btn({ variant: "secondary", size: "sm" })}
                    onClick={() => void run(api => api.group(pack.id, item.id, group))}>{t("settings.save")}</ReasonButton>}
              </div>
            </SettingsGroup>
          </div>}
        </div>;
      })}
    </div>
    </SettingsGroup>
  </Section>;
}
