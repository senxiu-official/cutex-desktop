// 设置 → 建项目 (r307, Alice 12-01; owner 11-30: creating a project needs the owner's approval by default): 自动批准
// (off by default) and the folders a new project may be in, plus where new folders go when the assistant doesn't say.
// Saved as one complete policy (`projectCreation` change at the shown revision); cutex anchors and checks the paths,
// so the desktop only reads its refusal. A host without `personal-assistants-project-creation-v1` shows nothing.
import { useEffect, useMemo, useState } from "react";
import { FolderOpen, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { ArmedButton } from "../../components/ArmedButton";
import { MiddlePath } from "../../components/MiddlePath";
import { btnFace, btnShape } from "../../components/Button";
import { AddButton, Button, IconButton, Section, Select, SettingRow, Toggle } from "../../components/settings/Form";
import type { PaProjectCreationPolicyInput, PaView } from "../../../../shared/personalAssistants";
import { PA_PROJECT_CREATION_FEATURE } from "../../../../shared/personalAssistants";
import { folderDialog } from "../../lib/contextMenu";
import { paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import { refreshAssistant, updateAssistant } from "../../lib/personalAssistantStore";
import { refusalKey } from "../../lib/paProjectCreation";
import { paErrorText, type PaHost } from "./paHooks";

const CUTEX_DEFAULT = "";

/** The saved policy as the form edits it (paths; "" = cutex's default root). */
export function policyDraft(view: PaView): PaProjectCreationPolicyInput & { defaultProjectRoot: string } {
  const p = view.assistant.projectCreation;
  return { autoConfirm: p?.autoConfirm ?? false, allowedWorkspaceRoots: p?.allowedWorkspaceRoots.map((r) => r.path) ?? [], defaultProjectRoot: p?.defaultProjectRoot?.path ?? CUTEX_DEFAULT };
}
/** The complete policy to save (null default root = cutex's). */
export function policyInput(d: ReturnType<typeof policyDraft>): PaProjectCreationPolicyInput {
  return { autoConfirm: d.autoConfirm, allowedWorkspaceRoots: d.allowedWorkspaceRoots, defaultProjectRoot: d.defaultProjectRoot || null };
}

export type PolicyDraft = ReturnType<typeof policyDraft>;
type Note = { tone: "ok" | "warn" | "error"; text: string };

/**
 * The policy's rows (自动批准, allowed folders, default folder), shared by 设置 → 建项目 and the create form (owner
 * 2026-12-06). Folders come from the host's folder picker. `hostRoot`: the host's project workspace root, named in the
 * cutex-default choice when known.
 */
export function CreationPolicyFields({ hostId, draft, setDraft, disabled, onNote, hostRoot }: { hostId: string; draft: PolicyDraft; setDraft: (f: (d: PolicyDraft) => PolicyDraft) => void; disabled: boolean; onNote: (n: Note | null) => void; hostRoot?: string | null }) {
  const { t } = useI18n();
  const add = async () => {
    const path = await folderDialog(draft.allowedWorkspaceRoots[0] ?? hostRoot ?? null, hostId);
    if (!path) return;
    if (draft.allowedWorkspaceRoots.includes(path)) return onNote({ tone: "warn", text: t("personal-assistants.creationPolicy.duplicate") });
    onNote(null);
    setDraft((d) => ({ ...d, allowedWorkspaceRoots: [...d.allowedWorkspaceRoots, path] }));
  };
  const remove = (path: string) => setDraft((d) => ({ ...d, allowedWorkspaceRoots: d.allowedWorkspaceRoots.filter((p) => p !== path), defaultProjectRoot: d.defaultProjectRoot === path ? CUTEX_DEFAULT : d.defaultProjectRoot }));
  const defaults = [{ value: CUTEX_DEFAULT, label: hostRoot ? t("personal-assistants.creationPolicy.defaultHostRoot", { path: hostRoot }) : t("personal-assistants.creationPolicy.defaultCutex") }, ...draft.allowedWorkspaceRoots.map((p) => ({ value: p, label: p }))];
  // A saved default outside the list stays choosable as it is.
  if (draft.defaultProjectRoot && !draft.allowedWorkspaceRoots.includes(draft.defaultProjectRoot)) defaults.push({ value: draft.defaultProjectRoot, label: draft.defaultProjectRoot });
  return (
    <>
      <SettingRow agents="none" source="host" label={t("personal-assistants.creationPolicy.auto")} info={t("personal-assistants.creationPolicy.autoInfo")}>
        <Toggle checked={draft.autoConfirm} disabled={disabled} label={t("personal-assistants.creationPolicy.auto")} onChange={(v) => setDraft((d) => ({ ...d, autoConfirm: v }))} />
      </SettingRow>
      <SettingRow agents="none" source="host" label={t("personal-assistants.creationPolicy.roots")} info={t("personal-assistants.creationPolicy.rootsInfo")}>
        <div className="flex min-w-0 flex-col items-end gap-1" data-pa-creation-roots={draft.allowedWorkspaceRoots.length}>
          {draft.allowedWorkspaceRoots.length === 0 && <span className="text-caption/[inherit] text-subtle">{t("personal-assistants.creationPolicy.rootsEmpty")}</span>}
          {draft.allowedWorkspaceRoots.map((p) => (
            <div key={p} className="flex min-w-0 max-w-full items-center gap-1" data-pa-creation-root={p}>
              <FolderOpen size={13} className="shrink-0 text-subtle" />
              <MiddlePath path={p} className="font-mono text-xs" />
              <IconButton label={t("personal-assistants.creationPolicy.remove")} disabled={disabled} onClick={() => remove(p)}><X size={13} /></IconButton>
            </div>
          ))}
          <AddButton disabled={disabled} onClick={() => void add()}>{t("personal-assistants.creationPolicy.add")}</AddButton>
        </div>
      </SettingRow>
      <SettingRow agents="none" source="host" label={t("personal-assistants.creationPolicy.defaultRoot")} info={t("personal-assistants.creationPolicy.defaultRootInfo")}>
        <Select value={draft.defaultProjectRoot} options={defaults} disabled={disabled} label={t("personal-assistants.creationPolicy.defaultRoot")} onChange={(v) => setDraft((d) => ({ ...d, defaultProjectRoot: v }))} />
      </SettingRow>
    </>
  );
}

export function CreationPolicyCard({ hostId, view, host, readOnly }: { hostId: string; view: PaView; host: PaHost | undefined; readOnly: boolean }) {
  const { t } = useI18n();
  const a = view.assistant;
  const saved = useMemo(() => policyDraft(view), [view]);
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  useEffect(() => setDraft(saved), [saved, a.revision]);
  if (!host?.featureSet?.has(PA_PROJECT_CREATION_FEATURE)) return null;
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const disabled = readOnly || busy;
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      await updateAssistant(hostId, a, { kind: "projectCreation", policy: policyInput(draft) });
      setNote({ tone: "ok", text: t("personal-assistants.form.saved") });
    } catch (e) {
      const code = paErrorCode(e);
      if (STALE_CODES.has(code ?? "")) {
        await refreshAssistant(hostId, a.id).catch(() => {});
        setNote({ tone: "warn", text: t("personal-assistants.form.stale") });
      } else {
        const key = refusalKey(code);
        setNote({ tone: "error", text: key ? t(key) : paErrorText(e, t) });
      }
    } finally {
      setBusy(false);
    }
  };
  // Turning 自动批准 on is confirmed in place (it stops asking).
  const action = changed && draft.autoConfirm && !saved.autoConfirm ? (
    <ArmedButton shape={btnShape()} idle={btnFace({ variant: "primary" })} hint={t("personal-assistants.creationPolicy.autoArm")} disabled={disabled} onConfirm={() => void save()} testId="pa-creation-policy-save">
      {t("personal-assistants.form.save")}
    </ArmedButton>
  ) : (
    <Button primary disabled={disabled || !changed} onClick={() => void save()}>{t("personal-assistants.form.save")}</Button>
  );
  return (
    <div data-pa-creation-policy={a.projectCreation ? "saved" : "unsaved"}>
      <Section title={t("personal-assistants.creationPolicy.title")} info={t("personal-assistants.creationPolicy.info")} actions={action}>
        {note && <div className={`mb-2 text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status" data-pa-creation-policy-note={note.tone}>{note.text}</div>}
        {!a.projectCreation && <div className="mb-1 text-caption/[inherit] text-subtle">{t("personal-assistants.creationPolicy.unsaved")}</div>}
        <CreationPolicyFields hostId={hostId} draft={draft} setDraft={setDraft} disabled={disabled} onNote={setNote} />
      </Section>
    </div>
  );
}
