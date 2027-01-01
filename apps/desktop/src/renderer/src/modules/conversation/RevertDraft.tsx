import { useState } from "react";
import { btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { useI18n } from "../../i18n";
import { useComposerDraft } from "../../lib/composerDrafts";
import { useDraftFiles } from "../../lib/fileUploads";
import { useRevertSender } from "../../lib/revertDraft";

interface Target { host: string; session: string; name: string; blocked: string }

export function RevertDraft(props: Target) {
  const draft = useComposerDraft(props.host, props.session);
  const [editing, setEditing] = useState(false);
  return draft.reverted || editing ? <Editor {...props} draft={draft} setEditing={setEditing} /> : null;
}

function Editor({ host, session, name, blocked, draft, setEditing }: Target & {
  draft: ReturnType<typeof useComposerDraft>; setEditing: (value: boolean) => void;
}) {
  const { t } = useI18n();
  const files = useDraftFiles(host, session);
  const sender = useRevertSender(host, session);
  const reason = blocked || (sender ? sender.reason : t("conversation.incoming.openChat"));
  const { text, images, pickedSkills } = draft;
  return <div className="space-y-2 border-b border-border/70 px-3 py-3" data-revert-draft="">
    <label className="block text-xs font-medium text-muted">
      {t("conversation.incoming.draftTitle")}
      <textarea value={text} rows={3} className="mt-1.5 block w-full resize-y rounded-lg border border-border bg-background px-2 py-1.5 text-ui text-foreground"
        onFocus={() => setEditing(true)} onBlur={() => setEditing(false)}
        onChange={e => draft.setText(e.target.value, { history: "typing", composing: (e.nativeEvent as InputEvent).isComposing, fromRevert: true })}
        onCompositionEnd={draft.endDraftComposition} />
    </label>
    {(!!images.length || !!files.length || !!pickedSkills.length) && <p className="break-words text-xs text-muted">
      {t("conversation.incoming.extras", { images: images.length, files: files.length, skills: pickedSkills.length })}
      {files.map(file => <span key={file.id}> · {file.name}</span>)}
    </p>}
    <div className="flex flex-wrap items-center gap-2">
      <p className="min-w-0 flex-1 basis-36 text-xs text-muted">{t("conversation.incoming.shared")} {reason}</p>
      {(!!text.trim() || !!images.length || !!files.length) && <ReasonButton reason={reason} className={btn({ size: "sm" })}
        data-send-revert-draft="" onClick={() => sender?.send()}>{t("conversation.incoming.sendDraft", { name })}</ReasonButton>}
    </div>
  </div>;
}
