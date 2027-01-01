// Appearance: colors, fonts, layout and default avatar display live on this desktop.
// Portrait themes are local; the explicitly scoped bulk action writes avatars to their hosts.
import { APP_NAME } from "../../../../shared/brand";
import { PAGE_HEAD_TABS, setUiPref, uiPrefDefault, useUiPrefs, type PageHeadTabs } from "../../lib/prefs";
import { useState, useSyncExternalStore } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { setAppearance, useAppearance, useFontStatus, type Density } from "../../lib/appearance";
import { settingsAnchorId } from "../../lib/settingsNav";
import { applyContrast, applyDarkPalette, applyLightPalette, applyTheme, appSchemeNow, DARK_PALETTES, LIGHT_PALETTES, PALETTE_SWATCH, loadContrast, loadDarkPalette, loadLightPalette, loadTheme, watchAppScheme, type ContrastPref, type DarkPalette, type LightPalette, type ThemePref } from "../../lib/theme";
import { ScriptText } from "../ScriptText";
import { applyAccent, DEFAULT_ACCENT, loadAccent, type AccentPref } from "../../lib/accent";
import { AccentPicker } from "./AccentPicker";
import { ColorPreview } from "./ColorPreview";
import { AppearanceNumberRow, FontRow } from "./AppearanceRows";
import { ResetButton, Section, Segmented, Select, SettingRow, SwatchPicker } from "./Form";
import { PreviewBand } from "./PreviewBand";
import { FontPackRow } from "./FontPackSettings";
import { IconPackSection } from "./IconPackSection";
import { AppIconSection } from "./AppIconPicker";
import { BUNDLED_LATIN_FONTS, PACK_FONTS } from "../../../../shared/fontCatalog";
import { WorkSurfaceSection } from "../WorkSurfaceSettings";
import { AvatarEntrySection } from "./AvatarSettings";
import { SettingsSections } from "../../modules/Outlet";
import { NAME_GROUPINGS, NAME_READINGS, nameComparer } from "@cutex-desktop/cutex-client/nameOrder";
import { nameOrderOf } from "../../lib/rosterOrder";

// The fonts that come with the desktop (shared/fontCatalog.ts) first: they are always there.
const LATIN = [...BUNDLED_LATIN_FONTS, "Inter", "IBM Plex Sans", "Segoe UI", "Source Sans 3", "Noto Sans", "Source Serif 4", "Lora", "Georgia"];
const CJK = [...PACK_FONTS.map((e) => e.family), "Noto Sans CJK SC", "Noto Sans SC", "Source Han Sans SC", "Microsoft YaHei", "PingFang SC", "HarmonyOS Sans SC", "MiSans", "LXGW WenKai", "Noto Serif CJK SC", "Noto Serif SC", "Source Han Serif SC", "KingHwa_OldSong"];
const MONO = ["JetBrains Mono", "Cascadia Code", "Cascadia Mono", "IBM Plex Mono", "Fira Code", "Consolas", "Maple Mono", "Sarasa Mono SC"];
// The shared font preview (not translated: it shows glyphs, not words). Mixed Latin / CJK with
// curly quotes in both contexts, since U+2018/2019/201C/201D pick their font by context
// (lib/fontRuns.ts); the code line shows the glyphs people check a coding font for (0O 1lI).
// The owner's sample (2026-10-15): twelve greetings for the interface line (Korean added 2026-10-18,
// with a break after 欢迎：); the dialogue — curly quotes in Latin and CJK context, nested ‘…’, and a
// last quotation left open — for the conversation. Each preview also starts with a line in the UI
// language saying where these fonts are used (appearance.fontPreview.*Line), shown in the same font.
const SAMPLE_UI = `Le Café de ${APP_NAME} 的留言板上，写着各种欢迎：\n欢迎 · 歡迎 · Hello · G’day · Привет · Bonjour · Hola · Olá · Ciao · Hallo · こんにちは · 안녕하세요。`;
const SAMPLE_CHAT = [
  "“To be, or not to be: that is the question.” Someone had scribbled it in a corner.",
  "“仰观宇宙之大，俯察品类之盛。” 有人用另一种笔迹在下面答道。",
  "“Is ‘仰观宇宙之大’ your answer to Shakespeare?” the first writer asked.",
  "“只是觉得，回答 ‘To be, or not to be’ 之前，不妨先看看这个世界。",
].join("\n");
const SAMPLE_CODE = "const xs = arr.map((v) => v * 2); // 0O 1lI {} [] != ===";


export function AppearancePage() {
  const ui = useUiPrefs();
  const defaultIconStyle = uiPrefDefault("projectIconStyle");
  const { t } = useI18n();
  const a = useAppearance();
  const fonts = useFontStatus();
  const [theme, setTheme] = useState<ThemePref>(loadTheme);
  const [contrast, setContrast] = useState<ContrastPref>(loadContrast);
  const [lightPalette, setLightPalette] = useState<LightPalette>(loadLightPalette);
  const [darkPalette, setDarkPalette] = useState<DarkPalette>(loadDarkPalette);
  const [accent, setAccent] = useState<AccentPref>(loadAccent);
  // What the 颜色 preview shows: a palette / accent under the pointer before it is picked, else the picked one.
  const [pointLight, setPointLight] = useState<LightPalette | null>(null);
  const [pointDark, setPointDark] = useState<DarkPalette | null>(null);
  const [pointAccent, setPointAccent] = useState<AccentPref | null>(null);
  const scheme = useSyncExternalStore(watchAppScheme, appSchemeNow, appSchemeNow);
  const pickAccent = (v: AccentPref) => {
    setAccent(v);
    applyAccent(v);
  };
  return (
    <>
      <Section id={settingsAnchorId("colors")} title={t("appearance.colors")}  >
        <SettingRow agents="none" source="local" label={t("shell.theme")}>
          <Segmented
            value={theme}
            options={(["system", "light", "dark"] as ThemePref[]).map((v) => ({ value: v, label: t(`shell.theme.${v}` as MessageKey) }))}
            onChange={(v) => {
              setTheme(v);
              applyTheme(v);
            }}
          />
        </SettingRow>
        {/* Both palettes always (owner 2026-10-18): the theme switches quickly from the identity menu. */}
        <SettingRow agents="none" source="local" label={t("appearance.lightPalette")}>
          <SwatchPicker<LightPalette>
            label={t("appearance.lightPalette")}
            value={lightPalette}
            options={LIGHT_PALETTES.map((v) => ({ value: v, label: t(`appearance.palette.${v}` as MessageKey), colors: PALETTE_SWATCH[v] }))}
            onPoint={setPointLight}
            onChange={(v) => {
              setLightPalette(v);
              applyLightPalette(v);
            }}
          />
        </SettingRow>
        <SettingRow agents="none" source="local" label={t("appearance.darkPalette")}>
          <SwatchPicker<DarkPalette>
            label={t("appearance.darkPalette")}
            value={darkPalette}
            options={DARK_PALETTES.map((v) => ({ value: v, label: t(`appearance.palette.${v}` as MessageKey), colors: PALETTE_SWATCH[v] }))}
            onPoint={setPointDark}
            onChange={(v) => {
              setDarkPalette(v);
              applyDarkPalette(v);
            }}
          />
        </SettingRow>
        {/* 强调色 (owner 2026-11-25): switches, links, focus and selection; each theme gets a readable value (lib/accent),
            shown in the card's preview below (owner 2026-11-28: one band for palettes and accent, no sample chips). */}
        <SettingRow agents="none" source="local" label={t("appearance.accent")} info={t("appearance.accentHint")}
          reset={<ResetButton disabled={accent === DEFAULT_ACCENT} onClick={() => pickAccent(DEFAULT_ACCENT)} />}>
          <AccentPicker label={t("appearance.accent")} value={accent} onChange={pickAccent} onPoint={setPointAccent} />
        </SettingRow>
        <SettingRow agents="none" source="local" label={t("shell.contrast")} info={t("shell.contrastHint")}>
          <Segmented
            value={contrast}
            options={(["standard", "high", "max"] as ContrastPref[]).map((v) => ({ value: v, label: t(`shell.contrast.${v}` as MessageKey) }))}
            onChange={(v) => {
              setContrast(v);
              applyContrast(v);
            }}
          />
        </SettingRow>
        <ColorPreview light={pointLight ?? lightPalette} dark={pointDark ?? darkPalette} accent={pointAccent ?? accent} contrast={contrast} scheme={scheme} />
      </Section>

      <Section id={settingsAnchorId("fonts")} title={t("appearance.fonts")} info={t("appearance.fontsHint")}  >
        {fonts.phase === "loading" && <p role="status" className="text-xs text-subtle">{t("appearance.fontsLoading")}</p>}
        {fonts.phase === "unsupported" && <p role="status" className="text-xs text-warn">{t("appearance.fontsUnsupported")}</p>}
        {fonts.phase === "ready" && fonts.failedFamilies.length > 0 && <p role="status" className="text-xs text-warn">{t("appearance.fontsFallback", { fonts: fonts.failedFamilies.join(", ") })}</p>}
        {/* 界面 / 对话 / 代码, each CJK first, each followed by its own live preview (owner 2026-10-18, F6). */}
        <FontRow field="cjkFont" label={t("appearance.cjkFont")} info={t("appearance.cjkFontHint")} value={a.cjkFont} fonts={CJK} cjkFonts={CJK} onChange={(v) => setAppearance({ cjkFont: v })} />
        <FontRow field="uiFont" label={t("appearance.uiFont")} info={t("appearance.uiFontHint")} value={a.uiFont} fonts={[...LATIN, ...CJK]} cjkFonts={CJK} onChange={(v) => setAppearance({ uiFont: v })} />
        <PreviewBand inline label={t("appearance.fontPreview.ui")}>
          <p className="text-ui/[inherit] leading-relaxed whitespace-pre-line" style={{ fontFamily: "var(--font-sans)" }}><ScriptText text={`${t("appearance.fontPreview.uiLine")}\n${SAMPLE_UI}`} /></p>
        </PreviewBand>
        <FontRow field="chatCjkFont" label={t("appearance.chatCjkFont")} value={a.chatCjkFont} fonts={CJK} cjkFonts={CJK} defaultLabel={t("appearance.followUi")} onChange={(v) => setAppearance({ chatCjkFont: v })} />
        <FontRow field="chatFont" label={t("appearance.chatFont")} value={a.chatFont} fonts={[...LATIN, ...CJK]} cjkFonts={CJK} defaultLabel={t("appearance.followUi")} onChange={(v) => setAppearance({ chatFont: v })} />
        <AppearanceNumberRow field="chatFontSize" label="appearance.chatFontSize" unit="px" />
        <PreviewBand inline label={t("appearance.fontPreview.chat")}>
          <p className="font-chat-context whitespace-pre-line leading-relaxed" style={{ fontSize: "var(--chat-font-size)" }}><ScriptText text={`${t("appearance.fontPreview.chatLine")}\n${SAMPLE_CHAT}`} /></p>
        </PreviewBand>
        <FontRow field="monoCjkFont" label={t("appearance.monoCjkFont")} info={t("appearance.monoCjkFontHint")} value={a.monoCjkFont} fonts={CJK} cjkFonts={CJK} defaultLabel={t("appearance.followUi")} onChange={(v) => setAppearance({ monoCjkFont: v })} />
        <FontRow field="monoFont" label={t("appearance.monoFont")} value={a.monoFont} fonts={MONO} mono onChange={(v) => setAppearance({ monoFont: v })} />
        <AppearanceNumberRow field="monoFontSize" label="appearance.monoFontSize" unit="px" />
        <PreviewBand inline label={t("appearance.fontPreview.code")}>
          <p className="break-all whitespace-pre-line font-mono" style={{ fontSize: "var(--mono-font-size, 13px)" }}>{`// ${t("appearance.fontPreview.codeLine")}\n${SAMPLE_CODE}`}</p>
        </PreviewBand>
        {/* 中文字体包 last, as one quiet management line (owner 2026-12-17: it only serves the font choice above; not the
            card's first row). */}
        <FontPackRow />
      </Section>

      <Section id={settingsAnchorId("layout")} title={t("appearance.layout")}  >
        <SettingRow agents="none" source="local" label={t("appearance.projectIconStyle")} hint={t("appearance.projectIconStyleHint")}
          reset={<ResetButton disabled={ui.projectIconStyle === defaultIconStyle} onClick={() => setUiPref("projectIconStyle", defaultIconStyle)} />}>
          <Segmented label={t("appearance.projectIconStyle")} value={ui.projectIconStyle}
            options={(["tint", "line"] as const).map((v) => ({ value: v, label: t(v === "tint" ? "appearance.projectIconStyle.tint" : "appearance.projectIconStyle.line") }))}
            onChange={(v) => setUiPref("projectIconStyle", v)} />
        </SettingRow>
        <AppearanceNumberRow field="zoom" label="appearance.zoom" hint="appearance.zoomHint" unit="%" step={5} commitOnRelease />
        {/* 对话区宽度 moved to 会话 → 宽度 (design 006 v1). */}
        <SettingRow agents="none" source="local" label={t("appearance.density")} info={t("appearance.densityHint")}>
          <Segmented<Density>
            value={a.density}
            options={(["compact", "standard", "comfortable"] as const).map((v) => ({ value: v, label: t(`appearance.density.${v}` as MessageKey) }))}
            onChange={(v) => setAppearance({ density: v })}
          />
        </SettingRow>
        <PageHeadTabsRow />
        <NameOrderRows />
      </Section>

      {/* 头像 (owner 2026-11-27): one row with a summary; every avatar setting is on its sub-page. */}
      <AvatarEntrySection />
      <IconPackSection />

      {/* Module cards (e.g. 聊天气泡, chat-bubbles, owner 2026-12-07). */}
      <SettingsSections page="appearance" />

      <WorkSurfaceSection />


      {/* 应用图标 last (owner 2026-11-28: rarely changed). */}
      <AppIconSection />
    </>
  );
}

const PAGE_HEAD_TABS_KEY = { auto: "appearance.pageHeadTabs.auto", icons: "appearance.pageHeadTabs.icons", text: "appearance.pageHeadTabs.text", both: "appearance.pageHeadTabs.both" } as const satisfies Record<PageHeadTabs, MessageKey>;

/** 页面标签 (owner 2026-12-11): how the 项目 / 个人助理 pages' title-bar tabs show (components/PageHeadRow). */
function PageHeadTabsRow() {
  const { t } = useI18n();
  const look = useUiPrefs().pageHeadTabs;
  return (
    <SettingRow agents="none" source="local" label={t("appearance.pageHeadTabs")} info={t("appearance.pageHeadTabsHint")}>
      <Segmented
        value={look}
        options={PAGE_HEAD_TABS.map((v) => ({ value: v, label: t(PAGE_HEAD_TABS_KEY[v]) }))}
        onChange={(v) => setUiPref("pageHeadTabs", v)}
      />
    </SettingRow>
  );
}

/** A fixed mixed list shown in the current name order under the two rows (design 060 §5.1). */
const NAME_SAMPLE = ["Zoe", "张三", "agent10", "Alice", "李四", "agent2", "김민수", "田中", "山田", "Bob", "1号"];

/**
 * 名字排序 / 汉字读法 (design 060 §5.1, lib/rosterOrder): how names are listed everywhere. Each follows the
 * UI language until picked; 恢复默认 goes back to following it.
 */
function NameOrderRows() {
  const { t, locale } = useI18n();
  const ui = useUiPrefs();
  const order = nameOrderOf(locale, ui);
  const sample = [...NAME_SAMPLE].sort(nameComparer(order, locale)).join(" · ");
  return (
    <>
      <SettingRow agents="none" source="local" label={t("appearance.nameGrouping")} hint={t("appearance.nameGroupingHint")} reset={<ResetButton disabled={ui.nameGrouping === null} onClick={() => setUiPref("nameGrouping", null)} />}>
        <Segmented
          value={order.grouping}
          options={NAME_GROUPINGS.map((v) => ({ value: v, label: t(`appearance.nameGrouping.${v}` as MessageKey), title: t(`appearance.nameGrouping.${v}.tip` as MessageKey) }))}
          onChange={(v) => setUiPref("nameGrouping", v)}
        />
      </SettingRow>
      <SettingRow agents="none" source="local" label={t("appearance.nameReading")} hint={t("appearance.nameReadingHint")} sample={<span data-name-order-sample="">{t("appearance.nameOrderSample", { names: sample })}</span>} reset={<ResetButton disabled={ui.nameReading === null} onClick={() => setUiPref("nameReading", null)} />}>
        <Segmented
          value={order.reading}
          options={NAME_READINGS.map((v) => ({ value: v, label: t(`appearance.nameReading.${v}` as MessageKey) }))}
          onChange={(v) => setUiPref("nameReading", v)}
        />
      </SettingRow>
    </>
  );
}
