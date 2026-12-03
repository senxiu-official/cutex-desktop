import { useI18n, type MessageKey } from "../../i18n";
import { AVATAR_TINTS, setUiPref, uiPrefDefault, useUiPrefs } from "../../lib/prefs";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useApp } from "../../store";
import { usePortraitThemes } from "../../lib/portraitThemes";
import { collectionStatus, hasPortraitCollections, usePortraitCollections } from "../../lib/portraitCollections";
import { getAppAvatarStyle, useAvatarStyleVersion } from "../../lib/avatarStyle";
import { AVATAR_SUB, HEADWEAR_SUB } from "../../lib/portraitSettingsNav";
import { ONBOARDING_FACES } from "../../lib/onboardingFaces";
import { headwearSources, type DirectorHeadwear } from "../../lib/directorHeadwear";
import { DEFAULT_PORTRAIT_PACK } from "../../../../shared/portraitDefaults";
import { AvatarStyleLabel } from "./AvatarStylePicker";
import { ResetButton, Section, Segmented, SettingRow, SubPageRow, Toggle } from "./Form";

/** 完整头像主题 in a few words: 「已下载 2 / 20 · 1 个有更新」 (the bundled pack's themes); null where there is none. */
function useLibrarySummary(): string | null {
  const { t } = useI18n();
  const view = usePortraitCollections();
  const { themes } = usePortraitThemes();
  if (!hasPortraitCollections()) return null;
  if (!view) return t("common.loading");
  const states = themes.filter((th) => th.bundled && th.pack === DEFAULT_PORTRAIT_PACK).map((th) => collectionStatus(view, th.theme).kind);
  const installed = states.filter((k) => k === "installed" || k === "update").length;
  const updates = states.filter((k) => k === "update").length;
  const base = t("portraitLib.summary", { installed, total: states.length });
  return updates ? `${base} · ${t("portraitLib.summaryUpdates", { n: updates })}` : base;
}

/** Up to three faces of the portrait themes in use (their shipped covers), for the 头像 row's summary. */
function StyleFaces() {
  const style = getAppAvatarStyle();
  if (style.kind !== "portrait") return null;
  const faces = style.portraitThemes.map((k) => ONBOARDING_FACES.get(k)).filter((u): u is string => !!u).slice(0, 3);
  if (!faces.length) return null;
  return (
    <span aria-hidden className="mr-1.5 inline-flex -space-x-1.5 align-middle">
      {faces.map((url) => <img key={url} src={url} alt="" draggable={false} className="h-5 w-5 rounded-full object-cover ring-2 ring-surface" />)}
    </span>
  );
}

/** The Director's headwear style as a small picture (none: nothing). */
function HeadwearThumb({ style }: { style: DirectorHeadwear }) {
  if (style === "none") return null;
  const { src, srcSet } = headwearSources(style);
  return <img aria-hidden src={src} srcSet={srcSet} sizes="28px" alt="" draggable={false} className="mr-1.5 inline-block h-4 w-7 object-contain align-middle" />;
}

/**
 * 外观's 「头像」 card (owner 2026-11-28, docs/design/settings-rules.md §8–§9): two rows that open a sub-page each, with
 * what is set there now — 头像 (faces of the themes in use, the style, the full themes downloaded) and 头饰 (the
 * Director's headwear) — each followed by its short settings, which stay here: 默认头像 and 头像底色 under 头像, 副主管也戴
 * and 节日头饰 under 头饰. The galleries and lists are on the sub-pages (lib/portraitSettingsNav). Stored keys unchanged.
 */
export function AvatarEntrySection() {
  const { t } = useI18n();
  const ui = useUiPrefs();
  useAvatarStyleVersion();
  const library = useLibrarySummary();
  const openSettings = useApp((s) => s.openSettings);
  return (
    <Section id={settingsAnchorId("avatar")} title={t("avatarPage.title")} hint={t("avatarPage.cardHint")}>
      <SubPageRow
        title={t("avatarPage.styleRow")}
        summary={<span data-avatar-summary=""><StyleFaces /><AvatarStyleLabel style={getAppAvatarStyle()} />{library ? ` · ${library}` : ""}</span>}
        onOpen={() => openSettings("appearance", { sub: AVATAR_SUB })}
      />
      <SettingRow agents="none" source="local" label={t("avatarStyle.important" as MessageKey)} info={t("avatarStyle.importantHint" as MessageKey)}>
        <Toggle checked={ui.agentAvatarDefault === "important"} onChange={(v) => setUiPref("agentAvatarDefault", v ? "important" : "emoji")} />
      </SettingRow>
      <SettingRow agents="none" source="local" label={t("appearance.avatarTint")} info={t("appearance.avatarTintHint")} reset={<ResetButton disabled={ui.avatarTint === uiPrefDefault("avatarTint")} onClick={() => setUiPref("avatarTint", uiPrefDefault("avatarTint"))} />}>
        <Segmented value={ui.avatarTint} options={AVATAR_TINTS.map((v) => ({ value: v, label: t(`appearance.avatarTint.${v}` as MessageKey) }))} onChange={(v) => setUiPref("avatarTint", v)} />
      </SettingRow>
      <SubPageRow
        title={t("appearance.headwear")}
        summary={<span data-headwear-summary=""><HeadwearThumb style={ui.directorHeadwear} />{t(`appearance.headwear.${ui.directorHeadwear}` as MessageKey)}</span>}
        onOpen={() => openSettings("appearance", { sub: HEADWEAR_SUB })}
      />
      <SettingRow agents="none" source="local" label={t("appearance.headwear.operators")} info={t("appearance.headwear.operatorsHint")} reset={<ResetButton disabled={ui.operatorHeadwear} onClick={() => setUiPref("operatorHeadwear", true)} />}>
        <Toggle checked={ui.operatorHeadwear} onChange={(v) => setUiPref("operatorHeadwear", v)} disabled={ui.directorHeadwear === "none"} />
      </SettingRow>
      <SettingRow agents="none" source="local" label={t("appearance.headwear.seasonal")} info={t("appearance.headwear.seasonalHint")} reset={<ResetButton disabled={ui.seasonalHeadwear} onClick={() => setUiPref("seasonalHeadwear", true)} />}>
        <Toggle checked={ui.seasonalHeadwear} onChange={(v) => setUiPref("seasonalHeadwear", v)} disabled={ui.directorHeadwear === "none"} />
      </SettingRow>
    </Section>
  );
}
