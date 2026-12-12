// 「等全部 3 个」 and the children under it (owner-approved 2026-12-11, lib/childWait): which child delegations a
// yielded wait is bound to and each one's live state, the ones still holding it first; a child's tag opens it.
// Four are named, then 「+N」 shows the rest in place. A returned child reads 已交回 (cutex wakes on return, not acceptance).
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { childWaitSlice, type ChildWait } from "../lib/childWait";
import { useChildWaitHead, useChildWaitItems } from "../lib/childWaitView";
import { openDelegationDetail } from "../lib/delegationOpen";
import { DelegationGlyph } from "./DelegationParts";

export function DelegationWaitingOn({ hostId, wait, onOpen, className = "" }: { hostId: string; wait: ChildWait; onOpen?: (askId: string) => void; className?: string }) {
  const { t } = useI18n();
  const head = useChildWaitHead();
  const items = useChildWaitItems(hostId, wait) ?? [];
  const [all, setAll] = useState(false);
  const { named, more } = all ? { named: items, more: 0 } : childWaitSlice(items);
  const open = onOpen ?? ((askId: string) => openDelegationDetail(hostId, askId));
  return (
    <section className={`text-xs ${className}`} aria-label={t("delegation.childWait.label")} data-delegation-waiting-on="" data-until={wait.until}>
      <p className="flex items-center gap-1.5 text-muted">
        <Icon name="waiting" size="xs" className="shrink-0 text-subtle" />
        <span data-child-wait-head="">{head(wait, items)}</span>
      </p>
      <ul className="mt-0.5 flex flex-col gap-0.5 pl-[18px]">
        {named.map((i) => (
          <li key={i.child.id} className="flex min-w-0 items-center gap-1.5" data-child-wait={i.child.id} data-child-state={i.state.kind}>
            <DelegationGlyph glyph={i.glyph} tone={i.tone} />
            {i.openable ? (
              <button type="button" className="shrink-0 font-medium text-accent tabular-nums hover:underline" title={`${t("delegation.childWait.open")}\n${i.child.id}`} onClick={() => open(i.child.id)} data-child-wait-open="">
                {i.tag}
              </button>
            ) : (
              <span className="shrink-0 text-subtle tabular-nums" title={i.child.id}>{i.tag}</span>
            )}
            <span className="min-w-0 flex-1 truncate text-muted" title={i.title ?? undefined}>{i.title ?? ""}</span>
            <span className={`shrink-0 ${i.tone === "danger" ? "text-danger" : i.tone === "warn" ? "text-warn" : "text-muted"}`} data-child-wait-word="">{i.word}</span>
          </li>
        ))}
        {more > 0 && (
          <li>
            <button type="button" className="text-subtle tabular-nums hover:text-foreground" title={t("delegation.childWait.moreTitle", { n: more })} onClick={() => setAll(true)} data-child-wait-more="">
              {t("delegation.childWait.more", { n: more })}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}
