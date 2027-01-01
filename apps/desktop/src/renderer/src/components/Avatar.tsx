import { useState, type ReactNode } from "react";
import type { AvatarMode, SessionAvatar } from "@cutex-desktop/protocol";
import { useAgentAvatar, useAgentPictureUrl } from "../lib/agentAvatar";
import { avatarColor, hashColor } from "../lib/avatar";
import { agentPictureOf } from "../lib/agentPicture";
import { useDirectorAvatarUrl } from "../lib/directorAvatars";
import { portraitFor, portraitRefOf, usePortraitImage, usePortraitPacks } from "../lib/portraitPacks";
import { bundledEmoji, emojiTint, emojiUrl } from "../lib/agentEmoji";
import { letterTileRadius, letterTileSize, letterTileText } from "../lib/avatarDefault";
import { initialStem, twoLetterInitials } from "../lib/agentInitials";
import { getAppAvatarStyle } from "../lib/avatarStyle";
import { themedEmoji } from "../lib/avatarThemes";
import { useAgentLook, useMinorDot, useProjectStyleWorn } from "../lib/agentLook";
import { useHintLook, type AgentHint } from "../lib/agentHint";
import { pickStyleAvatar } from "../lib/avatarStyleAssign";
import { useStyleAssignmentPreview } from "../lib/avatarStylePreview";
import { useUiPrefs } from "../lib/prefs";
import { badgeBox, type AvatarBadgeTone, type AvatarStatus } from "../lib/avatarStatus";
import { projectIcon } from "../lib/projectIcons";
import { useProjectIcons } from "../lib/projectIconSync";
import { avatarCarriesMark, avatarMark, projectMarkText, type AvatarMark } from "../lib/projectMark";
import { ProjectMarkChip } from "./ProjectMarkChip";
import { badgeColor } from "../lib/sessionBadge";
import { useI18n } from "../i18n";
import { headwearBox, headwearFor, headwearSources, useSeasonalHeadwear, type HeadwearPicture } from "../lib/directorHeadwear";

/**
 * Small round avatar. Precedence: custom picture (device-local) / 「Director 头像」 portrait / a 拟人头像包 picture
 * (lib/portraitPacks: the stored one, or its stand-in when the pack no longer has it) → custom emoji (cutex metadata) →
 * a 拟人头像 pick when Settings → 外观 → 拟人头像 enables themes and the agent has no avatar of its own (the picture it is
 * given when one is stored: lib/portraitPacks portraitFor) →
 * the default (Settings → 外观 → 默认头像): an emoji picked from `seed` (the agent's cutexSessionId)
 * within its Profile's 头像主题 (lib/avatarThemes, lib/agentLook), or the letter. Colour: the avatar's
 * own (a `color` avatar, or `color` on an emoji / picture) → `color` (callers pass the Profile colour)
 * → the agent's Profile colour (lib/agentLook) → stable hash colour; emoji sit on a soft tint of it.
 * No `seed` and no `agent` (the owner, users) = always the letter: `initial` or the first char of the name, on the colour.
 * An agent without a `seed` or with one the snapshots do not hold (`agent` hint; owner 2026-11-01) = its letter tile.
 * Missing / broken pictures fall back to the default.
 *
 * An agent's letters (owner 2026-11-01): a rounded tile (lib/avatarDefault letterTileSize) with NO colour fill — a neutral
 * surface with readable ink; the model shows only through the provider-colour frame — and two letters (lib/agentInitials:
 * the agent's list initials from lib/agentLook, else `initial`, else the name's). With 默认头像 = 仅重要智能体 an agent that
 * is not important (lib/avatarDefault isMinorAgent) shows this tile (still called the dot in code) instead of a default
 * avatar, and does so in every place and state — sidebar rows big or small, Rail, tray, header, messages, strips, peers,
 * pickers — so an agent's avatar is the same everywhere (rule A); with 默认头像 = 字母 every agent without one does.
 *
 * `status` (docs/design/040 §3.1, lib/avatarStatus): what the agent is doing, drawn here the same at every
 * site — the running ring, the corner badge (需要你 / ? / ! / unread; a dot under 24 px), the presence dot
 * (online green, unknown hollow) and, offline / unknown, a faded face. The badge and dot cut into the avatar with a
 * 2 px edge in `--avatar-cut` (default the card background; a site on another surface sets it).
 * The frame (owner 2026-11-01; 2026-12-10 option 甲): every round face — picture, emoji, letter — is clipped to its circle
 * with an outline in the agent's provider colour (lib/avatarThemes providerTint, `--prov-*`; a neutral hairline when the
 * agent is unknown): 1.5 px from 24 px up, 1 px below, in every state. The model colour is never greyed: status is told by
 * brightness, shape and motion instead — offline fades the face (letters / picture / emoji) to 30 % on a hollow
 * background, unknown (连接中) to 45 % with the hollow dot, and the running ring sits 2 px further out (1 px under 24 px)
 * so it reads as a second ring even when the accent and the model colour are alike. A status change never moves, resizes
 * or re-crops the face. The letter tile keeps its shape and gets the same outline. 头像底色 (UiPrefs.avatarTint) only decides what is behind a
 * picture: nothing (无) or a 16 % backdrop of the provider colour (按模型) — the outline is the same, never doubled.
 * `cutout` (the desktop's agent tiles, owner 2026-10-24: 「不要框，png 没背景」): a picture is drawn whole in the
 * box the caller sizes (size only picks the picture resolution) — not clipped to a circle, no edge, no tint, no
 * project mark — so a transparent portrait stands on what is
 * behind it; an emoji / letter / dot face stays round.
 *
 * A Director (lib/agentLook `isDirector`) wears its headwear (Settings → 外观 → 主管头饰, lib/directorHeadwear) on
 * avatars of 28 px and more: over the face, sticking out above it; under the ring / badges. Not on a minor dot or a
 * cut-out portrait. An Operator carries no avatar marker (owner 2026-11-01: the O chip is gone); its role shows in
 * text (header, menus) and, if 副主管也戴 is on, in its headwear.
 *
 * The owner's badge on an agent (cutex `badge`, lib/agentLook) is drawn as that mark too (owner 2026-10-27): bottom-left,
 * the same box and font rules, in the badge's tint; on a Director it replaces the project's text (lib/projectMark avatarMark).
 */
export function Avatar({ name, color, avatar, avatarMode: draftMode, picture, size = 28, initial: given, seed, hostId, status, cutout, agent }: { name: string; color?: string | null; avatar?: SessionAvatar | null; avatarMode?: AvatarMode; picture?: string | null; size?: number; initial?: string | null; seed?: string | null; /** When provided, look up the agent only within this host's sidebar. */ hostId?: string; status?: AvatarStatus | null; cutout?: boolean; /** An agent without a `seed` (or one the snapshots do not hold): what is known of it (lib/agentHint AgentHint). */ agent?: AgentHint | null }) {
  const { avatarTint, directorHeadwear, operatorHeadwear, seasonalHeadwear } = useUiPrefs();
  const projectIcons = useProjectIcons();
  const festival = useSeasonalHeadwear(seasonalHeadwear);
  const look = useAgentLook(seed, hostId);
  // No avatar from the caller: the agent's own, from the one source (lib/agentAvatar; a personal assistant's 头像 too).
  const own = useAgentAvatar(avatar === undefined ? seed : null, hostId);
  if (avatar === undefined) avatar = own;
  if (hostId && seed && !look) { avatar = null; picture = null; }
  // A picture kept by cutex (session-avatar-pictures): read once per host + version through main
  // (lib/agentPictureRemote); its legacy avatar is drawn while it loads or when it cannot be read.
  const remote = useAgentPictureUrl(avatar, seed, hostId);
  if (avatar?.kind === "picture" && !remote) avatar = avatar.fallback ?? null;
  // An agent the snapshots do not hold (being created, another host, deleted; owner 2026-11-01): its letter tile with the
  // initials the sidebar gives it and the model colour if the caller knows it (lib/agentHint useHintLook), never a picked
  // emoji / portrait (its Profile and project are unknown) nor a person's round letter on a fill.
  const unknownAgent = !look && (!!seed || agent != null);
  const hinted = useHintLook(name, agent, unknownAgent);
  const mode = draftMode !== undefined ? draftMode : look?.avatarMode ?? null;
  const fixedLetter = draftMode !== undefined ? mode === "fixed" && !avatar : look?.fixedLetter ?? (mode === "fixed" && !avatar);
  const style = fixedLetter || unknownAgent ? { kind: "letter" as const } : look?.style ?? getAppAvatarStyle();
  // Inheritance is draw-time intent: stale stored pictures and planned fixed assignments never win.
  if (mode === "inherit" || fixedLetter) { avatar = null; picture = null; }
  const preview = useStyleAssignmentPreview(hostId && !look ? null : seed, hostId);
  const planned = mode === "inherit" || fixedLetter ? null : preview;
  // A 「Director 头像」 portrait (lib/directorAvatars) resolves on this device even when the caller passes no picture.
  const portrait = useDirectorAvatarUrl(avatar);
  // 拟人头像包: the stored picture (or its stand-in), else the enabled themes' pick for an agent with no avatar — the
  // one it gets stored (skipping pictures its project wears), so a new agent's picture never switches when that lands.
  const { index } = usePortraitPacks();
  const projectWorn = useProjectStyleWorn(mode === "inherit" || style.kind === "letter" ? null : seed, !!avatar, hostId);
  const worn = mode === "inherit" ? undefined : projectWorn;
  const fromPack = usePortraitImage(portraitFor(index, avatar ?? planned, seed, look?.family, style.kind === "portrait" ? style.portraitThemes : [], worn)?.picture, size);
  const stored = (picture !== undefined ? picture : (agentPictureOf(avatar) ?? remote)) ?? portrait ?? (portraitRefOf(avatar) ? fromPack : null);
  const dot = useMinorDot(seed, avatar, stored, hostId);
  const [broken, setBroken] = useState<string | null>(null);
  // The themes' pick never turns a minor agent's dot into a face (仅重要智能体 still decides).
  const pictureUrl = stored ?? (dot ? null : fromPack);
  const shown = pictureUrl && pictureUrl !== broken ? pictureUrl : null;
  const packPicture = !!shown && shown === fromPack;
  // An agent's letters are its list initials wherever it is drawn (lib/agentLook), so a caller without the row agrees.
  const initial = (seed ? look?.initial : null) || given || hinted?.initial || (seed ? twoLetterInitials(initialStem(name)) : ([...name.trim()][0]?.toUpperCase() ?? "?"));
  const base = avatarColor(avatar) ?? color ?? look?.color ?? hashColor(name);
  // A cut-out avatar without a picture: the round face at half the box (a 96 px circle would outweigh the portraits).
  if (cutout && !shown) size = Math.round(size / 2);
  // The frame's outline (see above): the provider colour, 1.5 px (1 px under 24 px), the same in every state.
  const tint = look ? (look.tint ?? look.family) : (hinted?.tint ?? null);
  const prov = `var(--prov-${tint ?? "other"})`;
  const small = size < 24;
  const edge = tint ? `inset 0 0 0 ${small ? 1 : 1.5}px ${prov}` : "inset 0 0 0 1px color-mix(in oklab, var(--fg) 12%, transparent)";
  // Offline / unknown (option 甲): the face fades, the frame stays; offline drops the face's background (hollow).
  const presence = status?.presence ?? null;
  const fade = presence === "offline" ? FADE_OFFLINE : presence === "unknown" ? FADE_UNKNOWN : null;
  const hollow = presence === "offline";
  // The running ring's extra distance from the frame (2 px; 1 px under 24 px).
  const ringGap = small ? 1 : 2;
  const defaultAvatar = !dot && seed && style.kind === "emoji" ? pickStyleAvatar(style, index, look?.family ?? null, seed, worn) : null;
  const glyph = dot || shown ? null : avatar?.kind === "emoji" ? avatar.value : planned?.kind === "emoji" ? planned.value : seed && style.kind !== "letter" ? (defaultAvatar?.value ?? themedEmoji(seed, look?.themes).glyph) : null;
  // An agent with no face to show: its letter tile (see above); people (no seed, no `agent`) keep the round letter on their colour.
  const tile = dot || ((!!seed || unknownAgent) && !shown && !glyph);
  let face;
  if (cutout && shown) {
    return (
      <div className="relative flex h-full w-full min-h-0 select-none items-end justify-center" data-avatar="cutout" aria-hidden>
        <img src={shown} alt="" draggable={false} className="max-h-full max-w-full object-contain" onError={() => setBroken(pictureUrl)} />
      </div>
    );
  }
  if (tile) {
    // The letter tile (owner 2026-10-24 option 甲: square, so it never reads as the round host dot beside it; 2026-11-01:
    // no fill, two letters). Running = the tile's edge lights up.
    const d = letterTileSize(size);
    const radius = letterTileRadius(d);
    const label = letterTileText(initial, d);
    face = (
      <div className="flex shrink-0 items-center justify-center" style={{ width: size, height: size }} data-avatar={dot ? "dot" : "letter"} aria-hidden>
        <span
          data-minor-tile=""
          className="relative flex items-center justify-center font-semibold leading-none whitespace-nowrap"
          data-avatar-frame={tint}
          data-avatar-fade={fade ?? undefined}
          style={{ width: d, height: d, borderRadius: radius, fontSize: label.fontSize, letterSpacing: label.letterSpacing, background: hollow ? "transparent" : "var(--surface)", color: fade ? `color-mix(in oklab, var(--fg) ${Math.round(84 * fade)}%, transparent)` : "color-mix(in oklab, var(--fg) 84%, var(--surface))", boxShadow: edge }}
        >
          {label.text}
          {status?.running && <span className="agent-ring-tile" style={{ inset: -(2 + ringGap), borderRadius: radius + 2 + ringGap, animationPlayState: status.runningPaused ? "paused" : undefined }} data-running-paused={status.runningPaused ? "" : undefined} aria-hidden />}
        </span>
      </div>
    );
  } else {
    // 头像底色 = 按模型 puts a picture on its provider colour; otherwise the picture is as it is (no Profile colour behind it).
    const tinted = !!shown && avatarTint === "provider" && !!look;
    const content = shown ? <img src={shown} alt="" draggable={false} width={size} height={size} className={`h-full w-full ${packPicture ? "object-contain" : "object-cover"}`} onError={() => setBroken(pictureUrl)} /> : glyph ? <EmojiGlyph glyph={glyph} size={Math.round(size * 0.64)} /> : initial;
    face = (
      <div
        className="relative flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold text-white"
        style={{ width: size, height: size, fontSize: size * 0.45, background: hollow || (shown && !tinted) ? "transparent" : shown ? `color-mix(in oklab, ${prov} 16%, var(--bg))` : glyph ? emojiTint(base) : base, color: hollow && !shown && !glyph ? base : undefined }}
        data-avatar={shown ? "picture" : glyph ? "emoji" : "letter"}
        data-avatar-frame={tint}
        data-avatar-tint={tinted ? tint : undefined}
        data-avatar-fade={fade ?? undefined}
        aria-hidden
      >
        {/* The box is reserved before the picture loads (`width`/`height` on top of the fixed px face div), so a
            loading portrait, its letter / emoji stand-in and a swap between them never move the row around it. */}
        {fade ? <span data-avatar-content="" className="flex h-full w-full items-center justify-center" style={{ opacity: fade }}>{content}</span> : content}
        {/* The frame's outline, over the picture so a pale one doesn't melt into the card. */}
        <span data-avatar-edge="" className="pointer-events-none absolute inset-0 rounded-full" style={{ boxShadow: edge }} />
      </div>
    );
  }
  // The mark (lib/projectMark): a Director's project mark and / or the owner's badge, bottom-left, mirroring the corner
  // badge; not on small avatars or a minor tile.
  const marked = !dot && avatarCarriesMark(size);
  const directed = marked && look?.isDirector ? look.project : null;
  const directedIcon = directed ? projectIcon(projectIcons, directed.hostId, directed.id) : null;
  // A lucide icon is drawn as the glyph (ProjectMarkChip); text / emoji icons are the text.
  const projectMark = directed ? { text: projectMarkText(directedIcon, directed.mark), color: directed.color, icon: directedIcon?.picture || directedIcon?.kind === "icon" ? directedIcon : null } : null;
  const mark = marked ? avatarMark(projectMark, look?.badge ? { text: look.badge.text, color: badgeColor(look.badge.tint) } : null) : null;
  const hat = dot || cutout || !look ? null : headwearFor(directorHeadwear, look, size, { operators: operatorHeadwear, seasonal: festival });
  if (hat) face = <HeadwearFrame size={size} style={hat} fade={fade}>{face}</HeadwearFrame>;
  if (!status || (!status.running && !status.badge && !status.presence)) return mark?.text ? <AvatarMarkFrame size={size} mark={mark}>{face}</AvatarMarkFrame> : face;
  return <AvatarStatusFrame size={size} status={status} minorDot={tile} ringGap={ringGap} mark={mark?.text ? mark : null}>{face}</AvatarStatusFrame>;
}

/** How far an offline / unknown (连接中) face fades (option 甲, owner 2026-12-10); its frame keeps the model colour. */
const FADE_OFFLINE = 0.3;
const FADE_UNKNOWN = 0.45;

const BADGE_TONE: Record<AvatarBadgeTone, { background: string; color: string }> = {
  attention: { background: "var(--attention)", color: "var(--on-attention)" },
  danger: { background: "var(--danger-solid)", color: "#ffffff" },
  accent: { background: "var(--accent)", color: "var(--on-accent)" },
};

type DirectorMark = AvatarMark;

/** The face with the Director's headwear over it (lib/directorHeadwear: the owner's fit, relative to the diameter). */
function HeadwearFrame({ size, style, fade, children }: { size: number; style: HeadwearPicture; fade?: number | null; children: ReactNode }) {
  const box = headwearBox(style, size);
  const { src, srcSet } = headwearSources(style);
  return (
    <span className="relative inline-flex shrink-0" data-avatar-headwear={style}>
      {children}
      <img src={src} srcSet={srcSet} sizes={`${Math.ceil(box.width)}px`} alt="" aria-hidden draggable={false} data-headwear={style} className="pointer-events-none absolute max-w-none select-none" style={fade ? { ...box, opacity: fade } : box} />
    </span>
  );
}

/** An avatar without a status layer that still carries the project mark. */
function AvatarMarkFrame({ size, mark, children }: { size: number; mark?: DirectorMark | null; children: ReactNode }) {
  return (
    <span className="relative inline-flex shrink-0">
      {children}
      {mark && <ProjectMarkChip size={size} mark={mark} />}
    </span>
  );
}

/** The status layer round an avatar (Avatar `status`): ring, corner badge, presence dot (the face itself fades offline). */
function AvatarStatusFrame({ size, status, minorDot, ringGap, mark, children }: { size: number; status: AvatarStatus; minorDot: boolean; ringGap: number; mark?: DirectorMark | null; children: ReactNode }) {
  const { t } = useI18n();
  const { presence, badge } = status;
  const box = badgeBox(size);
  const withText = box.text && badge?.text != null;
  const dotSize = Math.min(10, Math.max(6, Math.round(size * 0.26)));
  return (
    <span
      className="relative inline-flex shrink-0"
      data-avatar-status=""
      data-avatar-running={status.running ? "" : undefined}
      data-avatar-presence={presence ?? undefined}
      // Not confirmed yet: a faded face with a hollow grey dot — 「连接中」, not offline.
      data-status-unknown={presence === "unknown" ? "" : undefined}
      title={presence === "unknown" ? t("status.unknown") : undefined}
    >
      {children}
      {status.running && !minorDot && <span className="agent-ring" style={{ inset: -(3 + ringGap), animationPlayState: status.runningPaused ? "paused" : undefined }} data-running-paused={status.runningPaused ? "" : undefined} aria-hidden />}
      {badge && (
        <span
          data-avatar-badge={badge.tone}
          // A labelled badge (the unread corner) is read out; the others repeat words the site already shows.
          {...(badge.label ? { role: "img", "aria-label": badge.label } : { "aria-hidden": true })}
          className="pointer-events-none absolute flex items-center justify-center rounded-full font-fixed font-semibold whitespace-nowrap tabular-nums"
          style={{
            ...BADGE_TONE[badge.tone],
            top: withText ? -4 : -1,
            right: withText ? -5 : -1,
            height: withText ? box.height : Math.min(box.height, 10),
            minWidth: withText ? box.height : Math.min(box.height, 10),
            padding: withText ? "0 4px" : 0,
            fontSize: box.height >= 18 ? 11 : box.height >= 16 ? 10.5 : 9,
            lineHeight: 1,
            boxShadow: "0 0 0 2px var(--avatar-cut, var(--bg))",
          }}
        >
          {withText ? badge.text : null}
        </span>
      )}
      {mark && <ProjectMarkChip size={size} mark={mark} dot={presence === "online" || presence === "unknown"} />}
      {presence === "online" && (
        <span data-avatar-dot="online" aria-hidden className="pointer-events-none absolute -right-0.5 -bottom-0.5 rounded-full" style={{ width: dotSize, height: dotSize, background: "var(--ok)", boxShadow: "0 0 0 2px var(--avatar-cut, var(--bg))" }} />
      )}
      {presence === "unknown" && (
        <span role="img" aria-label={t("status.unknown")} data-avatar-dot="unknown" className="absolute -right-0.5 -bottom-0.5 rounded-full border-[1.5px] border-subtle bg-background" style={{ width: dotSize, height: dotSize }} />
      )}
    </span>
  );
}

/** A bundled emoji picture (the same on every OS), or the character in the system font if it is not ours. */
export function EmojiGlyph({ glyph, size }: { glyph: string; size: number }) {
  const emoji = bundledEmoji(glyph);
  const url = emoji && emojiUrl(emoji);
  if (url) return <img src={url} alt={emoji.name} draggable={false} className="block shrink-0" style={{ width: size, height: size }} />;
  return <span className="leading-none" style={{ fontSize: size * 0.94 }}>{glyph}</span>;
}
