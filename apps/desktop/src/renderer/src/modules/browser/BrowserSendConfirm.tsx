// 发送、提交前问我 (r308 §B4): the card in the tab whose agent action main holds — 「小爱 想在『工作邮箱』里点击『发送』」,
// the target's crop when main has one, 允许这一次 / 拒绝. Allowing takes the owner's own click on this window (main checks
// the native gesture, owner_gesture_required otherwise); refusing needs none. Main expires and ends it.
import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { btn } from "../../components/Button";
import { InfoTip } from "../../components/settings/Form";
import { browserErrorKey } from "./browserState";
import { answerSendConfirm, sendConfirmCrop, type SendConfirmEntry } from "./sendConfirms";
import { BrowserSendDialog } from "./BrowserSendDialog";

function ApprovalFiles({ files }: { files: string[] }) {
  const { t } = useI18n();
  // Only display names are available. Count within each name in the order shown.
  const totals = new Map<string, number>();
  for (const name of files) totals.set(name, (totals.get(name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return (
    <ol className="max-h-24 list-decimal space-y-1 overflow-auto break-all ps-6">
      {files.map((name, index) => {
        const total = totals.get(name)!;
        const n = (seen.get(name) ?? 0) + 1;
        seen.set(name, n);
        return (
          <li key={index}>
            {total > 1 && (
              <span className="me-1.5 inline-block whitespace-nowrap rounded border border-border bg-surface px-1 font-medium tabular-nums">
                {t("browser.send.sameName", { n, total })}
              </span>
            )}
            <bdi>{name}</bdi>
          </li>
        );
      })}
    </ol>
  );
}

export function BrowserSendConfirm({ entry }: { entry: SendConfirmEntry }) {
  const { t } = useI18n();
  const [crop, setCrop] = useState<string | null>(null);
  const [pending, setPending] = useState<"allow" | "deny" | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    let on = true;
    setCrop(null);
    if (entry.action !== "setFiles") void sendConfirmCrop(entry.hostId, entry.confirmId).then((url) => { if (on) setCrop(url); });
    return () => { on = false; };
  }, [entry.hostId, entry.confirmId, entry.action]);
  const answer = async (allow: boolean) => {
    if (pending) return;
    setPending(allow ? "allow" : "deny"); setFailure(null);
    try { await answerSendConfirm(entry, allow); }
    catch (reason) { if (live.current) setFailure(reason ?? "internal_error"); }
    finally { if (live.current) setPending(null); }
  };
  const what = entry.action === "press" ? entry.key === "Space" ? `${t("browser.send.key.space")} · ${entry.label}` : entry.key || entry.label : entry.label;
  const action = t(entry.action === "press" ? "browser.send.press" : entry.action === "dblclick" ? "browser.send.dblclick" : "browser.send.click");
  const title = entry.action === "setFiles"
    ? t(entry.files?.length === 1 ? "browser.send.file" : "browser.send.files", { agent: entry.agentName, identity: entry.identityName, site: entry.site ?? "", count: entry.files?.length ?? 0 })
    : t("browser.send.title", { agent: entry.agentName, identity: entry.identityName, action, label: what });
  return (
    <div role="alertdialog" aria-label={title} data-browser-send-confirm={entry.confirmId}
      className="flex shrink-0 flex-col gap-1.5 border-b border-warn/40 bg-warn/10 px-3 py-2 text-xs text-foreground">
      <div className="flex min-w-0 items-start gap-2">
        <Icon name="send" className="mt-0.5 shrink-0 text-warn-text" />
        <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]" data-browser-send-confirm-text="">{title}<InfoTip>{t("browser.send.info")}</InfoTip></span>
      </div>
      {entry.files && <ApprovalFiles files={entry.files} />}
      {entry.dialog && <BrowserSendDialog dialog={entry.dialog} />}
      {crop && <img src={crop} alt="" data-browser-send-confirm-crop="" className="max-h-24 max-w-full self-start rounded border border-border object-contain" />}
      <div className="flex items-center justify-end gap-2">
        <button type="button" data-browser-send-deny="" disabled={!!pending} onClick={() => void answer(false)} className={btn({ size: "sm" })}>{t("browser.send.deny")}</button>
        <button type="button" data-browser-send-allow="" disabled={!!pending} onClick={() => void answer(true)} className={btn({ variant: "primary", size: "sm" })}>{t("browser.send.allow")}</button>
      </div>
      {failure !== null && <p role="alert" className="text-danger-text [overflow-wrap:anywhere]" data-browser-send-confirm-error="">{String((failure as Error)?.message ?? failure).includes("owner_gesture_required") ? t("browser.send.gesture") : t("browser.actionFailed", { reason: t(browserErrorKey(failure)) })}</p>}
    </div>
  );
}
