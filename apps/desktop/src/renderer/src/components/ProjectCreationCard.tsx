// r307 a personal assistant asks to create a project (owner 2026-11-30): one card, the same on 审批, in the assistant's
// conversation (the approvals dock) and on its À LA UNE. Each row shows the proposal and opens its editor in place —
// project name, folder, the Director's Profile / model / reasoning, the first task — and the owner approves as proposed
// or with the edits (the approve body carries only what changed, bound to the card's digest: lib/paProjectCreation).
// The Director's name and runtime are cutex's (generated / from the Profile): shown, not edited.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { FolderPlus } from "lucide-react";
import type { ApprovalDecision, ApprovalRecord, CatalogModel, ProfileItem } from "../../../shared/ipc";
import type { PaWorkspaceChoice } from "../../../shared/personalAssistants";
import { PA_FIRST_TASK_MAX_BYTES } from "../../../shared/personalAssistants";
import { useI18n } from "../i18n";
import { apiFor } from "../bridge";
import { decideApprovalOn } from "../lib/approvalDecision";
import { decisionInput } from "../lib/approvals";
import { folderDialog } from "../lib/contextMenu";
import { rowHidden } from "../lib/modelVisibility";
import { cachedProfileList, loadProfileList, onProfileListChange } from "../lib/profileSnapshot";
import { draftOf, edited, newFolderPath, readCreationCard, refusalKey, selectionOf, taskBytes, type CreationCard, type CreationDraft } from "../lib/paProjectCreation";
import { TargetHostContext } from "../lib/targetHost";
import { formatAbsolute, formatWhen, useClock } from "../lib/time";
import { usePa } from "../lib/personalAssistantStore";
import { noteCreationApproved } from "../lib/paCreationApproved";
import { Button, InfoTip, Segmented, Select } from "./settings/Form";
import { rawIdTitle, useModelName } from "../lib/modelDisplay";
import { ModelPicker } from "./ModelPicker";
import { EffortPicker } from "./ConversationModelControls";
import { Who } from "./Parties";
import { Tag } from "./Tag";
import { InfoMark } from "./InfoMark";
import { ReasonButton } from "./ReasonButton";
import { btn } from "./Button";

type Row = "name" | "folder" | "director" | "task";
const FIELD = "min-w-0 w-full rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-accent";

/** The host's Profiles (the ordinary Profile list cache, lib/profileSnapshot). */
function useProfiles(hostId: string): ProfileItem[] | null {
  const [list, setList] = useState(() => cachedProfileList(hostId)?.profiles ?? null);
  useEffect(() => {
    let alive = true;
    const off = onProfileListChange(() => alive && setList(cachedProfileList(hostId)?.profiles ?? null));
    void loadProfileList(hostId).then((r) => alive && r && setList(r.profiles)).catch(() => {});
    return () => { alive = false; off(); };
  }, [hostId]);
  return list;
}

/** One Profile's model rows (null while reading or unreadable). */
function useProfileModels(hostId: string, profile: string, on: boolean): CatalogModel[] | null {
  const [rows, setRows] = useState<{ key: string; models: CatalogModel[] } | null>(null);
  const key = `${hostId}\n${profile}`;
  useEffect(() => {
    if (!on || !profile) return;
    let alive = true;
    apiFor(hostId).profileModels(profile).then((v) => alive && setRows({ key, models: v.models }), () => alive && setRows({ key, models: [] }));
    return () => { alive = false; };
  }, [hostId, profile, on, key]);
  return rows?.key === key ? rows.models : null;
}

export function ProjectCreationCard({ record, hostId, variant, stale = false, mark }: { record: ApprovalRecord; hostId: string; variant: "page" | "inline" | "assistant"; stale?: boolean; mark?: ReactNode }) {
  const card = useMemo(() => readCreationCard(record), [record]);
  if (!card) return null;
  return <CreationCardView key={card.digest} card={card} record={record} hostId={hostId} variant={variant} stale={stale} mark={mark} />;
}

function CreationCardView({ card, record, hostId, variant, stale, mark }: { card: CreationCard; record: ApprovalRecord; hostId: string; variant: "page" | "inline" | "assistant"; stale: boolean; mark?: ReactNode }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const [draft, setDraft] = useState<CreationDraft>(() => draftOf(card));
  const [open, setOpen] = useState<ReadonlySet<Row>>(new Set());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<ApprovalDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selection = selectionOf(card, draft);
  const changed = edited(selection);
  const bytes = draft.firstTask === null ? 0 : taskBytes(draft.firstTask);
  const tooLong = bytes > PA_FIRST_TASK_MAX_BYTES;
  const emptyName = !draft.name.trim();
  const emptyFolder = draft.workspace.kind === "existing" ? !draft.workspace.path : !draft.workspace.directoryName.trim();
  const blocked = stale || !!busy || card.state !== "pending";
  // Why 拒绝 / 批准 cannot act now (ReasonButton, docs/ui/button.md): said on the button, never a silent grey.
  const closedReason = stale ? t("approvals.staleReason") : card.state !== "pending" ? t("approvals.alreadyDecided") : null;
  const approveReason = closedReason ?? (emptyName ? t("paCreate.reason.name") : emptyFolder ? t("paCreate.reason.folder") : tooLong ? t("paCreate.reason.firstTask") : null);
  const assistant = usePa((s) => s.byHost[hostId]?.assistants.find((a) => a.id === card.assistantId) ?? null);
  const toggle = (row: Row) => setOpen((cur) => { const next = new Set(cur); if (next.has(row)) next.delete(row); else next.add(row); return next; });
  const patch = (p: Partial<CreationDraft>) => setDraft((d) => ({ ...d, ...p }));
  const created = Date.parse(record.createdAt);

  const run = async (decision: ApprovalDecision, event: React.MouseEvent) => {
    setBusy(decision);
    setError(null);
    try {
      const how = { surface: variant === "inline" ? "inline" : "page", input: decisionInput(event) } as const;
      // Approving sends the selection (the digest alone = as proposed); a denial is the standard one.
      const r = await decideApprovalOn(hostId, record, decision, how, note, decision === "approve" ? selection : undefined);
      if (!r.ok) {
        const key = refusalKey(r.error.code);
        setError(key ? t(key) : r.error.message || r.error.code);
      } else if (decision === "approve") {
        noteCreationApproved({ hostId, assistantId: card.assistantId, actionId: card.actionId, projectId: card.projectRef.projectId, name: draft.name, at: Date.now() });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const pickFolder = async () => {
    const start = draft.workspace.kind === "existing" && draft.workspace.path ? draft.workspace.path : (assistant?.projectCreation?.allowedWorkspaceRoots[0]?.path ?? card.workspacePath);
    const path = await folderDialog(start, hostId);
    if (path) patch({ workspace: { kind: "existing", path } });
  };

  const p = card.proposal;
  const folderShown = draft.workspace.kind === "existing" ? draft.workspace.path : (newFolderPath(card, draft.workspace.directoryName) ?? draft.workspace.directoryName);
  const folderNew = draft.workspace.kind === "new";
  const profileChanged = draft.profile !== p.director.profile;

  return (
    <section data-pa-create-card={variant} data-approval-card={variant === "page" ? "page" : variant === "inline" ? "inline" : undefined} data-approval-stale={stale ? "" : undefined} className={variant === "inline" ? "pr-5" : `rounded-xl border border-border bg-surface px-4 py-3 ${variant === "page" ? "mb-3" : ""}`}>
      <div className="flex min-w-0 items-center gap-2">
        {mark}
        <Tag tone="attention" fit><FolderPlus size={12} strokeWidth={1.75} className="mr-1 inline-block align-[-2px]" />{t("paCreate.kind")}</Tag>
        {/* A stale host says so here and on each action, like the other cards on 审批 (audit P1-8). */}
        {stale && <span className="flex shrink-0 items-center gap-1" data-card-stale=""><Tag tone="attention">{t("approvals.stale")}</Tag><InfoMark text={t("approvals.staleHint")} /></span>}
        <span className="min-w-0 truncate text-xs text-muted">
          <Who id={record.requesterCutexSessionId} name={record.requesterName ?? null} label={assistant?.config.name ?? null} hostId={hostId} quiet />
        </span>
        {Number.isFinite(created) && <span className="ml-auto shrink-0 text-caption/[inherit] text-subtle tabular-nums" title={formatAbsolute(created / 1000)}>{formatWhen(created / 1000, now, locale)}</span>}
      </div>
      <h3 className="mt-1.5 text-sm font-medium break-words" data-pa-create-title="">{t("paCreate.title", { name: draft.name || p.name })}</h3>

      <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 text-xs">
        <Field label={t("paCreate.row.name")} row="name" open={open.has("name")} changed={draft.name !== p.name} disabled={blocked} onToggle={toggle}
          value={<span className="break-words">{draft.name}</span>}
          editor={<input aria-label={t("paCreate.row.name")} value={draft.name} onChange={(e) => patch({ name: e.target.value })} className={FIELD} autoFocus />} />

        <Field label={t("paCreate.row.folder")} row="folder" open={open.has("folder")} changed={selection.workspace !== undefined} disabled={blocked} onToggle={toggle}
          value={
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="min-w-0 font-mono break-all" title={folderShown}>{folderShown}</span>
              <Tag tone={folderNew ? "accent" : "neutral"}>{t(folderNew ? "paCreate.folder.new" : "paCreate.folder.existing")}</Tag>
            </span>
          }
          editor={
            <div className="flex min-w-0 flex-col gap-1.5">
              <Segmented<PaWorkspaceChoice["kind"]> value={draft.workspace.kind} label={t("paCreate.row.folder")}
                options={[{ value: "new", label: t("paCreate.folder.new") }, { value: "existing", label: t("paCreate.folder.existing") }]}
                onChange={(kind) => patch({ workspace: kind === "new" ? { kind: "new", directoryName: p.directoryName ?? "" } : { kind: "existing", path: p.workspaceKind === "existing" ? card.workspacePath : "" } })} />
              {draft.workspace.kind === "new" ? (
                <>
                  <input aria-label={t("paCreate.folder.name")} value={draft.workspace.directoryName} onChange={(e) => patch({ workspace: { kind: "new", directoryName: e.target.value } })} className={`${FIELD} font-mono`} />
                  {p.parentPath && <span className="text-caption/[inherit] text-subtle break-all">{t("paCreate.folder.under", { path: p.parentPath })}</span>}
                </>
              ) : (
                <div className="flex min-w-0 items-center gap-1.5">
                  <input aria-label={t("paCreate.folder.path")} value={draft.workspace.path} onChange={(e) => patch({ workspace: { kind: "existing", path: e.target.value } })} className={`${FIELD} font-mono`} />
                  <Button onClick={() => void pickFolder()} title={t("paCreate.folder.pickHint")}><Icon name="folderOpen" size="xs" className="mr-1 inline-block align-[-2px]" />{t("paCreate.folder.pick")}</Button>
                </div>
              )}
              {assistant?.projectCreation && assistant.projectCreation.allowedWorkspaceRoots.length > 0 && (
                <span className="text-caption/[inherit] text-subtle break-all" data-pa-create-roots="">{t("paCreate.folder.roots", { roots: assistant.projectCreation.allowedWorkspaceRoots.map((r) => r.path).join(" · ") })}</span>
              )}
            </div>
          } />

        <Field label={t("paCreate.row.director")} row="director" open={open.has("director")} changed={selection.director !== undefined} disabled={blocked} onToggle={toggle}
          value={<DirectorLine draft={draft} card={card} />}
          editor={<DirectorEditor hostId={hostId} draft={draft} onChange={patch} />} />
        {open.has("director") && (
          <dd className="col-span-3 -mt-0.5 flex items-center gap-1 text-caption/[inherit] text-subtle">
            {t("paCreate.director.name", { name: p.director.name })} · {profileChanged ? t("paCreate.director.runtimeFollows") : t(runtimeKey(p.director.runtime))}
            <InfoTip>{t("paCreate.director.fixedHint")}</InfoTip>
          </dd>
        )}

        <Field label={t("paCreate.row.task")} row="task" open={open.has("task")} changed={selection.firstTask !== undefined} disabled={blocked} onToggle={toggle}
          value={draft.firstTask?.trim() ? <span className="line-clamp-3 whitespace-pre-wrap break-words">{draft.firstTask}</span> : <span className="text-subtle" data-pa-create-task={p.firstTask ? "removed" : "none"}>{t(p.firstTask ? "paCreate.task.removed" : "paCreate.task.none")}</span>}
          editor={
            <div className="flex min-w-0 flex-col gap-1">
              <textarea aria-label={t("paCreate.row.task")} value={draft.firstTask ?? ""} rows={6} onChange={(e) => patch({ firstTask: e.target.value })} className={`${FIELD} resize-y leading-relaxed`} />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className={`text-caption/[inherit] tabular-nums ${tooLong ? "text-danger" : "text-subtle"}`}>{t("paCreate.task.bytes", { n: bytes, max: PA_FIRST_TASK_MAX_BYTES })}</span>
                {p.firstTask && (draft.firstTask?.trim()
                  ? <button type="button" onClick={() => patch({ firstTask: "" })} className="text-caption/[inherit] text-muted hover:text-foreground" data-pa-create-task-remove="">{t("paCreate.task.remove")}</button>
                  : <button type="button" onClick={() => patch({ firstTask: p.firstTask })} className="text-caption/[inherit] text-muted hover:text-foreground" data-pa-create-task-restore="">{t("paCreate.task.restore")}</button>)}
              </div>
            </div>
          } />
      </dl>

      {card.createsDirectory && <p className="mt-2 text-caption/[inherit] text-subtle">{t("paCreate.createsFolder")}</p>}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <input value={note} disabled={blocked} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder={t("paCreate.note")} className="min-w-0 flex-1 basis-40 rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-accent" />
        {changed && (
          <button type="button" disabled={blocked} onClick={() => { setDraft(draftOf(card)); setOpen(new Set()); }} className="flex shrink-0 items-center gap-1 rounded px-1 text-xs text-muted hover:text-foreground disabled:opacity-50" data-pa-create-reset="">
            <Icon name="retry" size="xs" />{t("paCreate.reset")}
          </button>
        )}
        <ReasonButton className={btn({ size: "sm" })} reason={closedReason} disabled={!!busy} onClick={(e) => void run("deny", e)}>{t("paCreate.deny")}</ReasonButton>
        <ReasonButton className={btn({ variant: "primary", size: "sm" })} reason={approveReason} disabled={!!busy} onClick={(e) => void run("approve", e)} title={t(changed ? "paCreate.approveEditedHint" : "paCreate.approveHint")}>
          {t(changed ? "paCreate.approveEdited" : "paCreate.approve")}
        </ReasonButton>
      </div>
      {/* One reserved line: an error appearing never moves the next card. */}
      <p className="mt-1 min-h-4 text-xs text-danger break-words" data-pa-create-error="">{error}</p>
    </section>
  );
}

function runtimeKey(runtime: string) {
  return runtime === "claude_subscription" ? "paCreate.director.runtimeClaude" as const : "paCreate.director.runtimeHost" as const;
}

function Field({ label, row, open, changed, disabled, onToggle, value, editor }: { label: string; row: Row; open: boolean; changed: boolean; disabled: boolean; onToggle(row: Row): void; value: ReactNode; editor: ReactNode }) {
  const { t } = useI18n();
  return (
    <>
      <dt className="pt-0.5 text-subtle">{label}{changed && <span className="ml-1 text-accent" data-pa-create-changed={row}>·{t("paCreate.changed")}</span>}</dt>
      <dd className="min-w-0" data-pa-create-row={row}>{open ? editor : value}</dd>
      <dd className="pt-0.5">
        <button type="button" disabled={disabled} onClick={() => onToggle(row)} aria-expanded={open} title={t(open ? "paCreate.done" : "paCreate.edit")} className="flex items-center gap-0.5 rounded px-1 text-accent hover:underline disabled:opacity-40">
          {open ? t("paCreate.done") : <><Icon name="edit" size="xs" />{t("paCreate.edit")}</>}
        </button>
      </dd>
    </>
  );
}

function DirectorLine({ draft, card }: { draft: CreationDraft; card: CreationCard }) {
  const { t } = useI18n();
  const p = card.proposal.director;
  const changed = draft.profile !== p.profile;
  const modelName = useModelName();
  const id = draft.model ?? (changed ? null : p.model);
  const model = id ? modelName(id, null, draft.profile) : t("paCreate.director.profileDefault");
  const reasoning = draft.reasoning ?? (changed ? null : p.reasoning);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
      <span className="font-medium">{p.name}</span>
      <span className="text-subtle">·</span>
      <span>{draft.profile}</span>
      <span className="text-subtle">·</span>
      <span className="font-mono" title={rawIdTitle(id, model)}>{model}</span>
      {reasoning && <><span className="text-subtle">·</span><span>{reasoning}</span></>}
      <Tag>{changed ? t("paCreate.director.runtimeFollows") : t(runtimeKey(p.runtime))}</Tag>
    </span>
  );
}

function DirectorEditor({ hostId, draft, onChange }: { hostId: string; draft: CreationDraft; onChange(p: Partial<CreationDraft>): void }) {
  const { t } = useI18n();
  const profiles = useProfiles(hostId);
  const models = useProfileModels(hostId, draft.profile, true);
  const row = models?.find((m) => m.id === draft.model) ?? null;
  const modelName = useModelName();
  const shown = row?.entryDisplayName || modelName(draft.model, row?.displayName, draft.profile);
  const items = (models ?? []).map((m) => ({ model: m.id, displayName: m.entryDisplayName || m.displayName || m.id, description: "", hidden: rowHidden(m) }));
  const options = (profiles ?? []).map((p) => ({ value: p.name, label: p.name }));
  if (!options.some((o) => o.value === draft.profile)) options.unshift({ value: draft.profile, label: draft.profile });
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <Select value={draft.profile} options={options} label={t("paCreate.director.profile")} onChange={(profile) => onChange({ profile, model: null, reasoning: null })} />
      <TargetHostContext.Provider value={hostId}>
        <ModelPicker profile={draft.profile} models={items} current={draft.model} label={t("paCreate.director.model")}
          note={models === null ? t("paCreate.director.loadingModels") : undefined}
          trigger={<span className="font-mono text-xs" title={rawIdTitle(draft.model, shown)}>{shown || t("paCreate.director.profileDefault")}</span>}
          onOpen={() => {}} onSelect={(model) => onChange({ model, reasoning: null })} />
        <EffortPicker effort={draft.reasoning ?? row?.defaultReasoningEffort ?? null} efforts={row?.supportedReasoningEfforts ?? []}
          empty={t(draft.model ? "paCreate.director.noEfforts" : "paCreate.director.pickModelFirst")} onChange={(reasoning) => onChange({ reasoning })} />
      </TargetHostContext.Provider>
    </div>
  );
}
