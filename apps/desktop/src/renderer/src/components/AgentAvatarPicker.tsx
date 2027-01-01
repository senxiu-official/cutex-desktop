// Draft appearance for a new agent; the creator persists it through session metadata. A new Director
// (「设为{{director}}」 ticked) sees 「{{director}}头像」 (lib/directorAvatars) above the emoji; anyone else below them.
// 「拟人」 (lib/portraitPacks, the profile's family first) comes first once Settings → 外观 → 拟人头像 enables themes, else last.
import type { SessionAvatar } from "@cutex-desktop/protocol";
import { Icon } from "@cutex-desktop/ui-icons";
import { useRef, useState } from "react";
import { useI18n, type MessageKey } from "../i18n";
import { AVATAR_VALUE_MAX, avatarWithColor, cleanAvatar, hashColor } from "../lib/avatar";
import { ColorChoices } from "./ColorChoices";
import { Avatar } from "./Avatar";
import type { AgentHint } from "../lib/agentHint";
import { EmojiGrid } from "./EmojiGrid";
import { DirectorAvatarGrid } from "./DirectorAvatarGrid";
import { PortraitPackGrid } from "./PortraitPackGrid";
import { useUiPrefs } from "../lib/prefs";
import type { PortraitFamily } from "../lib/portraitPacks";
import { avatarPickerSections } from "../lib/directorAvatars";
import { avatarSourceProblem, newPictureAvatar } from "../lib/agentPicture";
import { Popover } from "./Menu";
import { AvatarIcons } from "./MyIcons";
import { ProfilePictureCrop } from "./settings/ProfilePictureCrop";

export function AgentAvatarPicker({ name, color, value, picture, director = false, family = null, hint = null, combine = false, follow = null, onChange, onOpen }: {
  /** `human-agent-avatar-mode` (r318): 跟随 Profile, the agent created with avatarMode inherit. Picking a face turns it off
   *  (the page's onChange). */
  follow?: { on: boolean; onChange(on: boolean): void } | null;
  /** The host has `agent-avatar-color`: a colour joins the emoji / picture (as 编辑信息), else it replaces it. */
  combine?: boolean;
  name: string;
  /** The new agent's host / project / model: without an avatar it shows the letter tile the sidebar will draw (components/Avatar `agent`). */
  hint?: AgentHint | null;
  /** The agent is created as a Director: its portraits come first. */
  director?: boolean;
  /** The profile's model family (拟人 shows it first). */
  family?: PortraitFamily | null;
  color: string | null;
  value: SessionAvatar | null;
  picture: string | null;
  onChange(value: SessionAvatar | null, picture?: string): void;
  onOpen(): void;
}) {
  const { t } = useI18n();
  const fileInput = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const { portraitPacks } = useUiPrefs();
  const packsFirst = portraitPacks.length > 0;
  const packs = (
    <div className="space-y-1">
      <div className="text-caption/[inherit] text-subtle">{t("info.avatar.packs")}</div>
      <PortraitPackGrid value={value} family={family} columns={7} size={28} onPick={(next) => onChange(next)} className="max-h-56 overflow-y-auto pr-1" />
    </div>
  );
  // With `agent-avatar-color` (combine) a colour joins an emoji / picture face; otherwise it is the face.
  const joins = combine && (value?.kind === "emoji" || value?.kind === "icon");
  const tint = value?.kind === "color" ? value.value : joins ? (value?.color ?? null) : null;
  const label = `${t("info.avatar")} / ${t("info.avatar.color")}`;
  return (
    <>
    <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" className="hidden" aria-label={t("info.avatar.upload")}
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        const problem = avatarSourceProblem(file);
        setFileError(problem ? t(problem === "type" ? "info.avatar.badType" : "info.avatar.tooLarge", { name: file.name }) : null);
        if (!problem) setCropFile(file);
      }} />
    {cropFile && <ProfilePictureCrop file={cropFile} onCancel={() => setCropFile(null)}
      onConfirm={(next) => { onChange(newPictureAvatar(), next); setCropFile(null); }} />}
    <Popover align="right" width="w-72" onOpen={onOpen} triggerTitle={label}
      trigger={<><Avatar name={name} color={color} avatar={value} picture={picture} agent={hint ?? {}} size={20} /><span>{label}</span><Icon name="expand" size="xs" /></>}>
      {(close) => (
        <div className="space-y-3 p-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-subtle">{label}</span>
            <div className="flex items-center gap-1">
              {follow && <button type="button" aria-pressed={follow.on} data-avatar-follow="" data-tip={t("avatarStyle.followProfileHint" as MessageKey)}
                onClick={() => { onChange(null); follow.onChange(true); }}
                className={`rounded-md px-2 py-1 text-xs hover:bg-surface-2 ${follow.on ? "bg-surface-2 text-foreground ring-1 ring-accent" : ""}`}>{t("avatarStyle.followProfile" as MessageKey)}</button>}
              <button type="button" aria-pressed={!value && !follow?.on} onClick={() => onChange(null)} className="rounded-md px-2 py-1 text-xs hover:bg-surface-2">{t("avatarStyle.reset" as MessageKey)}</button>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Avatar name={name} color={color} avatar={value} picture={picture} agent={hint ?? {}} size={40} />
            <button type="button" onClick={() => { close(); setFileError(null); fileInput.current?.click(); }}
              className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface-2">
              <Icon name="upload" />{t(picture ? "info.avatar.replacePicture" : "info.avatar.upload")}
            </button>
          </div>
          <p className="text-caption/[inherit] text-subtle">{t("info.avatar.pictureHint")}</p>
          <AvatarIcons onPick={url => { onChange(newPictureAvatar(), url); close(); }} />
          {packsFirst && packs}
          {avatarPickerSections(director).map((section) => section === "director" ? (
            <div key={section} className="space-y-1">
              <div className="text-caption/[inherit] text-subtle">{t("info.avatar.portrait")}</div>
              <DirectorAvatarGrid columns={7} size={32} value={value} onPick={(next) => onChange(next)} className="max-h-48 overflow-y-auto pr-1" />
            </div>
          ) : (
            <EmojiGrid key={section} columns={8} className="max-h-48 overflow-y-auto pr-1" value={value?.kind === "emoji" ? value.value : null}
              onPick={(emoji) => onChange({ kind: "emoji", value: emoji })} />
          ))}
          {!packsFirst && packs}
          <input aria-label={t("info.avatar.emoji")} placeholder={t("info.emojiPlaceholder")} maxLength={AVATAR_VALUE_MAX}
            value={value?.kind === "emoji" ? value.value : ""} onChange={(e) => onChange(cleanAvatar({ kind: "emoji", value: e.target.value }))}
            className="w-full rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" />
          <ColorChoices value={tint} fallback={color ?? hashColor(name)} onChange={(c) => onChange(avatarWithColor(value, c, combine))}
            leading={joins && value?.color ? (
              <button type="button" onClick={() => { const { color: _c, ...face } = value; onChange(face as SessionAvatar); }} title={t("info.avatar.profileColor")} aria-label={t("info.avatar.profileColor")}
                className="press h-6 rounded-full border border-dashed border-border px-2 text-caption/[inherit] text-muted hover:text-foreground">
                {t("info.avatar.profileColor")}
              </button>
            ) : undefined} />
        </div>
      )}
    </Popover>
    {fileError && <span role="alert" title={fileError} className="max-w-40 truncate text-caption/[inherit] text-danger">{fileError}</span>}
    </>
  );
}
