// r308 发送记录 (contract §B4 sendAudit): non-GET requests an owner-identity page sent within 2 s after an agent's
// action that main did not hold — what 「发送、提交前问我」 could not recognise. Read-only, per the Settings page's host,
// only where browser-identities-v1 is negotiated. Main keeps the list (no body or query, ever).
import { useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { bridge } from "../../bridge";
import { useI18n } from "../../i18n";
import { Button, EmptyState, ListRow, Loading, Section, SettingsGroup } from "../../components/settings/Form";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetHostId } from "../../lib/targetHost";
import { useBrowserIdentitiesV1 } from "../../lib/browserIdentitiesV1";
import type { BrowserSendAuditView } from "../../../../shared/browser";
import { browserErrorText } from "../../lib/browserErrorText";

const SHOWN = 30;

/** Dev preview only (browser mock `?browserIdentities`): the mock's rows while the preview has no browser bridge. */
const previewRows = (): BrowserSendAuditView[] | undefined =>
  import.meta.env.DEV && !bridge.browser && typeof window !== "undefined" ? (window as { __cutexPreviewBrowserSendAudit?: BrowserSendAuditView[] }).__cutexPreviewBrowserSendAudit : undefined;

/** The host's sendAudit, absent on an older main (or a bridge without hosts). */
function auditApi(hostId: string): (() => Promise<BrowserSendAuditView[]>) | null {
  const preview = previewRows();
  if (preview) return () => Promise.resolve(preview);
  const browser = bridge.browser;
  if (typeof browser?.forHost !== "function") return null;
  const api = browser.forHost(hostId) as { sendAudit?: () => Promise<BrowserSendAuditView[]> } | undefined;
  return typeof api?.sendAudit === "function" ? () => api.sendAudit!() : null;
}

export function BrowserSendAuditSection() {
  const { t, locale } = useI18n();
  const hostId = useTargetHostId();
  const v1 = useBrowserIdentitiesV1(hostId);
  const [rows, setRows] = useState<BrowserSendAuditView[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(null);
    const read = v1 ? auditApi(hostId)?.() ?? null : null;
    if (!read) { setRows(null); return; }
    void read.then((list) => { if (live) setRows([...list].sort((a, b) => b.at.localeCompare(a.at))); },
      (e) => { if (live) { setRows(null); setFailed(t("browser.sendAudit.loadFailed", { reason: browserErrorText(t, e) })); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t only words the failure
  }, [hostId, v1, tick]);
  if (!v1 || !auditApi(hostId)) return null;
  const when = (at: string) => {
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? at : d.toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  return (
    <Section id={settingsAnchorId("browser-send-audit")} title={t("browser.sendAudit.title")} info={t("browser.sendAudit.info")}
      actions={<Button onClick={() => setTick((n) => n + 1)} title={t("browser.sendAudit.refresh")}><Icon name="refresh" size="xs" /> {t("browser.sendAudit.refresh")}</Button>}>
      <SettingsGroup agents="now" source="host"><div data-browser-send-audit={rows?.length ?? ""}>
        {failed ? null : !rows ? <Loading rows={1} /> : !rows.length ? <EmptyState>{t("browser.sendAudit.empty")}</EmptyState> : rows.slice(0, SHOWN).map((r, i) => (
          <ListRow key={`${r.at}-${i}`}
            title={<span className="flex min-w-0 items-center gap-1.5"><span className="truncate">{t("browser.label.owner", { agent: r.agentName, identity: r.identityName })}</span></span>}
            detail={<span className="flex min-w-0 gap-1.5"><span className="shrink-0 font-mono text-caption">{r.method}</span><span className="truncate" title={`${r.origin}${r.path}`}>{r.origin}{r.path}</span></span>}
            actions={<span className="shrink-0 text-caption text-subtle tabular-nums">{when(r.at)}</span>} />
        ))}
        {rows && rows.length > SHOWN && <p className="py-1 text-caption text-subtle">{t("browser.sendAudit.more", { n: rows.length - SHOWN })}</p>}
        {failed && <p role="alert" className="pb-2 text-xs text-danger">{failed}</p>}
      </div></SettingsGroup>
    </Section>
  );
}
