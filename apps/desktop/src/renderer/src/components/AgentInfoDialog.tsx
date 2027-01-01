import { badgeColor, badgeDraft, validBadgeText, type BadgeTint } from "../lib/sessionBadge";
import { Icon, type IconName } from "@cutex-desktop/ui-icons";
import { BadgeTintPicker } from "./BadgeTintPicker";
// 编辑信息 (layout: owner 2026-12-18 direction A, .claude/previews/agent-edit-panel): a 48rem panel in two columns —
// names, badge, note and the two run switches on the left (all on one screen), the avatar on the right — with 确定 /
// 取消 fixed at the bottom; under 40rem of panel width the columns become two tabs (the everyday fields first).
// 显示名, avatar and note in one dialog; all are cutex session metadata
// (`cutex/session/metadata/update`), saved by the caller. 显示名 = cutex `displayNameOverride`, display
// only (lib/agentAlias): the real name stays what the agent is addressed by. Avatar tabs: 默认 = null
// (Settings → 外观 → 默认头像 decides: emoji from the id or the letter), 表情 = `emoji`, 图片 = `icon`
// pointing at a device-local picture (lib/agentPicture, saved here before the caller writes cutex),
// 颜色 = the circle colour. With `agent-avatar-color` the colour combines with the face (`color` on an
// emoji / icon avatar, a `color` avatar for the default face); without it 颜色 is a face of its own
// (`color` avatar: the glyph stays the default one) and a picked emoji uses the profile colour.
// 「拟人 / {{director}}头像」 = `icon` pointing at a 拟人头像包 picture (lib/portraitPacks) or a portrait of
// lib/directorAvatars (both resolved on this device); a Director sees that tab first and, with no avatar of its
// own yet, opens on it (nothing changes until a pick).
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { AvatarMode, SessionAvatar } from "@cutex-desktop/protocol";
import { useI18n, type MessageKey } from "../i18n";
import { AVATAR_VALUE_MAX, cleanAvatar, hashColor, isHexColor, type AgentInfo, type AgentInfoOptions } from "../lib/avatar";
import { ColorChoices } from "./ColorChoices";
import { ColorPopover } from "./ColorPopover";
import { DISPLAY_NAME_MAX } from "../lib/agentAlias";
import { agentPictureOf, avatarSourceProblem, newPictureAvatar, saveAgentPicture } from "../lib/agentPicture";
import { bundledEmoji } from "../lib/agentEmoji";
import { shownStyleAvatar } from "../lib/avatarStyleAssign";
import { themedEmoji } from "../lib/avatarThemes";
import { useAgentLook } from "../lib/agentLook";
import { closeDialog } from "../lib/contextMenu";
import { useUiPrefs } from "../lib/prefs";
import { Avatar } from "./Avatar";
import { ProjectBadge } from "./ProjectBadge";
import { isImeComposing } from "../lib/ime";
import { BadgeTextInput } from "./BadgeTextInput";
import { EmojiGrid } from "./EmojiGrid";
import { DirectorAvatarGrid } from "./DirectorAvatarGrid";
import { PortraitPackGrid } from "./PortraitPackGrid";
import { avatarTabs, initialAvatarTab, isGalleryAvatar, type AvatarTab } from "../lib/directorAvatars";
import { InfoTip, Segmented, Toggle } from "./settings/Form";
import { projectColor } from "../lib/sidebar";
import { AvatarIcons } from "./MyIcons";
import { ProfilePictureCrop } from "./settings/ProfilePictureCrop";
import { btn } from "./Button";
import { useOwnerDocument } from "../lib/ownerContext";
import { AgentOwnName } from "./AgentOwnName";
import { OwnerStartLockSwitch } from "./OwnerStartLockSwitch";
import { useStartLockWrite } from "../lib/ownerStartLock";
import { useAgentPictureUrl } from "../lib/agentAvatar";

type Kind = AvatarTab | "inherit";
/** 头像方式 as icons alone, when the row is too narrow for the words (Segmented `fit`). */
const KIND_ICON: Record<Kind, IconName> = { inherit: "profile", default: "avatarStyle", emoji: "avatar", color: "color", picture: "image", portrait: "avatarPortrait" };
/** Short words so the six fit one row (the owner's own: 跟账号变 / 当前风格 / 表情 / 颜色 / 图片 / 拟人); the full sentence as the tip. */
const KIND_LABEL: Record<Kind, MessageKey> = { inherit: "info.avatar.mode.inherit", default: "info.avatar.mode.default", emoji: "info.avatar.emoji", color: "info.avatar.color", picture: "info.avatar.picture", portrait: "info.avatar.mode.portrait" };
const KIND_TITLE: Partial<Record<Kind, MessageKey>> = { inherit: "avatarStyle.followProfile" as MessageKey, default: "avatarStyle.reset" as MessageKey, portrait: "info.avatar.gallery" };
/** Narrow panel: the everyday fields, or the avatar. */
type InfoTab = "basics" | "avatar";
/** What sits inside the circle (combined mode; 颜色 is not a face there). */
type Face = "default" | "emoji" | "picture" | "portrait";

const FIELD = "w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-accent";

/**
 * `embedded`: drawn as the agent page's 信息 tab (modules/conversation/AgentInfoTab) instead of a dialog — 保存 / 还原 in
 * the footer, no dialog to close and no Escape to cancel; the caller saves and redraws it from the saved values.
 */
export function AgentInfoDialog({ name, color, seed, initial, options, resolve, embedded = false, onDraft, busy = false }: { name: string; color: string | null; seed: string; initial: AgentInfo; options: AgentInfoOptions; resolve(v: AgentInfo | null): void; embedded?: boolean; /** Embedded: the value 保存 would write, after every draw (the page tells an unsaved edit by it). */ onDraft?(value: AgentInfo): void; /** Embedded: a save is in flight, 保存 waits for it (review of 09f54be3f P3-2). */ busy?: boolean }) {
  const doc = useOwnerDocument();
  const prefix = useId();
  const { t } = useI18n();
  const { portraitPacks } = useUiPrefs();
  // 仅重要智能体 draws the emoji too (the dot is a list-row thing, never this preview).
  const look = useAgentLook(seed);
  const emojiMode = look?.style?.kind !== "letter";
  const [resetStyle, setResetStyle] = useState(false);
  const theme = look?.themes;
  const isDirector = !!look?.isDirector;
  const { combineColor, editName, rename } = options;
  // 自己的名字 renamed in this dialog: the 显示名称 hint and placeholder follow (displayNameOverride stays).
  const [ownName, setOwnName] = useState(options.ownName ?? null);
  const realName = ownName && ownName !== options.ownName && options.realName === options.ownName ? ownName : options.realName;
  const start = options.editAvatarMode && initial.avatarMode === "inherit" ? null : initial.avatar;
  const [avatarMode, setAvatarMode] = useState<AvatarMode>(initial.avatarMode ?? null);
  const fixed = () => { if (options.editAvatarMode) setAvatarMode("fixed"); };
  const [kind, setKind] = useState<Kind>(() => options.editAvatarMode && initial.avatarMode === "inherit" ? "inherit" : initialAvatarTab(start, isDirector));
  const [face, setFace] = useState<Face>(() => { const k = initialAvatarTab(start, isDirector); return k === "color" ? "default" : k; });
  // 「{{director}}头像」: the picked portrait (an icon avatar; null = none picked yet).
  const [portrait, setPortrait] = useState<SessionAvatar | null>(isGalleryAvatar(start) && start ? { kind: "icon", value: start.value } : null);
  // Combined mode: the avatar's own circle colour (null = the profile colour).
  const [tint, setTint] = useState<string | null>(start?.kind === "color" ? start.value : isHexColor(start?.color) ? start.color : null);
  const [badgeText, setBadgeText] = useState(initial.badge?.text ?? "");
  const [badgeComposing, setBadgeComposing] = useState(false);
  const [badgeTint, setBadgeTint] = useState<BadgeTint>(initial.badge?.tint ?? "blue");
  const badge = badgeDraft(badgeText, badgeTint, initial.badge);
  const [alias, setAlias] = useState(initial.displayName ?? "");
  const [emoji, setEmoji] = useState(start?.kind === "emoji" ? start.value : "");
  // A typed emoji outside the bundled set opens 「其他…」 right away.
  const [otherOpen, setOtherOpen] = useState(start?.kind === "emoji" && !bundledEmoji(start.value));
  const [swatch, setSwatch] = useState(start?.kind === "color" ? start.value : (color ?? hashColor(name)));
  // 图片: the stored icon avatar (kept as is unless replaced) or a freshly cropped one.
  // A picture kept by cutex (session-avatar-pictures) is the stored picture too: shown from main's cache, kept as is.
  const [icon, setIcon] = useState<SessionAvatar | null>((start?.kind === "icon" && !isGalleryAvatar(start)) || start?.kind === "picture" ? start : null);
  const remoteStart = useAgentPictureUrl(start?.kind === "picture" ? start : null, seed);
  const [picture, setPicture] = useState<string | null>(() => (start?.kind === "icon" && !isGalleryAvatar(start) ? agentPictureOf(start) : null));
  const [fresh, setFresh] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState(initial.note ?? "");
  // cutex agent-memory-injection: shown when the caller passes the current value.
  const [memoryOn, setMemoryOn] = useState(initial.memoryInjection ?? true);
  const [autoOnline, setAutoOnline] = useState(initial.autoOnlineOnBoot ?? false);
  const keptCutexPicture = icon?.kind === "picture" && (combineColor ? face : kind) === "picture" ? icon : null;
  const avatar: SessionAvatar | null = kind === "inherit" ? null : keptCutexPicture ? keptCutexPicture : combineColor ? combinedAvatar(face, emoji, face === "portrait" ? portrait : icon, tint) :
    kind === "emoji" ? cleanAvatar({ kind: "emoji", value: emoji }) : kind === "color" ? { kind: "color", value: swatch } : kind === "picture" && icon ? { kind: "icon", value: icon.value } :
    kind === "portrait" && portrait ? { kind: "icon", value: portrait.value } : null;
  const shown: Kind = kind === "inherit" ? "inherit" : combineColor ? face : kind;
  const shownPicture = shown === "picture" ? (picture ?? (icon?.kind === "picture" ? remoteStart : null)) : null;
  const pick = (c: string) => { fixed(); if (combineColor) setTint(c); else setSwatch(c); };
  const picked = combineColor ? tint : swatch;
  const applyAvatarSwitch = () => {
    if (!options.avatarSwitch) return;
    const next = options.avatarSwitch.avatar;
    const nextKind = initialAvatarTab(next, isDirector);
    fixed();
    setResetStyle(false);
    setKind(nextKind);
    setFace(nextKind === "color" ? "default" : nextKind);
    if (next?.kind === "emoji") setEmoji(next.value);
    if (next?.kind === "color") setSwatch(next.value);
    if (nextKind === "portrait") setPortrait(next);
    else if (next?.kind === "icon") {
      setIcon(next);
      setFresh(false);
      setPicture(agentPictureOf(next));
    }
    setError(null);
  };
  const done = (v: AgentInfo | null) => {
    if (!embedded) closeDialog();
    resolve(v);
  };
  const save = () => {
    if (busy) return;
    if (badgeComposing || isImeComposing({ target: doc.activeElement })) return;
    if (options.editBadge && !validBadgeText(badgeText)) { setError(t("info.badgeHint")); return; }
    if (kind === "picture" && fresh && icon && picture) {
      try {
        saveAgentPicture(icon, picture);
      } catch {
        setError(t("info.avatar.pictureSaveFailed"));
        return;
      }
    }
    done(value());
  };
  /** What 保存 writes (also reported to an embedding page after each draw, `onDraft`). */
  function value(): AgentInfo {
    const baseAvatar = shown === "default" && resetStyle && look?.hostId ? shownStyleAvatar(seed, look.hostId) : avatar;
    const savedAvatar = baseAvatar && shown === "default" && resetStyle && combineColor && isHexColor(tint) ? { ...baseAvatar, color: tint.toLowerCase() } : baseAvatar;
    return { avatar: avatarMode === "inherit" && options.editAvatarMode ? null : savedAvatar, ...(options.editAvatarMode ? { avatarMode } : {}), note, ...(options.editBadge ? { badge } : {}), ...(editName ? { displayName: alias } : {}), ...(initial.memoryInjection !== undefined ? { memoryInjection: memoryOn } : {}), ...(initial.autoOnlineOnBoot !== undefined ? { autoOnlineOnBoot: autoOnline } : {}) };
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every draw: the draft is the whole form
  useEffect(() => { onDraft?.(value()); });
  const shownName = (editName ? alias.trim() : "") || (editName ? realName : name);
  const resetPreview = shown === "default" && resetStyle && look?.hostId ? shownStyleAvatar(seed, look.hostId) : avatar;
  const previewAvatar = resetPreview && shown === "default" && resetStyle && combineColor && isHexColor(tint) ? { ...resetPreview, color: tint.toLowerCase() } : resetPreview;
  const preview = { name: shownName, color, seed, avatar: previewAvatar, ...(options.editAvatarMode ? { avatarMode } : {}), picture: shown === "picture" ? shownPicture : null };
  const customEmoji = kind === "emoji" && !!emoji.trim() && !bundledEmoji(emoji);
  const rootRef = useRef<HTMLDivElement>(null);
  const wide = useWideDialog(rootRef);
  const [tab, setTab] = useState<InfoTab>("basics");
  // The lock is written at once, so its failure can arrive while 头像 is the tab shown (narrow): the footer carries it
  // then, so switching tabs never hides it (review 0882669d9 P2-2). With 基本信息 shown it stays under the switch only.
  const lockWrite = useStartLockWrite(options.startLock?.host ?? "", options.startLock?.sessionId ?? "");
  const lockError = options.startLock && lockWrite.error && !wide && tab !== "basics" ? t("agent-config.startLock.failedFor", { name: options.startLock.name, reason: lockWrite.error }) : null;
  return (
    <div
      ref={rootRef}
      data-agent-info=""
      data-layout={wide ? "wide" : "narrow"}
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(e) => {
        if (isImeComposing(e)) return;
        // Escape with the badge colour popover open closes only that popover (it has its own Escape). Inline
        // expanders such as the name history have none, so there Escape still cancels the dialog.
        if (e.key === "Escape") { if (!embedded && !rootRef.current?.querySelector('[data-color-popover-trigger][aria-expanded="true"]')) done(null); }
        else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
      }}
    >
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" className="hidden" aria-label={t("info.avatar.upload")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const problem = avatarSourceProblem(file);
          setError(problem ? t(problem === "type" ? "info.avatar.badType" : "info.avatar.tooLarge", { name: file.name }) : null);
          if (!problem) setCropFile(file);
        }} />
      {cropFile && (
        <ProfilePictureCrop file={cropFile} onCancel={() => setCropFile(null)}
          onConfirm={(next) => {
            fixed();
            setIcon(newPictureAvatar());
            setPicture(next);
            setFresh(true);
            setCropFile(null);
          }} />
      )}
      <div className="shrink-0 space-y-2.5 px-4 pt-4 pb-3">
        <div className="text-title font-semibold">{t("menu.editInfo").replace(/…$/, "")}</div>
        {/* Narrow (the panel under 40rem): two tabs, the everyday fields first (owner 2026-12-18, direction A). */}
        {!wide && (
          <div data-agent-info-tabs="">
            <Segmented<InfoTab> label={t("menu.editInfo").replace(/…$/, "")} value={tab} onChange={setTab}
              options={[{ value: "basics", label: t("info.tab.basics") }, { value: "avatar", label: t("info.avatar") }]} />
          </div>
        )}
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto px-4 pb-3 ${wide ? "grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] items-start gap-6" : ""}`}>
        {/* The tab not shown is hidden, never unmounted: a rename in progress and the typed fields stay as they are. */}
        <div data-agent-info-section="basics" hidden={!wide && tab !== "basics"} className="min-w-0">
          {editName ? (
            <div className="mb-3">
              {/* 显示名称 (owner 2026-11-05: folded in from the menu; first field, focused): what it changes sits behind the ⓘ. */}
              <div className="mb-1.5 flex items-center gap-1">
                <label className="text-xs text-muted" htmlFor={`${prefix}-alias`}>{t("info.displayName")}</label>
                <InfoTip id={`${prefix}-alias-hint`}>{ownName ? t("menu.displayNameHint", { name: ownName }) : t("menu.displayNameHintNoFormal")}</InfoTip>
              </div>
              <input id={`${prefix}-alias`} data-testid="agent-info-alias" aria-describedby={`${prefix}-alias-hint`} autoFocus value={alias} maxLength={DISPLAY_NAME_MAX} placeholder={realName} onChange={(e) => setAlias(e.target.value)} className={FIELD} />
            </div>
          ) : (
            <p className="mb-3 text-caption/[inherit] text-subtle">{t("info.displayNameUnsupported")}</p>
          )}
          {rename && (ownName || rename.archived) && <AgentOwnName host={rename.host} sessionId={rename.sessionId} revision={rename.revision} archived={rename.archived} ownName={ownName ?? ""} onRenamed={setOwnName} />}
          {options.editBadge && (
            <div className="mb-3" data-agent-info-badge="">
              <div className="mb-1.5 flex items-center gap-1">
                <label htmlFor={`${prefix}-badge`} className="text-xs text-muted">{t("info.badge")}</label>
                <InfoTip id={`${prefix}-badge-hint`}>{t("info.badgeHint")}</InfoTip>
              </div>
              <div className="flex items-start gap-2">
                <BadgeTextInput id={`${prefix}-badge`} data-testid="agent-info-badge" counter="inline" value={badgeText} onChange={setBadgeText} onCompositionChange={setBadgeComposing} className={FIELD} placeholder={t("info.badgePlaceholder")} />
                {/* r318 agent-badge-tint-hex: the shared colour range behind one swatch (it took three rows here). */}
                {options.badgeTintHex ? <ColorPopover color={projectColor(badgeColor(badgeTint))} label={t("info.badgeTint")}><BadgeTintPicker hex value={badgeTint} onChange={setBadgeTint} /></ColorPopover> : <span className="flex h-[34px] items-center"><BadgeTintPicker value={badgeTint} onChange={setBadgeTint} /></span>}
                {badge && <span className="flex h-[34px] items-center"><ProjectBadge badge={badge.text} color={badgeColor(badgeTint)} fit /></span>}
              </div>
            </div>
          )}
          <label htmlFor={`${prefix}-note`} className="mb-1.5 block text-xs text-muted">{t("info.note")}</label>
          <textarea id={`${prefix}-note`} data-testid="agent-info-note" rows={3} value={note} placeholder={t("info.notePlaceholder")} onChange={(e) => setNote(e.target.value)} className={FIELD} />
          {(initial.memoryInjection !== undefined || initial.autoOnlineOnBoot !== undefined || !!options.startLock) && (
            <div className="mt-3 space-y-2" data-agent-info-run="">
              {initial.memoryInjection !== undefined && (
                <div className="flex items-center gap-2 text-sm">
                  <Toggle id={`${prefix}-memory`} aria-describedby={`${prefix}-memory-hint`} data-testid="agent-info-memory" checked={memoryOn} onChange={setMemoryOn} size="sm" />
                  <label htmlFor={`${prefix}-memory`} className="cursor-pointer text-foreground">{t("agent-config.memoryInjection.label")}</label>
                  <InfoTip id={`${prefix}-memory-hint`}>{t("agent-config.memoryInjection.infoHint")}</InfoTip>
                  {memoryOn !== initial.memoryInjection && <span className="rounded bg-attention-soft px-1 text-caption text-warn-text" data-testid="agent-info-memory-pending">{t("agent-config.memoryInjection.nextLaunch")}</span>}
                </div>
              )}
              {initial.autoOnlineOnBoot !== undefined && (
                <div className="flex items-center gap-2 text-sm">
                  <Toggle id={`${prefix}-auto-online`} aria-describedby={`${prefix}-auto-online-hint`} data-testid="agent-info-auto-online" checked={autoOnline} onChange={setAutoOnline} size="sm" />
                  <label htmlFor={`${prefix}-auto-online`} className="cursor-pointer text-foreground">{t("agent-config.autoOnline.label")}</label>
                  <InfoTip id={`${prefix}-auto-online-hint`}>{t(options.startLock ? "agent-config.autoOnline.hintWithLock" : "agent-config.autoOnline.hint")}</InfoTip>
                </div>
              )}
              {options.startLock && <OwnerStartLockSwitch {...options.startLock} />}
            </div>
          )}
        </div>
        <div data-agent-info-section="avatar" hidden={!wide && tab !== "avatar"} className="min-w-0">
          {/* Narrow: the tab already says 头像. */}
          {wide && <div className="mb-1.5 text-xs text-muted">{t("info.avatar")}</div>}
          <div className="flex items-center gap-4 rounded-lg border border-border/70 bg-background/60 px-3 py-2.5">
            <Avatar {...preview} size={40} />
            {options.avatarSwitch && <button type="button" className="press text-xs text-accent hover:underline" onClick={applyAvatarSwitch}>
              {t(options.avatarSwitch.direction === "show" ? "menu.showAvatar" : "menu.hideAvatar")}
            </button>}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex min-w-0 items-center gap-2 rounded-md bg-surface-2/70 px-1.5 py-1" title={t("info.avatar.sidebarSize")}>
                <Avatar {...preview} size={20} />
                <span className="truncate text-sm">{shownName}</span>
                {badge && <ProjectBadge badge={badge.text} color={badgeColor(badgeTint)} fit />}
              </div>
              <div className="truncate px-0.5 text-caption/[inherit] text-subtle">{previewCaption(shown, emojiMode, emoji, shown === "portrait" ? !!portrait : !!shownPicture, t, portraitPacks.length > 0 && !!look && look.family !== "other")}{combineColor && tint ? ` · ${t("info.avatar.ownColor")}` : ""}</div>
            </div>
          </div>
          <div className="mt-2.5">
            {/* One row (owner 2026-12-18): icons alone, each named by its tip, when the labels do not fit (narrow, English). */}
            <Segmented<Kind>
              fit
              label={t("info.avatar")}
              value={kind}
              options={[...(options.editAvatarMode ? ["inherit" as const] : []), ...avatarTabs(isDirector)].map((k) => ({ value: k, label: t(KIND_LABEL[k]), title: KIND_TITLE[k] && t(KIND_TITLE[k]), compactIcon: <Icon name={KIND_ICON[k]} /> }))}
              onChange={(k) => {
                setKind(k);
                if (k === "inherit") setAvatarMode("inherit"); else fixed();
                if (k === "default") setResetStyle(true);
                if (k !== "color" && k !== "inherit") setFace(k);
                // Start 表情 from the emoji the agent shows now, so 「确定」 right away keeps the look.
                if (k === "emoji" && !emoji.trim() && emojiMode) setEmoji(themedEmoji(seed, theme).glyph);
                setError(null);
              }}
            />
          </div>
          <div className="mt-2 min-h-[4.5rem]">
            {kind === "inherit" && <p className="text-xs text-subtle">{t("avatarStyle.followProfileHint" as MessageKey)}</p>}
            {kind === "default" && (
              <p className="text-xs text-subtle">{t("avatarStyle.resetHint" as MessageKey)}</p>
            )}
            {kind === "emoji" && (
              <div className="space-y-2">
                <EmojiGrid value={emoji} onPick={(g) => { fixed(); setEmoji(g); }} className="max-h-52 overflow-y-auto pr-1" />
                {otherOpen ? (
                  <div className="space-y-1">
                    <input
                      autoFocus
                      value={customEmoji || !bundledEmoji(emoji) ? emoji : ""}
                      maxLength={AVATAR_VALUE_MAX}
                      placeholder={t("info.emojiPlaceholder")}
                      aria-label={t("info.avatar.other")}
                      onChange={(e) => { fixed(); setEmoji(e.target.value); }}
                      className={FIELD}
                    />
                    <p className="text-caption/[inherit] text-subtle">{t("info.avatar.otherHint")}</p>
                  </div>
                ) : (
                  <button type="button" onClick={() => setOtherOpen(true)} className="press rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-surface-2 hover:text-foreground">
                    {t("info.avatar.other")}
                  </button>
                )}
              </div>
            )}
            {kind === "color" && (
              <div className="space-y-2">
                {/* The shared colour range (components/ColorChoices), as 新建智能体 and Profile → 外观. */}
                <ColorChoices value={isHexColor(picked) ? picked : null} fallback={color && isHexColor(color) ? color : "#4c8dff"} onChange={pick}
                  leading={combineColor ? (
                    <button type="button" onClick={() => { fixed(); setTint(null); }} title={t("info.avatar.profileColor")} aria-label={t("info.avatar.profileColor")} aria-pressed={tint === null}
                      className="press h-6 rounded-full border border-dashed border-border px-2 text-caption/[inherit] text-muted hover:text-foreground aria-pressed:ring-2 aria-pressed:ring-accent aria-pressed:ring-offset-2 aria-pressed:ring-offset-surface">
                      {t("info.avatar.profileColor")}
                    </button>
                  ) : undefined} />
                <p className="text-xs text-subtle">{t(combineColor ? "info.avatar.colorHintCombined" : "info.avatar.colorHint")}</p>
                {!combineColor && <p className="text-caption/[inherit] text-subtle/80">{t("info.avatar.colorComboUnsupported")}</p>}
              </div>
            )}
            {kind === "picture" && (
              <div className="space-y-2">
                <button type="button" onClick={() => { setError(null); fileInput.current?.click(); }}
                  className="press flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface-2">
                  <Icon name="upload" />{t(picture ? "info.avatar.replacePicture" : "info.avatar.upload")}
                </button>
                <AvatarIcons onPick={url => { fixed(); setIcon(newPictureAvatar()); setPicture(url); setFresh(true); }} />
                <p className="text-xs text-subtle">{t(icon && !picture ? "info.avatar.pictureElsewhere" : "info.avatar.pictureHint")}</p>
              </div>
            )}
            {kind === "portrait" && (
              <div className={`space-y-2.5 overflow-y-auto pr-1 ${wide ? "max-h-72" : "max-h-64"}`}>
                <div className="space-y-1">
                  <div className="flex items-center gap-1 text-caption/[inherit] text-subtle">
                    {t("info.avatar.packs")}
                    {/* 「AI 生成，未精修…」 behind the ⓘ instead of a line over the grid. */}
                    <InfoTip id={`${prefix}-packs-hint`}>{t("avatarStyle.portrait.aiGenerated")}</InfoTip>
                  </div>
                  <PortraitPackGrid value={portrait} family={look?.family} aiNote={false} onPick={(next) => { fixed(); setPortrait(next); }} size={32} />
                </div>
                <div className="space-y-1">
                  <div className="text-caption/[inherit] text-subtle">{t("info.avatar.portrait")}</div>
                  <DirectorAvatarGrid value={portrait} onPick={(next) => { fixed(); setPortrait(next); }} columns={8} size={32} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* Fixed at the bottom (owner 2026-12-18): 确定 / 取消 never scroll away; errors of any tab show here. */}
      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-3" data-agent-info-footer="">
        {(error || lockError) && (
          <div className="mr-auto min-w-0">
            {error && <p role="alert" className="text-xs text-danger">{error}</p>}
            {lockError && <p role="alert" data-testid="agent-info-start-lock-footer-error" className="text-xs text-danger-text">{lockError}</p>}
          </div>
        )}
        <button type="button" onClick={() => done(null)} className={btn({ variant: "ghost" })} data-agent-info-cancel="">
          {t(embedded ? "info.revert" : "dialog.cancel")}
        </button>
        <button type="button" onClick={save} disabled={busy || (shown === "picture" && !icon)} title={busy ? t("info.saving") : undefined} className={btn({ variant: "primary" })} data-agent-info-save="" data-busy={busy ? "" : undefined}>
          {t(busy ? "info.saving" : embedded ? "info.save" : "dialog.ok")}
        </button>
      </div>
    </div>
  );
}

/** The panel is wide enough for two columns (40rem of its own width); measured, so a narrow window or a large font
 *  size falls back to the tabs. */
function useWideDialog(ref: React.RefObject<HTMLDivElement | null>): boolean {
  const [wide, setWide] = useState(() => {
    const win = typeof window === "undefined" ? null : window;
    if (!win) return true;
    const rem = parseFloat(win.getComputedStyle(win.document.documentElement).fontSize) || 16;
    return Math.min(48 * rem, win.innerWidth - 2 * rem) >= 40 * rem;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    const win = el?.ownerDocument.defaultView;
    if (!el || !win || typeof win.ResizeObserver !== "function") return;
    const measure = () => {
      const rem = parseFloat(win.getComputedStyle(el.ownerDocument.documentElement).fontSize) || 16;
      const width = el.getBoundingClientRect().width;
      if (width > 0) setWide(width >= 40 * rem);
    };
    measure();
    const ro = new win.ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return wide;
}

/** `portraits`: 拟人头像 themes are on (and fit the agent's family), so the default is a character avatar. */
function previewCaption(kind: Kind, emojiMode: boolean, emoji: string, hasPicture: boolean, t: (key: MessageKey) => string, portraits = false): string {
  if (kind === "inherit") return t("avatarStyle.followProfile" as MessageKey);
  if (kind === "default" || kind === "color" || (kind === "emoji" && !emoji.trim()) || ((kind === "picture" || kind === "portrait") && !hasPicture)) return t(portraits ? "info.avatar.followsPortrait" : emojiMode ? "info.avatar.followsEmoji" : "info.avatar.followsLetter");
  if (kind === "emoji") return t(bundledEmoji(emoji) ? "info.avatar.bundledEmoji" : "info.avatar.systemEmoji");
  if (kind === "portrait") return t("info.avatar.portraitLocal");
  return t("info.avatar.pictureLocal");
}

/** Combined mode: the face plus the avatar's own colour. An empty emoji / missing picture = the default face. */
function combinedAvatar(face: Face, emoji: string, icon: SessionAvatar | null, tint: string | null): SessionAvatar | null {
  const color = tint ? { color: tint } : {};
  if (face === "emoji" && emoji.trim()) return cleanAvatar({ kind: "emoji", value: emoji, ...color });
  if ((face === "picture" || face === "portrait") && icon) return cleanAvatar({ kind: "icon", value: icon.value, ...color });
  return tint ? { kind: "color", value: tint } : null;
}
