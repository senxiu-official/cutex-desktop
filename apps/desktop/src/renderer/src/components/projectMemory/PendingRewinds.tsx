// 项目 › 记忆 › 待处理的回退 (cutex memory-revert-v1 contract v4; owner 2026-12-16): Claude file rewinds whose project
// memory cutex snapshotted but could not confirm restored. Each file shows its snapshot text on demand (the saved
// version's `after`, read through the detail route; never put in a receipt) and opens the memory to change it back.
//
// A rewind whose outcome is unknown keeps managed memory writes blocked (result null). It says whose it is, since when and
// why (unknown codes raw); with memory-rewind-release-v1 the owner can 解除保护, confirmed in place (owner 2026-12-16: no
// centre dialog): Claude has stopped writing, managed writes resume, snapshots are not restored — check each memory by
// hand. Disabled, with the reason on hover, while cutex says the original process runs (writerStopped false) or can't
// tell for a recorded executor (null). A held rewind with no executor record (memory_rewind_missing_executor, null)
// can't be verified at all: the in-place confirmation adds a box the owner ticks to acknowledge that, and the release
// it sends says so (acknowledgeUnverifiedWriter); its receipt (writerVerified false) is marked 未核实.
// A release says what it released: this item, whether its writer was verified, and which snapshots (if any) to check.
// Whether project memory can be written again is said only from a reread that worked (other held items may remain); a
// failed reread keeps the last list and offers 重新读取. Shown only when cutex lists some; owner only (the page shows it
// where 改动记录 shows).
import { useEffect, useId, useRef, useState } from "react";
import { isUnverifiedLegacyRewind, pendingRewindsOf, type MemoryRewindRelease, type PendingRewind } from "../../../../shared/memoryRevert";
import { Button, btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { InfoTip, Loading } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { useI18n, type MessageKey } from "../../i18n";
import { formatElapsed } from "../../lib/agentAttention";
import { memoryErrorText } from "../../lib/memoryRevertText";
import { memoryReadEpoch, useForgotten, useMemoryHold, useNameOf } from "../../lib/memoryRevertModel";
import { formatAt } from "../../lib/time";
import { errorCode } from "../../lib/transientError";
import { hostApi } from "../../store";
import { openProject } from "../../lib/projectOpen";

function Snapshot({ hostId, projectId, versionId, file }: { hostId: string; projectId: string; versionId: string; file: string }) {
  const { t } = useI18n();
  const [text, setText] = useState<{ after: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Forgetting the memory redacts its snapshots too: the text goes, and a read on its way is dropped (its read
  // generation); 已永久忘记 only when cutex confirmed it, hidden while the forget is not settled.
  const [forgotten, setForgotten] = useState(false);
  const hold = useMemoryHold(hostId, projectId, file);
  useForgotten(hostId, projectId, (f, change) => { if (f === file && change !== "changed") { setText(null); setForgotten(change === "forgotten"); } });
  useEffect(() => {
    if (hold.hidden || forgotten) return;
    let live = true;
    const m = { hostId, projectId, file };
    const started = memoryReadEpoch(m);
    const current = () => live && started === memoryReadEpoch(m);
    hostApi(hostId).projectMemoryVersion(projectId, versionId).then(
      (d) => { if (current()) setText({ after: d.after }); },
      (e: unknown) => { if (current()) setError(memoryErrorText(t, errorCode(e)) ?? (e instanceof Error ? e.message : String(e))); },
    );
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `t` only words errors
  }, [hostId, projectId, versionId, file, hold.epoch, hold.hidden, forgotten]);
  if (forgotten) return <p className="text-xs text-subtle" data-pending-rewind-forgotten="">{t("memoryRevert.forgottenHere")}</p>;
  if (hold.hidden) return <p className="text-xs text-warn-text" data-pending-rewind-hidden="">{t("memoryRevert.hiddenPending")}</p>;
  if (error) return <p role="alert" className="text-xs text-danger break-words" data-pending-rewind-error="">{error}</p>;
  if (!text) return <Loading rows={1} />;
  if (text.after === null) return <p className="text-xs text-subtle" data-pending-rewind-absent="">{t("memoryRevert.pending.absent")}</p>;
  return <pre className="selectable max-h-64 overflow-auto rounded-md bg-surface px-2 py-1.5 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]" data-pending-rewind-text="">{text.after}</pre>;
}

/** cutex's recovery result in a word: its `status` code when it has one (unknown codes shown raw). */
const resultStatus = (result: PendingRewind["result"]) => (result && typeof result.status === "string" ? result.status : null);
/** Held-rewind reasons the UI words; others show their code. */
const HELD_REASONS = ["memory_rewind_outcome_unknown", "memory_rewind_missing_executor", "memory_rewind_busy"] as const;
// Static keys (test/unknownCodeKeys): an unknown reason keeps its code.
const HELD_WHY_KEYS: Record<(typeof HELD_REASONS)[number], MessageKey> = {
  memory_rewind_outcome_unknown: "memoryRevert.release.why.memory_rewind_outcome_unknown",
  memory_rewind_missing_executor: "memoryRevert.release.why.memory_rewind_missing_executor",
  memory_rewind_busy: "memoryRevert.release.why.memory_rewind_busy",
};

/** Why a held rewind is held, in words (no code: the outcome is unknown, cutex's default). */
function heldReason(t: (k: MessageKey, v?: Record<string, string | number>) => string, reason: string | undefined): string {
  if (!reason) return t("memoryRevert.release.why.memory_rewind_outcome_unknown");
  return Object.prototype.hasOwnProperty.call(HELD_WHY_KEYS, reason) ? t(HELD_WHY_KEYS[reason as keyof typeof HELD_WHY_KEYS]) : t("memoryRevert.release.why.unknown", { code: reason });
}

/** 解除保护, asked in place: 取消 has the focus (Enter alone never releases), Esc backs out. */
type Released = Extract<MemoryRewindRelease, { ok: true }>["result"];

function ReleaseControl({ hostId, projectId, rewind, onReleased }: { hostId: string; projectId: string; rewind: PendingRewind; onReleased(result: Released): void }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  // No executor record: nothing can verify the writer stopped; the owner acknowledges that before releasing.
  const legacy = isUnverifiedLegacyRewind(rewind);
  const [acked, setAcked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const noteId = useId();
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);
  // cutex said the original Claude process runs, or can't tell for a recorded one: it would refuse (memory_rewind_busy).
  const notStopped = rewind.writerStopped === false ? t("memoryRevert.release.running") : rewind.writerStopped === null && !legacy ? t("memoryRevert.release.unverified") : null;
  const release = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await hostApi(hostId).projectMemoryRewindRelease(projectId, rewind.actionId, legacy && acked);
      if (r.ok) {
        setAsking(false);
        onReleased(r.result);
      } else setError(r.code === "memory_rewind_busy" ? t("memoryRevert.release.busy") : memoryErrorText(t, r.code) ?? r.message);
    } catch (e) {
      setError(memoryErrorText(t, errorCode(e)) ?? (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  };
  return <div className="mt-1 space-y-1" onKeyDown={asking ? (e) => { if (e.key === "Escape") { e.stopPropagation(); setAsking(false); } } : undefined}>
    {asking && <p id={noteId} className="text-xs text-danger-text" data-rewind-release-note="">{t(rewind.files.length ? "memoryRevert.release.confirmNote" : "memoryRevert.release.confirmNoteNoFiles")}</p>}
    {asking && legacy && <label className="flex cursor-pointer items-start gap-1.5 text-xs text-danger-text" data-rewind-release-ack="">
      <input type="checkbox" className="mt-0.5 accent-accent" checked={acked} onChange={(e) => setAcked(e.target.checked)} />
      <span>{t("memoryRevert.release.ackLabel")}</span>
    </label>}
    <div className="flex flex-wrap items-center justify-end gap-2">
      {asking ? <>
        <button ref={keep} type="button" className={btn({ size: "sm", variant: "ghost" })} data-rewind-release-keep="" onClick={() => setAsking(false)}>{t("memoryRevert.cancel")}</button>
        <ReasonButton reason={busy ? t("memoryRevert.busy") : notStopped ?? (legacy && !acked ? t("memoryRevert.release.ackFirst") : null)} className={btn({ size: "sm", variant: "primary", danger: true })} aria-describedby={noteId} data-rewind-release-confirm=""
          onClick={() => void release()}>{t("memoryRevert.release.confirm")}</ReasonButton>
      </> : <ReasonButton reason={notStopped} title={notStopped ? undefined : t("memoryRevert.release.hint")} className={btn({ size: "sm", danger: true })} data-rewind-release=""
        onClick={() => { setError(null); setAcked(false); setAsking(true); }}>{t("memoryRevert.release.action")}</ReasonButton>}
    </div>
    {error && <p role="alert" className="text-xs text-danger break-words" data-rewind-release-error="">{error}</p>}
  </div>;
}

/** Two sentences: Chinese ones run on, others take a space. */
const sentences = (a: string, b: string) => `${a}${/[。！？]$/.test(a) ? "" : " "}${b}`;

/** One release as it is reported: which rewind (by name), what cutex answered, and whether it had snapshots. */
interface ReleaseNotice { actionId: string; name: string; result: Released; snapshots: boolean }

export function PendingRewinds({ hostId, projectId, release = false, reload }: { hostId: string; projectId: string; release?: boolean; reload?: unknown }) {
  const { t } = useI18n();
  const nameOf = useNameOf(hostId);
  const [pending, setPending] = useState<PendingRewind[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [notices, setNotices] = useState<ReleaseNotice[]>([]);
  const [tick, setTick] = useState(0);
  // The read that worked last (its tick), and whether the latest one failed: a failure keeps the last list as it was.
  const [readTick, setReadTick] = useState<number | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  useEffect(() => {
    let live = true;
    // The first page carries them; one version is enough.
    hostApi(hostId).projectMemoryVersions(projectId, { limit: 1 }).then(
      (page) => { if (live) { setPending(pendingRewindsOf((page as { pendingRewinds?: unknown }).pendingRewinds)); setReadTick(tick); setReadFailed(false); } },
      () => { if (live) setReadFailed(true); },
    );
    return () => { live = false; };
  }, [hostId, projectId, reload, tick]);
  if (!pending.length && !notices.length) return null;
  const held = pending.filter((r) => !r.result).length;
  const files = pending.reduce((n, r) => n + r.files.length, 0);
  const nameOfRewind = (r: PendingRewind) => {
    const who = r.sessionId ? nameOf(r.sessionId) || r.sessionId : null;
    return who ? t("memoryRevert.release.agent", { name: who }) : t("memoryRevert.release.thisOne");
  };
  // The project as a whole, only from a reread after the last release that worked.
  const projectState = !notices.length ? null
    : readFailed ? "failed"
    : readTick === tick ? (held ? "held" : "clear")
    : null;
  return <section className="rounded-lg border border-warn/40 bg-warn/5 px-3 py-2" data-pending-rewinds={files} data-pending-rewinds-held={held}>
    <div className="flex items-center gap-2 text-xs font-medium text-warn-text">
      {t("memoryRevert.pending.title")} {files > 0 && <Tag tone="attention">{files}</Tag>}
      <InfoTip>{t("memoryRevert.pending.info")}</InfoTip>
    </div>
    {notices.map((n) => <p key={n.actionId} role="status" className="mt-1 text-xs text-muted" data-rewind-released={n.result.writerVerified === false ? "unverified" : ""} data-rewind-released-action={n.actionId}>
      {sentences(t(n.result.writerVerified === false ? "memoryRevert.release.doneUnverified" : "memoryRevert.release.done", { name: n.name }),
        t(n.snapshots ? "memoryRevert.release.checkSnapshots" : "memoryRevert.release.checkNoSnapshots"))}
    </p>)}
    {projectState === "failed" && <div role="alert" className="mt-1 flex flex-wrap items-center gap-2 text-xs text-warn-text" data-rewind-project-state="unknown">
      <span className="min-w-0 flex-1">{t("memoryRevert.release.refreshFailed")}</span>
      <Button size="sm" data-rewind-reread="" onClick={() => setTick((n) => n + 1)}>{t("memoryRevert.release.refresh")}</Button>
    </div>}
    {projectState === "held" && <p className="mt-1 text-xs text-warn-text" data-rewind-project-state="held">{t("memoryRevert.release.stillHeld", { n: held })}</p>}
    {projectState === "clear" && <p className="mt-1 text-xs text-muted" data-rewind-project-state="clear">{t("memoryRevert.release.allClear")}</p>}
    {pending.map((r) => {
      const status = resultStatus(r.result);
      const since = r.startedAt ? Date.parse(r.startedAt) : NaN;
      const who = r.sessionId ? nameOf(r.sessionId) || r.sessionId : null;
      return <div key={r.actionId} className="mt-1.5 border-t border-border/60 pt-1.5 first-of-type:border-t-0" data-pending-rewind={r.actionId} data-pending-rewind-held={r.result ? undefined : ""}>
        {!r.result && <div className="space-y-0.5 text-xs" data-pending-rewind-held-info="">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Tag tone="attention">{t("memoryRevert.release.held")}</Tag>
            {who && <span className="min-w-0 truncate" data-pending-rewind-agent={r.sessionId}>{t("memoryRevert.release.agent", { name: who })}</span>}
            {Number.isFinite(since) && <span className="text-subtle tabular-nums" data-pending-rewind-since={r.startedAt}>
              {t("memoryRevert.release.since", { at: formatAt(since / 1000, Date.now()), elapsed: formatElapsed(Date.now() - since) })}
            </span>}
          </div>
          <p className="text-muted" data-pending-rewind-reason={r.reason ?? ""}>{heldReason(t, r.reason)}</p>
        </div>}
        {status && <div className="flex items-center gap-2 text-xs" data-pending-rewind-status={status}>
          {status === "pending" ? <Tag tone="attention">{t("memoryRevert.pending.toCheck")}</Tag> : <span className="text-subtle">{t("memoryRevert.pending.result", { status })}</span>}
          {r.result?.writerVerified === false && <Tag data-pending-rewind-unverified="" title={t("memoryRevert.release.unverifiedTip")}>{t("memoryRevert.release.unverifiedTag")}</Tag>}
        </div>}
        <ul>
          {r.files.map((f) => {
            const key = `${r.actionId}:${f.snapshotVersionId}`;
            return <li key={key} className="py-1" data-pending-rewind-file={f.file}>
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="min-w-0 truncate font-mono" title={f.file}>{f.file}</span>
                <span className="ml-auto flex shrink-0 items-center gap-1">
                  <Button size="sm" variant="ghost" aria-expanded={open === key} data-pending-rewind-view="" onClick={() => setOpen((o) => (o === key ? null : key))}>
                    {t(open === key ? "memoryRevert.pending.hideSnapshot" : "memoryRevert.pending.snapshot")}
                  </Button>
                  <Button size="sm" variant="ghost" data-pending-rewind-open="" onClick={() => openProject(projectId, "memory", hostId, f.file)}>{t("memoryRevert.pending.open")}</Button>
                </span>
              </div>
              {open === key && <div className="mt-1"><Snapshot hostId={hostId} projectId={projectId} versionId={f.snapshotVersionId} file={f.file} /></div>}
            </li>;
          })}
        </ul>
        {!r.result && release && <ReleaseControl hostId={hostId} projectId={projectId} rewind={r} onReleased={(result) => {
          const notice = { actionId: r.actionId, name: nameOfRewind(r), result, snapshots: r.files.length > 0 };
          setNotices((old) => [...old.filter((x) => x.actionId !== r.actionId), notice]);
          setTick((n) => n + 1);
        }} />}
      </div>;
    })}
  </section>;
}
