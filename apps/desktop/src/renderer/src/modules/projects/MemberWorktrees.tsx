// 成员工作树 (cutex managed-worktrees-ownership-v1): on the project page's 成员, each member's registered checkouts as
// the owning daemon lists them — path, branch, base, HEAD, uncommitted count, host, 托管 / 外部, 丢失 / 离线未知 — with
// 改动 and 文件 opening that member's Git / 文件 views on that host, and 登记外部工作树… for a checkout a member made
// itself (registration records ownership only; it never grants removal). Rows key by (instanceId, id).
import { useId, useMemo, useRef, useState } from "react";
import { InfoMark } from "../../components/InfoMark";
import { RequestIdentity, shortObjectId, worktreeErrorCode, worktreeRetryable, type WorktreeRow } from "@cutex-desktop/cutex-client/worktrees";
import type { SessionResource } from "@cutex-desktop/protocol";
import { apiFor } from "../../bridge";
import { OverviewHeading } from "../../components/OverviewSection";
import { ReasonButton } from "../../components/ReasonButton";
import { InfoTip } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { worktreeErrorWords } from "../../lib/managedWorktrees";
import { sessionCwd } from "../../lib/sessionCwd";
import { openChanges, openFolder } from "../../lib/sideOpen";
import { useHostLook } from "../../lib/useHostScope";
import { availabilityWords, listErrorWords, ownershipWords, rememberWorktreeRow, rowOpenBlocked, rowsByMember, useWorktreeRows } from "../../lib/worktreeOwnership";
import { useApp } from "../../store";
import { btn } from "../../components/Button";
import { EntitySelect } from "../../components/EntitySelect";
import { Who } from "../../components/Parties";
import { Tag } from "../../components/Tag";
import { InPlaceList } from "../../components/settings/InPlaceList";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function MemberWorktrees({ hostId, projectId, members, canRegister }: { hostId: string; projectId: string; members: readonly SessionResource[]; canRegister: boolean }) {
  const { t, locale } = useI18n();
  const filter = useMemo(() => ({ projectId }), [projectId]);
  const host = useHostLook(hostId)?.label ?? hostId;
  const list = useWorktreeRows(hostId, filter);
  const [registering, setRegistering] = useState(false);
  const rows = list.state === "ready" || list.state === "offline" ? list.rows : [];
  // 长列表 (docs/ui/long-list.md §0): the first 5 and 「全部（M）›」; 全部 lists every checkout in place with the filter,
  // pages and 返回 (InPlaceList: the project page has no settings sub-pages). Members by name, each one's checkouts by
  // path, under the member's title.
  const ordered = rowsByMember(rows, locale).flatMap((g) => g.rows);
  const order = t("list.order.memberPath");
  return (
    <div data-member-worktrees="">
      <OverviewHeading
        title={t("worktree.list.title")}
        count={rows.length || undefined}
        actions={canRegister && !registering && (
          <button type="button" className={btn({ size: "sm" })} onClick={() => setRegistering(true)} data-worktree-register-open="">{t("worktree.register.open")}</button>
        )}
      />
      <div className="rounded-xl border border-border bg-surface px-4 py-3 text-sm">
        <p className="flex items-center gap-1 text-xs text-subtle">{t("worktree.list.hint")}<InfoTip>{t("worktree.list.info")}</InfoTip></p>
        {registering && <RegisterForm hostId={hostId} projectId={projectId} members={members} rows={rows} done={(row) => { setRegistering(false); if (row) { rememberWorktreeRow(hostId, filter, row); list.reload(); } }} />}
        {list.state === "loading" && <p role="status" className="mt-2 text-xs text-muted">{t("worktree.list.loading")}</p>}
        {list.state === "error" && <p role="alert" className="mt-2 text-xs text-danger">{t("worktree.list.failed", { error: listErrorWords(t, list.error) })} <button type="button" className="text-accent hover:underline" onClick={list.reload}>{t("worktree.list.retry")}</button></p>}
        {list.state === "offline" && <p role="status" className="mt-2 text-xs text-warn">{t("worktree.list.offline", { error: listErrorWords(t, list.error) })} <button type="button" className="text-accent hover:underline" onClick={list.reload}>{t("worktree.list.retry")}</button></p>}
        {list.state === "ready" && rows.length === 0 && <p className="mt-2 text-xs text-subtle">{t("worktree.list.empty")}</p>}
        <InPlaceList id="projects.memberWorktrees" items={ordered} basis={order} none={t("worktree.list.empty")}
          text={(row) => [row.memberName, row.path, row.branch, ownershipWords(t, row.ownership), row.availability === "present" ? null : availabilityWords(t, row.availability), host]}
          row={(row) => <WorktreeRowView key={`${row.instanceId}\u0000${row.id}`} t={t} hostId={hostId} row={row} />}
          group={{
            key: (row) => row.cutexSessionId,
            attr: "data-worktree-member",
            // The member by its own avatar, resolved and opened on this host (docs/ui/identity.md).
            head: (row) => <span className="flex min-w-0" data-worktree-member-name=""><Who id={row.cutexSessionId} name={row.memberName} hostId={hostId} /></span>,
            rows: (nodes, all) => <ul className={all ? "space-y-2 py-2" : "mt-1 space-y-2"}>{nodes}</ul>,
          }} />
      </div>
    </div>
  );
}

function WorktreeRowView({ t, hostId, row }: { t: T; hostId: string; row: WorktreeRow }) {
  const host = useHostLook(hostId)?.label ?? hostId;
  const blocked = rowOpenBlocked(t, row);
  const open = async (view: "changes" | "files") => {
    await useApp.getState().openAgent(row.cutexSessionId, hostId);
    if (view === "changes") openChanges(); else openFolder("");
  };
  const facts = [
    `${t("worktree.row.branch")} ${row.branch ?? (row.availability === "present" ? t("worktree.baseDetached") : "—")}`,
    row.uncommittedCount === null ? t("worktree.row.uncommittedUnknown") : t("worktree.row.uncommitted", { n: row.uncommittedCount }),
  ];
  // Object ids are for whoever checks the git side: behind an ⓘ, not in the row (docs/ui/item-with-actions.md rule 10; UI audit P1-15).
  const ids = `${t("worktree.base")} ${row.baseSha ? shortObjectId(row.baseSha) : t("worktree.row.noBase")} · HEAD ${row.headSha ? shortObjectId(row.headSha) : "—"}`;
  return (
    <li className="rounded-md border border-border px-2.5 py-2" data-worktree-row={row.id} data-worktree-instance={row.instanceId} data-worktree-availability={row.availability}>
      <div className="flex min-w-0 items-center gap-2 text-xs">
        <Tag tone={row.ownership === "managed" ? "accent" : "neutral"}>{ownershipWords(t, row.ownership)}</Tag>
        {row.availability !== "present" && <Tag tone={row.availability === "missing" ? "danger" : "attention"}>{availabilityWords(t, row.availability)}</Tag>}
        <span className="selectable min-w-0 flex-1 truncate font-mono" title={row.path} style={{ direction: "rtl", textAlign: "left" }}><bdi>{row.path}</bdi></span>
        <span className="shrink-0 text-subtle">{host}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        {facts.map((f) => <span key={f} className="font-mono">{f}</span>)}
        <InfoMark text={ids} />
        <span className="ml-auto flex gap-1.5">
          <ReasonButton reason={blocked} className={`${btn({ size: "sm" })} aria-disabled:cursor-not-allowed`} onClick={() => void open("changes")}>{t("worktree.row.changes")}</ReasonButton>
          <ReasonButton reason={blocked} className={`${btn({ size: "sm" })} aria-disabled:cursor-not-allowed`} onClick={() => void open("files")}>{t("worktree.row.files")}</ReasonButton>
        </span>
      </div>
    </li>
  );
}

function RegisterForm({ hostId, projectId, members, rows, done }: { hostId: string; projectId: string; members: readonly SessionResource[]; rows: readonly WorktreeRow[]; done(row: WorktreeRow | null): void }) {
  const { t } = useI18n();
  // A member already bound to a checkout cannot take another (cutex answers worktree_conflict): not offered.
  const bound = new Set(rows.map((r) => r.cutexSessionId));
  const candidates = members.filter((m) => !bound.has(m.cutexSessionId));
  const [member, setMember] = useState(candidates[0]?.cutexSessionId ?? "");
  const [path, setPath] = useState(() => sessionCwd(candidates[0]) ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const memberLabel = useId();
  const identity = useRef(new RequestIdentity(() => crypto.randomUUID()));
  const reason = !candidates.length ? t("worktree.register.noMembers") : !member ? t("worktree.register.needMember") : !path.trim() ? t("worktree.register.needPath") : null;
  async function submit() {
    setBusy(true); setError(null);
    const request = { cutexSessionId: member, path: path.trim() };
    try {
      const row = await apiFor(hostId).registerExternalWorktree({ ...request, requestId: identity.current.idFor(JSON.stringify({ hostId, projectId, ...request })) });
      identity.current.settle();
      done(row);
    } catch (e) {
      if (worktreeErrorCode(e) && !worktreeRetryable(e)) identity.current.settle();
      setError(registerErrorWords(t, e));
    } finally { setBusy(false); }
  }
  return (
    <div className="mt-2 space-y-2 rounded-md border border-border bg-surface-2/50 p-2.5" data-worktree-register="">
      <p className="text-xs">{t("worktree.register.hint")}</p>
      <div className="flex items-center gap-2 text-xs">
        <span id={memberLabel} className="w-16 shrink-0 text-subtle">{t("worktree.register.member")}</span>
        {/* Each member with its avatar (docs/ui/identity.md); none to offer: the field stays empty and disabled. */}
        <EntitySelect value={member} labelledBy={memberLabel} disabled={busy || !candidates.length} width="min-w-0 flex-1"
          options={candidates.map((m) => ({ value: m.cutexSessionId, label: m.displayName || m.cutexSessionId, entity: { kind: "agent", id: m.cutexSessionId, name: m.displayName || m.cutexSessionId } }))}
          onChange={(v) => { setMember(v); setPath(sessionCwd(candidates.find((m) => m.cutexSessionId === v)) ?? ""); }} />
      </div>
      <label className="flex items-center gap-2 text-xs">
        <span className="w-16 shrink-0 text-subtle">{t("worktree.register.path")}</span>
        <input className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 font-mono" value={path} disabled={busy} onChange={(e) => setPath(e.target.value)} />
      </label>
      <p className="text-xs text-subtle">{t("worktree.register.pathHint")}</p>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={btn({ size: "sm" })} disabled={busy} onClick={() => done(null)}>{t("dialog.cancel")}</button>
        <ReasonButton reason={reason} disabled={busy} className={btn({ size: "sm", variant: "primary" })} onClick={() => void submit()}>{t(busy ? "worktree.register.busy" : "worktree.register.submit")}</ReasonButton>
      </div>
    </div>
  );
}

function registerErrorWords(t: T, error: unknown): string {
  const code = worktreeErrorCode(error);
  const text = error instanceof Error ? error.message : String(error);
  if (/\bidempotency_conflict\b/.test(text)) return t("worktree.register.idempotency");
  if (code === "worktree_conflict") return t("worktree.register.conflict");
  if (code === "worktree_not_git") return t("worktree.register.notGit");
  return worktreeErrorWords(t, error) ?? t("worktree.register.failed", { error: text });
}
