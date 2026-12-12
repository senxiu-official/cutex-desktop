// A project member's 职责 (cutex project-member-scope-v1, owner 2026-12-05; lib/memberScopes): quiet text by the
// name in the conversation header, and a line under the name on the project's members list. Full text on hover;
// the owner left-clicks it to edit (an empty edit clears it). Nothing is drawn while a member has none: the agent
// menu's 设置职责… adds one.
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { editMemberScope, useMemberScope } from "../lib/memberScopes";

interface Props {
  hostId: string;
  projectId: string | null | undefined;
  sessionId: string;
  /** The member's shown name (the editor's title). */
  name: string;
}

/** Header (line 1, after the role): takes only the room left, truncates; never squeezes the name. */
export function HeaderMemberScope({ hostId, projectId, sessionId, name }: Props) {
  const { t } = useI18n();
  const { scope, editable } = useMemberScope(hostId, projectId, sessionId);
  if (!scope || !projectId) return null;
  const tip = editable ? `${t("memberScope.tip", { scope })}\n${t("memberScope.editTip")}` : t("memberScope.tip", { scope });
  // Basis 0, growing into what is left up to its own width: it never takes room from the name or the tags after it.
  const className = "flex min-w-0 grow basis-0 max-w-fit text-meta text-muted";
  const text = <span className="min-w-0 max-w-64 truncate">{scope}</span>;
  return editable ? (
    <button type="button" data-side-nodrag data-conv-item="scope" data-tip={tip} onClick={() => void editMemberScope(hostId, projectId, sessionId, name)} className={`press -mx-0.5 rounded-ctl px-0.5 text-left hover:bg-hover hover:text-foreground ${className}`}>
      {text}
    </button>
  ) : (
    <span data-conv-item="scope" data-tip={tip} className={className}>{text}</span>
  );
}

/** Members list: a line under the name, apart from the owner's own 备注 (that line has the note icon). */
export function MemberScopeLine({ hostId, projectId, sessionId, name }: Props) {
  const { t } = useI18n();
  const { scope, editable } = useMemberScope(hostId, projectId, sessionId);
  if (!scope || !projectId) return null;
  const tip = editable ? `${t("memberScope.tip", { scope })}\n${t("memberScope.editTip")}` : t("memberScope.tip", { scope });
  const body = (
    <>
      <Icon name="task" size="xs" className="shrink-0 text-subtle" />
      <span className="min-w-0 truncate">{scope}</span>
    </>
  );
  const className = "flex min-w-0 max-w-full items-center gap-1 text-xs text-foreground/80";
  return editable ? (
    <button type="button" data-member-scope="" title={tip} onClick={(e) => { e.stopPropagation(); void editMemberScope(hostId, projectId, sessionId, name); }} className={`press -mx-0.5 rounded-ctl px-0.5 text-left hover:bg-hover ${className}`}>
      {body}
    </button>
  ) : (
    <div data-member-scope="" title={tip} className={className}>{body}</div>
  );
}
