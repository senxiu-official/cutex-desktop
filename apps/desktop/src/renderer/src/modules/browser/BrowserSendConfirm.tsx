// 发送、提交前问我 (r308 §B4): the card in the tab whose agent action main holds — 「小爱 想在『工作邮箱』里点击『发送』」,
// the target's crop when main has one, 允许这一次 / 拒绝. Allowing takes the owner's own click on this window (main checks
// the native gesture, owner_gesture_required otherwise); refusing needs none. Main expires and ends it.
import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { useI18n } from "../../i18n";
import { btn } from "../../components/Button";
import { InfoTip } from "../../components/settings/Form";
import { browserErrorKey } from "./browserState";
import { answerSendConfirm, sendConfirmCrop, type SendConfirmEntry } from "./sendConfirms";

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
    void sendConfirmCrop(entry.hostId, entry.confirmId).then((url) => { if (on) setCrop(url); });
    return () => { on = false; };
  }, [entry.hostId, entry.confirmId]);
  const answer = async (allow: boolean) => {
    if (pending) return;
    setPending(allow ? "allow" : "deny"); setFailure(null);
    try { await answerSendConfirm(entry, allow); }
    catch (reason) { if (live.current) setFailure(reason ?? "internal_error"); }
    finally { if (live.current) setPending(null); }
  };
  const what = entry.action === "press" ? entry.key || entry.label : entry.label;
  const title = t("browser.send.title", { agent: entry.agentName, identity: entry.identityName, action: t(entry.action === "press" ? "browser.send.press" : "browser.send.click"), label: what });
  return (
    <div role="alertdialog" aria-label={title} data-browser-send-confirm={entry.confirmId}
      className="flex shrink-0 flex-col gap-1.5 border-b border-warn/40 bg-warn/10 px-3 py-2 text-xs text-foreground">
      <div className="flex min-w-0 items-start gap-2">
        <Send size={13} aria-hidden="true" className="mt-0.5 shrink-0 text-warn" />
        <span className="min-w-0 flex-1 font-medium" data-browser-send-confirm-text="">{title}<InfoTip>{t("browser.send.info")}</InfoTip></span>
      </div>
      {crop && <img src={crop} alt="" data-browser-send-confirm-crop="" className="max-h-24 max-w-full self-start rounded border border-border object-contain" />}
      <div className="flex items-center justify-end gap-2">
        <button type="button" data-browser-send-deny="" disabled={!!pending} onClick={() => void answer(false)}
          className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-hover disabled:opacity-40">{t("browser.send.deny")}</button>
        <button type="button" data-browser-send-allow="" disabled={!!pending} onClick={() => void answer(true)} className={btn({ variant: "primary", size: "sm" })}>{t("browser.send.allow")}</button>
      </div>
      {failure !== null && <p role="alert" className="text-danger" data-browser-send-confirm-error="">{String((failure as Error)?.message ?? failure).includes("owner_gesture_required") ? t("browser.send.gesture") : t("browser.actionFailed", { reason: t(browserErrorKey(failure)) })}</p>}
    </div>
  );
}
