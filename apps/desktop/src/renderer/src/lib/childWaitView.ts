// React hooks for the child-delegation wait (lib/childWait), kept out of components/*.tsx for Fast Refresh: the
// children's live states from the host-keyed delegation store, in the shown order, and the one-line summary.
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../i18n";
import type { ContinuationWait } from "../../../shared/ipc";
import { childOrder, childStateOf, childWaitOfDetail, childWaitSlice, type ChildRef, type ChildState, type ChildWait } from "./childWait";
import { delegationStatus, type StatusGlyph, type StatusTone } from "./delegations";
import { statusWords } from "./delegationStatusWords";
import { loadDelegationDetail, useDelegations } from "./delegationStore";
import { useAgentNames, useDelegationContext } from "./delegationsView";
import { hostKey } from "./hostKeys";
import { taskTag } from "./tasks";
import { withCode } from "./unknownCode";

export interface ChildWaitItem {
  child: ChildRef;
  state: ChildState;
  /** 「#a1b2c3」. */
  tag: string;
  title: string | null;
  /** The state in words: 已交回, the record's status words (with an unknown code), 读取中, 无法读取（code）. */
  word: string;
  tone: StatusTone;
  glyph: StatusGlyph;
  /** Whether the child is a delegation this app can open. */
  openable: boolean;
}

const ENDED: ReadonlySet<string> = new Set(["answered", "failed", "cancelled", "rejected", "interrupted"]);

/**
 * The children of `wait` on `hostId` with their live states, the ones still holding the wait first. A child the store
 * has no record of is read once (`GET /v2/asks/{id}`); a read that fails shows 无法读取.
 */
export function useChildWaitItems(hostId: string, wait: ChildWait | null): ChildWaitItem[] | null {
  const { t } = useI18n();
  const byKey = useDelegations((s) => s.byKey);
  const details = useDelegations((s) => s.details);
  const nameOf = useAgentNames();
  const ctxOf = useDelegationContext();
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const ids = wait ? wait.children.filter((c) => c.kind === "delegation").map((c) => c.id) : [];
  const idKey = ids.join(",");
  useEffect(() => {
    if (!hostId || !idKey) return;
    let live = true;
    const state = useDelegations.getState();
    for (const id of idKey.split(",")) {
      const key = hostKey(hostId, id);
      if (state.byKey[key] || key in state.details) continue;
      void loadDelegationDetail(hostId, id).then((d) => {
        // A transient failure is not cached by the store: remember it here so the child does not read 读取中 forever.
        if (live && d === null && !(key in useDelegations.getState().details)) setFailed((prev) => new Set(prev).add(key));
      });
    }
    return () => {
      live = false;
    };
  }, [hostId, idKey]);
  return useMemo(() => {
    if (!wait) return null;
    const items = wait.children.map((child, index) => {
      const key = hostKey(hostId, child.id);
      const record = byKey[key];
      const detail = key in details ? details[key] : failed.has(key) ? null : undefined;
      const state = childStateOf(child, record, detail);
      const tag = taskTag(child.id).label;
      const title = record?.title || (detail && typeof detail.title === "string" ? detail.title : null) || null;
      let word: string, tone: StatusTone, glyph: StatusGlyph, ended = false;
      switch (state.kind) {
        case "returned":
          word = t("delegation.childWait.returned"); tone = "green"; glyph = "check";
          break;
        case "record": {
          const status = delegationStatus(state.record, ctxOf(state.record));
          word = statusWords(t, status, state.record.targetName ?? nameOf(state.record.target));
          tone = status.tone; glyph = status.glyph;
          ended = !!state.record.closed || ENDED.has(state.record.execution);
          break;
        }
        case "loading":
          word = t("delegation.childWait.loading"); tone = "muted"; glyph = "hollow";
          break;
        case "unsupported":
          word = withCode(t, t("delegation.childWait.unreadable"), state.raw); tone = "warn"; glyph = "hollow";
          break;
        default:
          word = t("delegation.childWait.unreadable"); tone = "warn"; glyph = "hollow";
      }
      return { item: { child, state, tag, title, word, tone, glyph, openable: child.kind === "delegation" && state.kind !== "unreadable" }, order: childOrder(state, ended), index };
    });
    return items.sort((a, b) => a.order - b.order || a.index - b.index).map((x) => x.item);
  }, [wait, hostId, byKey, details, failed, t, nameOf, ctxOf]);
}

/**
 * The head words: 「等全部 3 个」 / 「等任一（共 3 个）」 / 「等 1 个子委托」, another `until` raw; with several children
 * and some returned, how many: 「等全部 9 个 · 已交回 3 个」.
 */
export function useChildWaitHead(): (wait: ChildWait, items?: readonly ChildWaitItem[] | null) => string {
  const { t } = useI18n();
  return (wait, items) => {
    const n = wait.children.length;
    const head = n === 1 ? t("delegation.childWait.one")
      : wait.until === "all" ? t("delegation.childWait.all", { n })
      : wait.until === "any" ? t("delegation.childWait.any", { n })
      : t("delegation.childWait.other", { n, until: wait.until });
    const returned = items?.filter((i) => i.state.kind === "returned").length ?? 0;
    return n > 1 && returned > 0 ? `${head}${t("delegation.childWait.sep")}${t("delegation.childWait.returnedCount", { n: returned })}` : head;
  };
}

/** One line for a hover: 「等全部 5 个 · 已交回 1 个：#a1b2c3 运行中 · #d4e5f6 已交回 · +2」 (null without a wait). */
export function useChildWaitLine(hostId: string, wait: ChildWait | null): string | null {
  const { t } = useI18n();
  const head = useChildWaitHead();
  const items = useChildWaitItems(hostId, wait);
  if (!wait || !items) return null;
  const { named, more } = childWaitSlice(items);
  const parts = named.map((i) => `${i.tag} ${i.word}`);
  if (more) parts.push(t("delegation.childWait.more", { n: more }));
  return t("delegation.childWait.line", { head: head(wait, items), items: parts.join(t("delegation.childWait.sep")) });
}

/**
 * The children a delegation's open yielded wait is bound to, from its full record (`GET /v2/asks/{id}`, read once per
 * revision through the store). Null unless `cont` waits for children.
 */
export function useChildWaitOf(hostId: string, askId: string | null, cont: ContinuationWait | null | undefined): ChildWait | null {
  const key = hostId && askId && cont?.kind === "children" ? hostKey(hostId, askId) : null;
  const detail = useDelegations((s) => (key ? s.details[key] : undefined));
  const revision = useDelegations((s) => (key ? s.byKey[key]?.revision : undefined));
  useEffect(() => {
    if (key && askId) void loadDelegationDetail(hostId, askId);
  }, [key, hostId, askId, revision]);
  return useMemo(() => (key ? childWaitOfDetail(detail) : null), [key, detail]);
}
