// Settings → 关于 → 显卡加速 (shared/gpuStatus.ts, lib/gpuStatus): on / off / still reading, the hint the evidence
// supports, and the raw reason codes as Chromium / Electron / the driver files give them (unknown ones too).
import { useI18n } from "../../i18n";
import { gpuHintText, useGpuStatus } from "../../lib/gpuStatus";
import { bridge } from "../../bridge";
import { SettingRow } from "./Form";

export function GpuStatusRow() {
  const { t } = useI18n();
  const view = useGpuStatus((s) => s.view);
  if (!view && !bridge.gpuStatus) return null;
  const settled = !!view?.settled;
  const off = settled && !!view?.degraded;
  const hint = off ? gpuHintText(view!) : settled ? t("gpu.onHint") : null;
  const reasons = settled ? view!.reasons : [];
  const detail = hint || reasons.length > 0 ? (
    <>
      {hint && <span className={off ? "block text-warn-text" : "block"}>{hint}</span>}
      {reasons.length > 0 && (
        <span className="mt-0.5 block font-mono text-xs text-muted select-text" title={t("gpu.reasons")} data-gpu-reasons="">
          {reasons.map((r) => (
            <span key={r} className="block">{r}</span>
          ))}
        </span>
      )}
    </>
  ) : undefined;
  return (
    <SettingRow readOnly agents="none" source="local" label={t("gpu.label")} hint={detail}>
      <span className={off ? "text-sm font-medium text-warn-text" : "text-sm text-muted"} data-gpu-status={!settled ? "pending" : off ? "off" : "on"}>
        {t(!settled ? "gpu.pending" : off ? "gpu.off" : "gpu.on")}
      </span>
    </SettingRow>
  );
}
