// The remote-close countdown (cutex `client-remote-close`; lib/remoteClose.ts): another device asked
// this desktop to close. Main runs the countdown and quits the app when it ends (also when this
// dialog never shows); 取消 keeps the app, 立即关闭 quits now. cutex and its agents keep running.
import { useI18n } from "../i18n";
import { Icon } from "@cutex-desktop/ui-icons";
import { answerRemoteClose, useRemoteCloseCountdown } from "../lib/remoteClose";
import { useNow } from "../lib/time";
import { useHostLook } from "../lib/useHostScope";
import { secondsLeft } from "../../../shared/remoteClose";
import { dialogPanel, dialogScrim } from "../lib/dialogShell";

export function RemoteCloseDialog() {
  const view = useRemoteCloseCountdown();
  const { t } = useI18n();
  const now = useNow(!!view);
  const host = useHostLook(view?.hostId)?.view.label ?? view?.hostId ?? "";
  if (!view) return null;
  const device = view.deviceName ?? host;
  const button = "rounded-md px-3 py-1 text-sm disabled:opacity-50";
  return (
    <div {...dialogScrim({ layer: 152 })} data-testid="remote-close-dialog">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="remote-close-title"
        className={dialogPanel({ width: null, className: "w-[28rem] p-4" })}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !view.closing) answerRemoteClose("cancel");
        }}
      >
        <div id="remote-close-title" className="mb-2 flex items-center gap-2 text-sm font-medium">
          <Icon name="power" size="md" className="shrink-0 text-warn" />
          <span className="min-w-0 break-words">
            {view.closing ? t("remoteClose.closing") : t("remoteClose.countdown", { device, n: secondsLeft(view.deadline, now) })}
          </span>
        </div>
        <div className="text-xs text-muted">{t("remoteClose.countdownHint")}</div>
        {view.deviceName && host && <div className="mt-1 text-xs text-subtle">{t("remoteClose.via", { host })}</div>}
        <div className="mt-4 flex justify-end gap-2">
          <button autoFocus disabled={view.closing} onClick={() => answerRemoteClose("cancel")} className={`${button} text-muted hover:bg-surface-2`}>
            {t("remoteClose.cancel")}
          </button>
          <button disabled={view.closing} onClick={() => answerRemoteClose("now")} className={`${button} bg-danger-solid text-white`}>
            {t("remoteClose.closeNow")}
          </button>
        </div>
      </div>
    </div>
  );
}
