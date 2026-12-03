// Under an owner message that shared access (mention grants v1): 「已共享」 and each chip's level; a record opens the same
// entry in Settings → 协作 → 共享的访问. Shown only on a host with `mention-grants-v1`. The composer's own record of a
// send shows at once; otherwise the host's durable receipt is read once for a message that cites agents / artifacts.
import { useEffect } from "react";
import { Share2 } from "lucide-react";
import { useI18n } from "../i18n";
import { useApp } from "../store";
import { readReceipt, useMentionGrants } from "../lib/mentionGrantStore";
import { LEVEL_KEY } from "../lib/mentionGrantMenu";
import { GRANTS_PAGE, grantAnchor } from "../lib/mentionGrantNav";
import { grantResourceKey } from "@cutex-desktop/cutex-client/mentions";

const CITES = /cutex:(?:agent|artifact)\//;

export function MentionGrantLine({ hostId, messageId, text }: { hostId: string; messageId: string | null; text: string }) {
  const { t } = useI18n();
  const id = messageId ? `${hostId}\n${messageId}` : null;
  const sent = useMentionGrants(s => (id ? s.sent[id] : undefined));
  const records = useMentionGrants(s => s.grants);
  useEffect(() => { if (messageId && !sent && CITES.test(text)) void readReceipt(hostId, messageId); }, [hostId, messageId, sent, text]);
  if (!sent || !sent.items.length) return null;
  const failed = sent.receipt?.state === "failed";
  const pending = sent.receipt?.state === "pending";
  // The host's record of each item (by resource), when read: its state and where Settings shows it.
  const recordOf = (key: string) => sent.receipt?.grantIds.map(g => records[`${hostId}\n${g}`]).find(g => g && grantResourceKey(g.resource) === key) ?? null;
  return <div className="flex max-w-[75%] flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 text-caption text-muted" data-mention-grant-line={sent.receipt?.state ?? "sent"}>
    <Share2 size={12} className="shrink-0" aria-hidden />
    <span>{failed ? t("mention-grants.timeline.failed") : pending ? t("mention-grants.timeline.pending") : t("mention-grants.timeline.granted")}</span>
    {sent.items.map(item => {
      const record = recordOf(item.key);
      const state = record?.state === "revoked" ? t("mention-grants.timeline.revoked") : record?.state === "expired" ? t("mention-grants.timeline.expired") : null;
      const label = t("mention-grants.timeline.item", { name: item.label, level: t(LEVEL_KEY[item.level]) }) + (state ? ` · ${state}` : "");
      return record
        ? <button key={item.key} type="button" title={t("mention-grants.timeline.open")} data-grant-record={record.grantId}
          onClick={() => useApp.getState().openSettings(GRANTS_PAGE, { anchor: grantAnchor(record.grantId) })}
          className={`rounded px-1 hover:bg-surface-2 hover:text-foreground ${state ? "line-through decoration-subtle" : ""}`}>{label}</button>
        : <span key={item.key} className="px-1">{label}</span>;
    })}
  </div>;
}
