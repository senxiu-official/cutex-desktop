// cutex r331: the running agent's Profile model catalog changed since it started (`runtime.modelCatalog.
// restartRequired`). A line above the composer says the change applies after a restart and offers 重启: idle only
// (cutex refuses a busy agent with runtime_not_idle), no confirmation (a restart loses nothing; owner rule: confirm
// only irreversible actions). Busy: the button stays focusable with its reason as the app tip (ReasonButton; a press
// does nothing); `disabled` only while the restart is on its way.
import { useState } from "react";
import type { SessionResource } from "@cutex-desktop/protocol";
import { useI18n } from "../i18n";
import { useApp } from "../store";
import { restartBlockedBusy, restartChangesProfile, restartForCatalog } from "../lib/modelCatalogRestart";
import { Button } from "./settings/Form";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");

export function CatalogRestartNote({ hostId, session }: { hostId: string; session: SessionResource }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const working = restartBlockedBusy(session);
  const otherProfile = restartChangesProfile(session);
  const restart = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const outcome = await restartForCatalog(useApp.getState().sessionAction, session.cutexSessionId, session.runtime.runtimeGeneration, hostId);
      if (outcome.kind === "notIdle") setProblem(t("catalogRestart.notIdle"));
      else if (outcome.kind === "closing") setProblem(t("catalogRestart.closing"));
      else if (outcome.kind === "unexpected") setProblem(t("catalogRestart.unexpected", { status: outcome.status }));
    } catch (e) {
      setProblem(t("catalogRestart.failed", { error: errorText(e) }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-catalog-restart="" className="side-col px-6 pb-1 text-xs">
      <p className="text-warn">
        {t("catalogRestart.title")}
        <span className="ml-2 inline-flex">
          <Button onClick={() => void restart()} disabled={busy} reason={working && !busy ? t("catalogRestart.busy") : null} data-catalog-restart-busy={working ? "" : undefined}>
            {busy ? t("catalogRestart.restarting") : t("catalogRestart.restart")}
          </Button>
        </span>
      </p>
      {otherProfile && <p className="mt-0.5 text-subtle" data-catalog-restart-profile="">{t("catalogRestart.otherProfile", { profile: otherProfile })}</p>}
      {problem && <p role="alert" className="mt-0.5 text-danger" data-catalog-restart-problem="">{problem}</p>}
    </div>
  );
}
