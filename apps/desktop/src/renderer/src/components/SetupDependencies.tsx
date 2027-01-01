import { Icon } from "@cutex-desktop/ui-icons";
import { isOperationRunning } from "../../../shared/components";
import type { SetupChoice, SetupDependency } from "../../../shared/runtimeSetup";
import { api } from "../bridge";
import { btn } from "./Button";
import { useI18n } from "../i18n";
import { EMPTY_SETUP, runtimeSetupAction, useRuntimeSetupStore } from "../lib/runtimeSetupStore";
import { knownOr } from "../lib/unknownCode";

/** An external program: official page → install on this host → 重新检测 (cutex detects; nothing is downloaded here). */
export function SetupDependencies({ hostId, component, dependencies, platform, choices }: { hostId: string; component: string; dependencies: readonly SetupDependency[]; platform: string | null; choices: readonly SetupChoice[] }) {
  const { t } = useI18n();
  const entry = useRuntimeSetupStore((s) => s.byHost[hostId] ?? EMPTY_SETUP);
  const detecting = entry.pending?.action === "detect" || (entry.setup?.operation?.action === "detect" && isOperationRunning(entry.setup.operation));
  const link = dependencies.find((d) => d.instructionsUrl)?.instructionsUrl ?? null;
  // 重新检测 ran and some program is still not found: say so (else the rows look the same as before).
  const missing = entry.detected[component] && !detecting ? dependencies.filter((d) => d.status !== "ready").map((d) => d.id) : [];
  return (
    <div className="space-y-1.5 text-meta" data-start-setup-external={component}>
      <p className="text-muted">{t("start.setup.external.what")}</p>
      <ul className="space-y-0.5">
        {dependencies.map((d) => (
          <li key={d.id} className="flex items-center gap-2" data-start-setup-dep={d.id} data-dep-status={d.status}>
            <Icon name={d.status === "ready" ? "ok" : "warning"} size="xs" className={d.status === "ready" ? "text-ok" : "text-warn-text"} />
            <span className="font-mono">{d.id}</span>
            <span className="text-subtle">{knownOr(t, "start.setup.dep", d.status, "start.setup.dep.other")}</span>
            {d.reasonCode && <span className="font-mono text-caption text-subtle">{t("start.setup.code", { code: d.reasonCode })}</span>}
          </li>
        ))}
      </ul>
      <ol className="list-decimal space-y-1 pl-5 text-muted">
        <li>
          {link ? (
            <button type="button" className={`${btn({ size: "sm" })} align-middle`} onClick={() => void api.openExternal(link)} data-start-setup-guide="">
              <Icon name="openExternal" size="xs" />
              {t("start.setup.external.step1")}
            </button>
          ) : (
            <>{t("start.setup.external.step1")} · <span className="text-subtle">{t("start.setup.external.noLink")}</span></>
          )}
        </li>
        <li>{platform ? t("start.setup.external.step2", { platform }) : t("start.setup.external.step2NoPlatform")}</li>
        <li>
          {t("start.setup.external.step3")}{" "}
          <button type="button" className={`${btn({ size: "sm" })} align-middle`} disabled={detecting} data-start-setup-detect="" onClick={() => void runtimeSetupAction(hostId, "detect", { name: component }, choices)}>
            {detecting && <Icon name="loading" size="xs" className="animate-spin" />}
            {t(detecting ? "start.setup.external.detecting" : "start.setup.external.detect")}
          </button>
        </li>
      </ol>
      {missing.length > 0 && <p className="text-warn-text" role="status" data-start-setup-still-missing="">{t("start.setup.external.stillMissing", { list: missing.join(", ") })}</p>}
    </div>
  );
}
