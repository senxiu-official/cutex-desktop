// 气泡库 › a pack › 我的颜色 (chat-bubble-colors-v1, owner 2026-12-09): the viewer's own text and fill colours for the
// pack, a set for light and one for dark. They change only what this user sees (every message in that pack, whoever
// sent it). Each starts as the pack's own text colour and a transparent fill; a row, a mode or everything can go back
// to that. Choices come from the shared swatch range plus a custom colour (components/ColorChoices). Every change is
// saved at once against the revision last read; another device's change first (409) loads the host's record instead
// and says so. The preview uses the colours under the pointer, and says when the text could not keep the chosen
// colour (cutex-client picks a readable one; the saved one stays) or when contrast cannot be measured.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useI18n } from "../../i18n";
import { BubbleSkinBox } from "../../components/SkinnedBubble";
import { ColorChoices } from "../../components/ColorChoices";
import { ColorPopover, NO_COLOR } from "../../components/ColorPopover";
import { Button, InfoTip, ResetButton, ScopeBaseline, Segmented, SettingRow } from "../../components/settings/Form";
import { appSchemeNow, watchAppScheme } from "../../lib/theme";
import type { BubbleColorFallback, BubbleColorMode, BubbleLibraryEntry } from "../../../../shared/chatBubbles";
import { colorsKey, ensureColors, errorCode, readColors, saveColors, useBubbles } from "./store";
import { PREVIEW_PAGE, useBubbleColorsSupported, usePackSkin } from "./skin";

type Mode = "light" | "dark";
type Field = keyof BubbleColorMode;
type T = ReturnType<typeof useI18n>["t"];
const NONE: BubbleColorMode = { text: null, fill: null };

/** Why the text is not drawn in the chosen colour; an unknown reason keeps its code (R2). */
export function fallbackWords(t: T, reason: BubbleColorFallback | string): string {
  if (reason === "pack_text") return t("chat-bubbles.colors.fallback.pack");
  if (reason === "theme_text") return t("chat-bubbles.colors.fallback.theme");
  if (reason === "high_contrast_text") return t("chat-bubbles.colors.fallback.highContrast");
  if (reason === "unmeasurable") return t("chat-bubbles.colors.unmeasurableInfo");
  return t("chat-bubbles.colors.fallback.unknown", { code: reason });
}

/** The live preview: the sample message in `mode` with `colors`, and what the readability check did. */
function ColorPreview({ hostId, sha, mode, colors }: { hostId: string; sha: string; mode: Mode; colors: BubbleColorMode }) {
  const { t } = useI18n();
  const r = usePackSkin(hostId, sha, "right", { mode, colors });
  const plain = "rounded-2xl border border-border bg-bubble px-4 py-2";
  return (
    <div className="flex flex-col gap-1.5" data-bubble-colors-preview={mode} data-bubble-colors-fallback={r.fallback ?? ""}>
      <div className="flex justify-end rounded-lg border border-border p-3" style={{ background: PREVIEW_PAGE[mode].bg }} data-theme-preview={mode}>
        <BubbleSkinBox skin={r.skin} className={`w-fit max-w-full text-ui whitespace-pre-wrap ${r.skin ? "" : plain}`}>{t("chat-bubbles.sample.mine")}</BubbleSkinBox>
      </div>
      {r.fallback === "unmeasurable" ? (
        <p className="flex items-center gap-1 text-xs text-subtle">
          <span className="rounded border border-border px-1 text-caption text-muted">{t("chat-bubbles.colors.unmeasurable")}</span>
          {t("chat-bubbles.colors.unmeasurableShort")}
          <InfoTip>{fallbackWords(t, r.fallback)}</InfoTip>
        </p>
      ) : r.fallback ? (
        <p className="text-xs text-warn">{fallbackWords(t, r.fallback)}</p>
      ) : null}
      {r.linkFallback && <p className="text-xs text-subtle">{t("chat-bubbles.colors.linkFallback")}</p>}
    </div>
  );
}

/** 气泡库 › pack detail › 我的颜色; nothing when the host has no chat-bubble-colors-v1. */
export function BubbleColorsEditor({ hostId, entry }: { hostId: string; entry: BubbleLibraryEntry }) {
  const supported = useBubbleColorsSupported(hostId);
  if (!supported) return null;
  return <ColorsBody hostId={hostId} entry={entry} />;
}

function ColorsBody({ hostId, entry }: { hostId: string; entry: BubbleLibraryEntry }) {
  const { t } = useI18n();
  const sha = entry.sha256;
  const c = useBubbles((s) => s.colors[colorsKey(hostId, sha)]);
  const pack = useBubbles((s) => s.packs[sha]);
  useEffect(() => ensureColors(hostId, sha), [hostId, sha]);
  const scheme = useSyncExternalStore(watchAppScheme, appSchemeNow, appSchemeNow);
  const [mode, setMode] = useState<Mode>(scheme === "dark" ? "dark" : "light");
  const [hover, setHover] = useState<{ field: Field; hex: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = c?.state === "ready" ? c.value : null;
  const current = saved?.[mode] ?? NONE;
  const shown: BubbleColorMode = hover ? { ...current, [hover.field]: hover.hex } : current;
  const packText = pack?.state === "ready" ? pack.pack.manifest[mode].text.color : null;
  const save = async (change: Parameters<typeof saveColors>[2]) => {
    setBusy(true);
    setNotice(null);
    try {
      if ((await saveColors(hostId, sha, change)) === "conflict") setNotice({ tone: "info", text: t("chat-bubbles.colors.conflict") });
    } catch (e) {
      setNotice({ tone: "error", text: t("chat-bubbles.colors.saveFailed", { code: errorCode(e) }) });
    } finally {
      setBusy(false);
    }
  };
  const set = (field: Field, hex: string | null) => void save({ [mode]: { [field]: hex ? hex.toUpperCase() : null } });
  const allNone = !saved || [saved.light, saved.dark].every((m) => m.text === null && m.fill === null);
  let body: ReactNode;
  if (!c || c.state === "loading") body = <p className="py-2 text-xs text-subtle">{t("chat-bubbles.loading")}</p>;
  else if (c.state === "error") {
    body = (
      <div className="flex items-center justify-between gap-2 py-2 text-xs text-warn">
        {t("chat-bubbles.colors.loadFailed", { code: c.code })}
        <Button onClick={() => void readColors(hostId, sha)}>{t("chat-bubbles.colors.retry")}</Button>
      </div>
    );
  } else {
    // The palette opens over the preview above the rows: it shows its own.
    const preview = <div className="mb-3"><ColorPreview hostId={hostId} sha={sha} mode={mode} colors={shown} /></div>;
    body = (
      <>
        <ColorPreview hostId={hostId} sha={sha} mode={mode} colors={shown} />
        <SettingRow agents="none" source="host" label={t("chat-bubbles.colors.text")} hint={current.text ?? t("chat-bubbles.colors.packText", { hex: packText ?? "—" })}
          reset={<ResetButton disabled={busy || current.text === null} onClick={() => set("text", null)} />}>
          <ColorPopover color={current.text ?? packText ?? NO_COLOR} label={t("chat-bubbles.colors.text")} data-bubble-color="text">
            {preview}
            <ColorChoices value={current.text} disabled={busy} fallback={packText ?? "#1D1D1F"} onChange={(hex) => set("text", hex)}
              onPreview={(hex) => setHover(hex ? { field: "text", hex } : null)} />
          </ColorPopover>
        </SettingRow>
        <SettingRow agents="none" source="host" label={t("chat-bubbles.colors.fill")} hint={current.fill ?? t("chat-bubbles.colors.transparent")} info={t("chat-bubbles.colors.fillInfo")}
          reset={<ResetButton disabled={busy || current.fill === null} onClick={() => set("fill", null)} />}>
          <ColorPopover color={current.fill ?? NO_COLOR} label={t("chat-bubbles.colors.fill")} state={current.fill ? undefined : t("chat-bubbles.colors.transparent")} data-bubble-color="fill">
            {preview}
            <ColorChoices value={current.fill} disabled={busy} fallback="#FFFFFF" onChange={(hex) => set("fill", hex)}
              onPreview={(hex) => setHover(hex ? { field: "fill", hex } : null)} />
          </ColorPopover>
        </SettingRow>
        <SettingRow agents="none" source="host" label={t("chat-bubbles.colors.reset")}>
          <Button disabled={busy || (current.text === null && current.fill === null)} onClick={() => void save({ [mode]: { text: null, fill: null } })}>
            {t(mode === "dark" ? "chat-bubbles.colors.resetDark" : "chat-bubbles.colors.resetLight")}
          </Button>
          <Button disabled={busy || allNone} onClick={() => void save({ light: { text: null, fill: null }, dark: { text: null, fill: null } })}>{t("chat-bubbles.colors.resetAll")}</Button>
        </SettingRow>
      </>
    );
  }
  return (
    <section data-bubble-overrides={saved ? String(saved.revision) : ""} className="flex flex-col gap-1 border-t border-border pt-3">
      {/* Stored on the host for this user: said once, not on every row. */}
      <ScopeBaseline source="host">
      <SettingRow agents="none" source="host" label={t("chat-bubbles.colors.title")} info={t("chat-bubbles.colors.info")}>
        <Segmented<Mode> value={mode} label={t("chat-bubbles.colors.mode")} onChange={(m) => { setHover(null); setMode(m); }}
          options={[{ value: "light", label: t("chat-bubbles.preview.light") }, { value: "dark", label: t("chat-bubbles.preview.dark") }]} />
      </SettingRow>
      {body}
      {notice && <p role="status" className={`text-xs ${notice.tone === "error" ? "text-danger" : "text-subtle"}`} data-bubble-colors-notice={notice.tone}>{notice.text}</p>}
      </ScopeBaseline>
    </section>
  );
}
