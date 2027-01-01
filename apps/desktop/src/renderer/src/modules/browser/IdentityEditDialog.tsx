// 新建浏览器身份 / 名称和外观 (design browser-profiles v3 §3; owner 2026-12-02 「颜色候选太少且没有自定义…不能选择图标或者上传
// 图片吗？」): a name, one of fourteen theme colours or the owner's own `#rrggbb`, and a mark — the initial, an icon, or a
// picture main squares from the owner's file (native picker; the renderer only gets a preview). Main checks and stores
// it; a revision conflict shows the newest values and asks again. The default identity starts uncoloured and keeps that
// until the owner picks a colour.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImagePlus, Palette, X } from "lucide-react";
import { useI18n, type MessageKey } from "../../i18n";
import { useOwnerDocument } from "../../lib/ownerContext";
import { isImeComposing } from "../../lib/ime";
import { btn } from "../../components/Button";
import { InlineGuide } from "../../components/InlineGuide";
import { getGuides, markGuideSeen } from "../../lib/guides";
import { InfoTip, Segmented, SettingsGroup } from "../../components/settings/Form";
import { browserIdentityCss, browserIdentityIcon } from "../../lib/browserIdentityLook";
import { searchFolderIcons } from "../../lib/folderIcons";
import {
  BROWSER_IDENTITY_COLORS, BROWSER_IDENTITY_LEGACY_ICONS, isBrowserIdentityPreset,
  type BrowserIdentityChange, type BrowserIdentityColor, type BrowserIdentityIcon, type BrowserIdentityLook, type BrowserIdentityLookChange, type BrowserIdentityView,
} from "../../../../shared/browserIdentity";
import { identityBridge, identityById, identityRequest } from "./identities";
import { IdentityBadge } from "./IdentityBadge";
import { customIdentityColor, identityImageError, lookChange, sameLook } from "./identityLook";
import { dialogPanel, dialogScrim } from "../../lib/dialogShell";

const code = (e: unknown): string => {
  const raw = e instanceof Error ? e.message : String(e);
  return /([a-z_]+)$/.exec(raw)?.[1] ?? raw;
};

/** The icon grid's groups (lib/folderIcons, filtered by `query`); a first-version icon outside them first, while chosen. */
function iconGroups(current: string, query: string, groupName: (id: string) => string): { id: string; icons: readonly string[] }[] {
  const groups = searchFolderIcons(query, groupName).map((g) => ({ id: g.id, icons: g.icons.map((i) => i.id) }));
  const listed = groups.some((g) => g.icons.includes(current));
  return !listed && !query.trim() && (BROWSER_IDENTITY_LEGACY_ICONS as readonly string[]).includes(current) ? [{ id: "current", icons: [current] }, ...groups] : groups;
}

type Mark = "initial" | "icon" | "image";
/** The picture shown in the dialog: the identity's own (unchanged) or a newly picked one (its token goes with 保存). */
type Picture = { src: string; token?: string } | null;

export function IdentityEditDialog({ editing, onClose, onCreated }: { editing?: BrowserIdentityView; onClose(): void; onCreated?(view: BrowserIdentityView): void }) {
  const { t } = useI18n();
  const doc = useOwnerDocument();
  const [name, setName] = useState(editing?.name ?? "");
  const [color, setColor] = useState<BrowserIdentityColor | null>(editing ? editing.color : BROWSER_IDENTITY_COLORS[0]);
  const [initial, setInitial] = useState(editing?.initial ?? "");
  const [mark, setMark] = useState<Mark>(editing?.look?.kind ?? "initial");
  const [icon, setIcon] = useState<BrowserIdentityIcon>(editing?.look?.kind === "icon" ? editing.look.icon : "user");
  const [iconQuery, setIconQuery] = useState("");
  const [picture, setPicture] = useState<Picture>(editing?.look?.kind === "image" ? { src: editing.look.src } : null);
  const [customOpen, setCustomOpen] = useState(!!editing?.color && !isBrowserIdentityPreset(editing.color));
  const [hexDraft, setHexDraft] = useState(editing?.color && !isBrowserIdentityPreset(editing.color) ? editing.color.toUpperCase() : "");
  const [revision, setRevision] = useState(editing?.revision ?? 0);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const trimmed = name.trim();
  const shownInitial = [...initial.trim()][0] || [...trimmed][0] || "";
  const canPick = !!identityBridge()?.pickImage;
  const custom = color && !isBrowserIdentityPreset(color) ? color : null;
  const look: BrowserIdentityLook | undefined = mark === "icon" ? { kind: "icon", icon } : mark === "image" && picture ? { kind: "image", src: picture.src } : undefined;
  const nextLook: BrowserIdentityLookChange | null = lookChange(mark, icon, picture);

  async function pick() {
    const ids = identityBridge();
    if (!ids?.pickImage || picking) return;
    setPicking(true); setError(null);
    try {
      const picked = await ids.pickImage();
      if (picked) { setPicture(picked); setMark("image"); }
    } catch (e) { setError(t(identityImageError(code(e)))); }
    finally { setPicking(false); }
  }

  function typeHex(v: string) {
    setHexDraft(v);
    const hex = customIdentityColor(v);
    if (hex) setColor(hex);
  }

  async function submit() {
    if (!trimmed || busy) return;
    setBusy(true); setError(null);
    try {
      if (editing) {
        const change: BrowserIdentityChange = {};
        if (trimmed !== editing.name) change.name = trimmed;
        if (color && color !== editing.color) change.color = color;
        if (mark === "initial" && shownInitial && shownInitial !== editing.initial) change.initial = shownInitial;
        if (nextLook && !sameLook(nextLook, editing.look)) change.look = nextLook;
        if (Object.keys(change).length) await identityRequest((ids) => ids.update(editing.id, revision, change));
      } else {
        const initialChoice = mark === "initial" && initial.trim() ? shownInitial : undefined;
        const view = await identityRequest((ids) => ids.create(trimmed, color ?? BROWSER_IDENTITY_COLORS[0], initialChoice, nextLook && nextLook.kind !== "initial" ? nextLook : undefined));
        onCreated?.(view);
        // Its note has been read once an identity is made with it on screen (not while it still asked 「要看引导和提示吗？」).
        if (getGuides().asked) markGuideSeen("inline.browser.identity");
      }
      onClose();
    } catch (e) {
      const c = code(e);
      if (editing && c === "revision_conflict") {
        const fresh = identityById(editing.id);
        if (fresh) { setName(fresh.name); setColor(fresh.color); setInitial(fresh.initial); setRevision(fresh.revision); }
        setError(t("browser.identity.edit.conflict"));
      } else if (c.startsWith("browser_identity_image_")) setError(t(identityImageError(c)));
      else setError(c);
    } finally { setBusy(false); }
  }

  const title = t(editing ? "browser.identity.edit.renameTitle" : "browser.identity.edit.title");
  const swatch = (selected: boolean) => `flex h-7 w-7 items-center justify-center rounded-full border-2 ${selected ? "border-foreground" : "border-transparent hover:border-border"}`;
  const tint = browserIdentityCss(color);
  return createPortal(
    <div {...dialogScrim({ onDismiss: () => void (!busy && onClose()) })}>
      <div role="dialog" aria-modal="true" aria-label={title} data-identity-dialog={editing ? "edit" : "new"}
        className={dialogPanel({ width: null, className: "w-[26rem] p-4" })}
        onKeyDown={(e) => { if (e.key === "Escape" && !busy) onClose(); }}>
        <div className="flex items-center gap-2">
          <IdentityBadge view={{ name: trimmed, color, initial: shownInitial, look }} size={24} />
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
          <button type="button" title={t("browser.identity.page.cancel")} aria-label={t("browser.identity.page.cancel")} disabled={busy} onClick={onClose}
            className="shrink-0 rounded-md p-1 text-subtle hover:bg-surface-2 hover:text-foreground disabled:opacity-50"><X size={16} /></button>
        </div>
        {/* What an identity keeps apart, the first time one is made (lib/guides `inline.browser.identity`). */}
        {!editing && <div className="mt-3 empty:hidden"><InlineGuide id="inline.browser.identity" /></div>}
        <SettingsGroup agents="none" source="local">
        <label className="mt-3 block text-xs text-muted">{t("browser.identity.edit.name")}
          <input ref={input} value={name} maxLength={40} placeholder={t("browser.identity.edit.namePlaceholder")} data-identity-name
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !isImeComposing(e)) void submit(); }}
            className="mt-1 block w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground outline-none focus:border-accent" />
        </label>
        <div className="mt-3 flex items-center gap-1 text-xs text-muted">{t("browser.identity.edit.color")}<InfoTip>{t("browser.identity.color.info")}</InfoTip></div>
        <div role="radiogroup" aria-label={t("browser.identity.edit.color")} className="mt-1 flex flex-wrap gap-1">
          {BROWSER_IDENTITY_COLORS.map((c) => {
            const label = t(`browser.identity.color.${c}` as MessageKey);
            return (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={label} title={label} data-identity-color={c} onClick={() => { setColor(c); setCustomOpen(false); }}
                className={swatch(color === c)}>
                <span className="h-5 w-5 rounded-full" style={{ background: `var(--identity-${c})` }} />
              </button>
            );
          })}
          <button type="button" role="radio" aria-checked={!!custom} aria-label={t("browser.identity.color.custom")} title={t("browser.identity.color.custom")} data-identity-color="custom"
            onClick={() => { setCustomOpen(true); if (!hexDraft) setHexDraft((custom ?? "#3B82F6").toUpperCase()); if (!custom) setColor(customIdentityColor(hexDraft) ?? "#3b82f6"); }}
            className={swatch(!!custom)}>
            <span className="flex h-5 w-5 items-center justify-center rounded-full text-foreground" style={custom ? { background: browserIdentityCss(custom) } : { background: "conic-gradient(from 0deg, #ef4444, #eab308, #22c55e, #06b6d4, #6366f1, #d946ef, #ef4444)" }}>
              {!custom && <Palette size={12} className="text-white drop-shadow" />}
            </span>
          </button>
        </div>
        {customOpen && (
          <div className="mt-2 flex items-center gap-2 text-xs text-muted" data-identity-custom-color>
            <label className="flex items-center gap-2">{t("browser.identity.color.hex")}
              <input value={hexDraft} maxLength={7} spellCheck={false} aria-invalid={!customIdentityColor(hexDraft)} data-identity-hex
                onChange={(e) => typeHex(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !isImeComposing(e)) e.preventDefault(); }}
                className="w-[90px] rounded-md border border-border bg-background px-2 py-1 font-mono text-foreground outline-none focus:border-accent" />
            </label>
            {/* The colour well: the system picker; the hex field follows it, and the reverse. */}
            <span className="relative h-7 w-9 shrink-0 overflow-hidden rounded-md border border-border" style={{ background: custom ?? undefined }}>
              <input type="color" value={custom ?? "#3b82f6"} aria-label={t("browser.identity.color.pick")} title={t("browser.identity.color.pick")}
                onChange={(e) => typeHex(e.target.value.toUpperCase())} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" data-identity-color-well />
            </span>
            {!customIdentityColor(hexDraft) && <span className="text-caption text-danger">{t("browser.identity.color.invalid")}</span>}
          </div>
        )}
        <div className="mt-3 flex items-center gap-1 text-xs text-muted">{t("browser.identity.look")}<InfoTip>{t("browser.identity.look.info")}</InfoTip></div>
        <div className="mt-1" data-identity-mark={mark}>
          <Segmented<Mark> value={mark} label={t("browser.identity.look")} onChange={(v) => { setMark(v); setError(null); if (v === "image" && !picture && canPick) void pick(); }}
            options={[
              { value: "initial", label: t("browser.identity.look.initial") },
              { value: "icon", label: t("browser.identity.look.icon") },
              { value: "image", label: t("browser.identity.look.image"), ...(canPick ? {} : { title: t("browser.identity.image.unavailable") }) },
            ]} />
        </div>
        {mark === "initial" && (
          <label className="mt-2 block text-xs text-muted">{t("browser.identity.edit.initial")}
            <input value={initial} maxLength={2} placeholder={[...trimmed][0] ?? ""} onChange={(e) => setInitial(e.target.value)} data-identity-initial
              className="mt-1 block w-16 rounded-md border border-border bg-background px-2 py-1.5 text-center text-sm text-foreground outline-none focus:border-accent" />
          </label>
        )}
        {mark === "icon" && (
          // The folders' icon set (lib/folderIcons; owner 2026-12-03, one icon set), in its groups with a search; an
          // identity keeping a first-version icon the set names otherwise (house, building…) shows it first.
          <div className="mt-2">
            <input value={iconQuery} onChange={(e) => setIconQuery(e.target.value)} placeholder={t("section.lookIconSearch")} aria-label={t("section.lookIconSearch")} data-identity-icon-search
              className="mb-2 w-full rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-accent" />
            <div role="radiogroup" aria-label={t("browser.identity.look.icon")} className="h-[184px] overflow-y-auto rounded-md border border-border p-1" data-identity-icons>
              {iconGroups(icon, iconQuery, (g) => t(`section.iconGroup.${g}` as MessageKey)).map((g) => (
                <section key={g.id} data-icon-group={g.id}>
                  {g.id !== "current" && <p className="px-1 pt-1 text-caption text-subtle">{t(`section.iconGroup.${g.id}` as MessageKey)}</p>}
                  <div className="flex flex-wrap gap-0.5">
                    {g.icons.map((name) => {
                      const Icon = browserIdentityIcon(name);
                      const on = icon === name;
                      return Icon && (
                        <button key={name} type="button" role="radio" aria-checked={on} aria-label={name} title={name} data-identity-icon={name} onClick={() => setIcon(name as BrowserIdentityIcon)}
                          className={`flex h-7 w-7 items-center justify-center rounded-md border ${on ? "border-foreground bg-surface-2" : "border-transparent text-muted hover:bg-hover hover:text-foreground"}`}
                          style={on && tint ? { color: tint, background: `color-mix(in srgb, ${tint} 16%, transparent)` } : undefined}>
                          <Icon size={16} />
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
        )}
        {mark === "image" && (
          <div className="mt-2 flex items-center gap-3" data-identity-image={picture ? (picture.token ? "picked" : "saved") : "none"}>
            {picture ? <img src={picture.src} alt="" className="h-12 w-12 rounded-full object-cover ring-1 ring-border" />
              : <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-subtle"><ImagePlus size={20} /></span>}
            <div className="min-w-0">
              <button type="button" className={btn({ variant: "secondary", size: "sm" })} disabled={!canPick || picking || busy} onClick={() => void pick()} data-identity-pick-image>
                {t(picture ? "browser.identity.image.change" : "browser.identity.image.pick")}
              </button>
              <p className="mt-1 text-caption text-subtle">{t(canPick ? "browser.identity.image.hint" : "browser.identity.image.unavailable")}</p>
            </div>
          </div>
        )}
        </SettingsGroup>
        {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={btn({ variant: "ghost", size: "sm" })} disabled={busy} onClick={onClose}>{t("browser.identity.page.cancel")}</button>
          <button type="button" className={btn({ variant: "primary", size: "sm" })} disabled={!trimmed || busy || (customOpen && !customIdentityColor(hexDraft)) || (mark === "image" && !picture)} onClick={() => void submit()} data-identity-submit>
            {t(editing ? "browser.identity.edit.save" : "browser.identity.edit.create")}
          </button>
        </div>
      </div>
    </div>,
    doc.body,
  );
}
