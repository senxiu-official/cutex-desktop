// 设置 → 外观 → 字体 → 中文字体包 (shared/fontCatalog.ts; owner 2026-11-28: the pack only serves the font choice, so it
// is one row of the 字体 card, not a card or a module). The row says whether the pack is downloaded and its size, with
// 下载并安装 / 继续下载 and 删除; 导入字体包… (main's folder dialog) and 打开文件夹 as small links under it; the long
// explanation in its ⓘ. Picking a pack font in a font row downloads it from there (PackFontProgress under that row:
// progress, 取消, the error and 重试), and the row switches once installed (lib/fontPack pickPackFont).
// Nothing here reads files.
import { useState } from "react";
import { FONT_PACK_ARCHIVE, PACK_FONTS, type FontPackDownload, type FontPackImportResult } from "../../../../shared/fontCatalog";
import { useI18n, type MessageKey } from "../../i18n";
import { cancelFontPackDownload, downloadFontPack, importFontPack, openFontPackFolder, removeFontPack, useFontPack, usePackFontPickCount } from "../../lib/fontPack";
import { fontLabel } from "../../lib/fontPreview";
import { formatSize } from "../../lib/docPreview";
import { settingsAnchorId } from "../../lib/settingsNav";
import { bridge } from "../../bridge";
import { deferWithUndo } from "../../lib/undoToast";
import { Button, Notice, RemoveButton, SettingRow, SettingsGroup, TextLink } from "./Form";

type Line = { text: string; tone: "info" | "warn" };

/** 中文字体包's row in the 字体 card (anchor `fontPack`). */
export function FontPackRow() {
  const { t, locale } = useI18n();
  const pack = useFontPack();
  const picks = usePackFontPickCount();
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  /** 删除 clicked: the row reads as not installed until the 撤销 toast goes (then the files go) or 撤销 brings it back. */
  const [removing, setRemoving] = useState(false);
  if (!bridge.fontPack) return null;
  const download = pack?.download;
  const running = !!download && download.phase !== "failed";
  const installed = PACK_FONTS.filter((e) => {
    const f = pack?.families.find((x) => x.id === e.id);
    return f && f.installed === f.total;
  }).length;
  const anyInstalled = !removing && !!pack?.families.some((f) => f.installed > 0);
  const status = removing ? "missing" : installed === PACK_FONTS.length ? "imported" : anyInstalled ? "partial" : "missing";
  const run = async (action: () => Promise<Line[]>) => {
    setBusy(true);
    try {
      setLines(await action());
    } catch (error) {
      setLines([{ text: t("appearance.fontPack.failed", { error: error instanceof Error ? error.message : String(error) }), tone: "warn" }]);
    } finally {
      setBusy(false);
    }
  };
  const describe = (result: FontPackImportResult | null): Line[] => {
    if (!result || result.canceled) return [];
    const out: Line[] = [];
    if (result.imported.length > 0) out.push({ text: t("appearance.fontPack.result.imported", { count: result.imported.length }), tone: "info" });
    else if (result.refused.length === 0) out.push({ text: t("appearance.fontPack.result.nothing"), tone: "warn" });
    if (result.refused.length > 0) out.push({ text: t("appearance.fontPack.result.refused", { files: result.refused.join(", ") }), tone: "warn" });
    return out;
  };
  const resumable = download?.phase === "failed" && download.received > 0 && download.error !== "mismatch";
  const size = formatSize(FONT_PACK_ARCHIVE.bytes);
  const summary =
    status === "imported" ? t("appearance.fontPack.line.installed", { n: PACK_FONTS.length, size })
    : status === "partial" ? t("appearance.fontPack.line.partial", { installed, total: PACK_FONTS.length, size })
    : t("appearance.fontPack.line.missing", { size });
  const names = PACK_FONTS.map((e) => fontLabel(e.family, locale)).join("、");
  return (
    <div id={settingsAnchorId("fontPack")}>
      <SettingRow
        agents="none"
        source="local"
        label={t("appearance.fontPack")}
        info={t("appearance.fontPackHint", { size, fonts: names })}
        hint={<span data-font-pack-status={status}>{summary}</span>}
        sample={
          <div className="mt-1 space-y-1.5">
            {/* A download started from a font row shows its progress there. */}
            {download && picks === 0 && <DownloadLine download={download} />}
            {lines.length > 0 && (
              <div role="status">
                {lines.map((line, i) => (
                  <Notice key={i} tone={line.tone}>
                    {line.text}
                  </Notice>
                ))}
              </div>
            )}
            <span className="flex flex-wrap gap-3 text-xs">
              <TextLink onClick={() => void run(async () => describe(await importFontPack()))}>{t("appearance.fontPack.import")}</TextLink>
              <TextLink onClick={openFontPackFolder}>{t("appearance.fontPack.openFolder")}</TextLink>
            </span>
          </div>
        }
      >
        <span className="flex items-center gap-1.5">
          {status !== "imported" && (
            <SettingsGroup agents="none" source="local"><Button primary disabled={busy || running || removing} onClick={() => void run(async () => (setLines([]), await downloadFontPack(), []))}>
              {resumable ? t("appearance.fontPack.resume") : t("appearance.fontPack.download")}
            </Button></SettingsGroup>
          )}
          {anyInstalled && (
            // owner 2026-12-05: 删除 hides the pack at once and deletes the files when the 撤销 toast goes (no inverse
            // call: deleted files need the download again). It deletes the families installed at the click.
            <RemoveButton
              title={t("appearance.fontPack.removeAll")}
              label={t("appearance.fontPack.removeShort")}
              disabled={busy || running}
              onRemove={() => {
                const ids = (pack?.families ?? []).filter((f) => f.installed > 0).map((f) => f.id);
                setRemoving(true);
                deferWithUndo(
                  t("undoToast.deleted", { name: t("appearance.fontPack") }),
                  () => run(async () => {
                    try {
                      for (const id of ids) await removeFontPack(id);
                    } finally {
                      setRemoving(false);
                    }
                    return [];
                  }),
                  () => setRemoving(false),
                );
              }}
            />
          )}
        </span>
      </SettingRow>
    </div>
  );
}

/** Under a font row that waits for the pack: the download for `family`, 取消; or why it stopped, 重试. */
export function PackFontProgress({ family, onCancel }: { family: string; onCancel(): void }) {
  const { t, locale } = useI18n();
  const pack = useFontPack();
  const download = pack?.download;
  const name = fontLabel(family, locale);
  if (download?.phase === "failed") {
    return (
      <div role="status" data-font-pack-pick="failed" className="mt-1 space-y-1">
        <Notice tone="warn">{t(`appearance.fontPack.error.${download.error ?? "network"}` as MessageKey)}</Notice>
        <span className="flex gap-1.5">
          <Button primary onClick={() => void downloadFontPack().catch(() => {})}>{t("appearance.fontPack.retry")}</Button>
          <Button onClick={onCancel}>{t("appearance.fontPack.cancel")}</Button>
        </span>
      </div>
    );
  }
  return (
    <div data-font-pack-pick={download?.phase ?? "starting"} className="mt-1">
      <span className="block text-xs text-muted">{t("appearance.fontPack.switchAfter", { name })}</span>
      {download ? <DownloadLine download={download} onCancel={onCancel} /> : <span className="text-xs text-subtle">{t("appearance.fontPack.progress.starting")}</span>}
    </div>
  );
}

/** The running download (bar, bytes, 取消) or why the last one stopped. */
function DownloadLine({ download, onCancel = cancelFontPackDownload }: { download: FontPackDownload; onCancel?(): void }) {
  const { t } = useI18n();
  if (download.phase === "failed") {
    return (
      <div role="status" data-font-pack-download="failed">
        <Notice tone="warn">{t(`appearance.fontPack.error.${download.error ?? "network"}` as MessageKey)}</Notice>
      </div>
    );
  }
  const percent = download.total > 0 ? Math.min(100, Math.round((download.received / download.total) * 100)) : 0;
  const label =
    download.phase === "downloading"
      ? t("appearance.fontPack.progress.downloading", { received: formatSize(download.received), total: formatSize(download.total) })
      : t(`appearance.fontPack.progress.${download.phase}` as MessageKey);
  return (
    <div className="flex items-center gap-2" data-font-pack-download={download.phase}>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-subtle">{label}</span>
        <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-1 block h-1.5 w-full max-w-80 overflow-hidden rounded-full bg-surface-2">
          <span className="block h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${download.phase === "downloading" ? percent : 100}%` }} />
        </span>
      </span>
      {download.phase === "downloading" && <Button onClick={onCancel}>{t("appearance.fontPack.cancel")}</Button>}
    </div>
  );
}
