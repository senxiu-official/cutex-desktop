import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { PANE_NOTICE_ACTION, PaneNotice } from "../../components/PaneNotices";
import { browserErrorText } from "../../lib/browserErrorText";
import { ownerNoticeHost, type BrowserOwnerNotice as Notice } from "./ownerNotices";

interface Props {
  notice: Notice;
  /** Redeems main's one-use item for exactly this notice (main keeps the target and decides again). */
  open(): Promise<void>;
  disabled: boolean;
  /** × was pressed (the pane's notice stack stops counting it). */
  onDismiss?(): void;
}

/**
 * Something main stopped in this tab that the owner may still allow (ownerNotices.ts): one line with the one action.
 * × hides it here only — mount it keyed by the notice id, so the next one shows again.
 */
export function BrowserOwnerNotice({ notice, open, disabled, onDismiss }: Props) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const active = useRef(true), busy = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  if (hidden) return null;
  async function run() {
    if (disabled || busy.current) return;
    busy.current = true; setPending(true); setFailure(null);
    try { await open(); } catch (reason) { if (active.current) setFailure(reason ?? "internal_error"); }
    finally { busy.current = false; if (active.current) setPending(false); }
  }
  const host = ownerNoticeHost(notice.url);
  // 「显示这个标签」(owner 2026-12-02): detail is the agent's name.
  const agent = notice.kind === "show" ? notice.detail || host : "";
  const text = notice.kind === "certificate" ? t("browser.ownerNotice.certificate", { host })
    : notice.kind === "download" ? t("browser.ownerNotice.download", { file: notice.detail ?? host })
    : notice.kind === "show" ? t("browser.ownerNotice.show", { agent }) : t("browser.ownerNotice.popup", { host });
  const action = t(notice.kind === "certificate" ? "browser.ownerNotice.certificateOpen" : notice.kind === "download" ? "browser.ownerNotice.downloadOpen"
    : notice.kind === "show" ? "browser.ownerNotice.showOpen" : "browser.ownerNotice.popupOpen");
  const hint = notice.kind === "certificate" ? t("browser.ownerNotice.certificateHint", { url: notice.url, fingerprint: notice.detail ?? "" })
    : notice.kind === "show" ? t("browser.ownerNotice.showHint", { url: notice.url, agent })
    : t(notice.kind === "download" ? "browser.ownerNotice.downloadHint" : "browser.ownerNotice.popupHint", { url: notice.url });
  const icon = notice.kind === "certificate" ? "insecure" : notice.kind === "download" ? "download" : notice.kind === "show" ? "show" : "openExternal";
  return <PaneNotice data-browser-owner-notice={notice.kind} data-browser-owner-notice-id={notice.id} icon={<Icon name={icon} />} tip={notice.url}
    dismissLabel={t("browser.blockedNav.dismiss")} dismissAttrs={{ "data-browser-owner-notice-dismiss": "" }} onDismiss={() => { setHidden(true); onDismiss?.(); }}
    actions={<button type="button" data-browser-owner-notice-open="" disabled={disabled || pending} data-tip={hint}
      className={PANE_NOTICE_ACTION} aria-busy={pending || undefined}
      onClick={() => void run()}>{pending ? t("browser.blockedNav.opening") : action}</button>}
    errorAttrs={{ "data-browser-owner-notice-error": "" }} error={failure !== null && t("browser.actionFailed", { reason: browserErrorText(t, failure) })}>
    <span data-browser-owner-notice-text="">{text}</span>
  </PaneNotice>;
}
