// 要你定 · 发送 N 条回答 (owner 2026-12-18): under the decision pins of the 要处理 list when more than one can be answered.
// It says how many are chosen, offers 全部按推荐 while some pin with options has no choice, and sends the chosen answers
// one by one (./answerDrafts sendAll); afterwards one line says how it went — a refused pin keeps its choice and says why
// under it. Sticks to the bottom of the scrolling list, so it stays in reach while choosing.
import { useI18n } from "../../../i18n";
import { btn } from "../../../components/Button";
import { ReasonButton } from "../../../components/ReasonButton";
import { draftKey, draftOf, ignoreRepeat, lockedOf, ready, recommendAll, sendAll, useAnswerDrafts, type Answerable } from "./answerDrafts";

/**
 * `scope`: which list this is (PinBoard: the agent it is limited to, or all); a batch's progress and result show in its own.
 * `known`: the draft keys of every answerable pin of that list, also those a filter hides — a result counts its
 * refusals over these (default: the rows).
 */
export function BatchAnswerBar({ rows, scope = "", known }: { rows: readonly Answerable[]; scope?: string; known?: readonly string[] }) {
  const { t } = useI18n();
  const s = useAnswerDrafts();
  const free = rows.filter(({ hostId, pin }) => !lockedOf(s, hostId, pin.pinId));
  const chosen = free.filter(({ hostId, pin }) => ready(draftOf(s, hostId, pin))).length;
  const recommendable = free.some(({ hostId, pin }) => !!pin.options?.length && draftOf(s, hostId, pin).choice === null && !draftOf(s, hostId, pin).stale);
  // Only this list's batch (review P3-7): another list's progress or result is not shown here; its refusals count where
  // those pins still show. Batches go one at a time: while another list sends, 发送 says it waits.
  const keys = new Set(known ?? rows.map((r) => draftKey(r.hostId, r.pin.pinId)));
  const b = s.batch && s.batch.scope === scope ? s.batch : null;
  const elsewhere = !!s.batch?.running && !b;
  const running = !!b?.running;
  const failed = b ? b.failed.filter((k) => keys.has(k)).length : 0;
  // A new round of choices (pins other than this batch's refusals) shows its count instead of the last result.
  const fresh = free.filter(({ hostId, pin }) => ready(draftOf(s, hostId, pin)) && !b?.failed.includes(draftKey(hostId, pin.pinId))).length;
  const status = b?.running ? t("bookmarks.memo.batch.sending", { done: b.done, total: b.total })
    : b && !fresh ? (failed ? t("bookmarks.memo.batch.partly", { sent: b.sent, failed }) : t("bookmarks.memo.batch.sent", { n: b.sent }))
    : chosen ? t("bookmarks.memo.batch.chosen", { n: chosen, total: rows.length })
    : t("bookmarks.memo.batch.hint");
  return (
    <div className="sticky -bottom-1 z-[1] -mx-1 mt-1 flex min-w-0 flex-wrap items-center gap-1.5 bg-float px-3 py-2" data-owner-pin-batch="">
      <span className={`min-w-0 flex-1 text-caption/[inherit] ${failed && !running && !fresh ? "text-danger-text" : "text-subtle"}`} role="status" data-owner-pin-batch-status="">{status}</span>
      {recommendable && (
        <button type="button" className={btn({ size: "sm", variant: "ghost" })} disabled={running || elsewhere} data-tip={t("bookmarks.memo.batch.recommendTip")}
          onClick={() => recommendAll(rows)} data-owner-pin-recommend="">{t("bookmarks.memo.batch.recommend")}</button>
      )}
      <ReasonButton reason={running ? null : elsewhere ? t("bookmarks.memo.batch.busyElsewhere") : chosen ? null : t("bookmarks.memo.batch.pickFirst")} disabled={running}
        className={btn({ size: "sm", variant: "primary" })} onClick={() => void sendAll(rows, scope)} onKeyDown={ignoreRepeat} data-owner-pin-send-all="">
        {t("bookmarks.memo.batch.send", { n: chosen })}
      </ReasonButton>
    </div>
  );
}
