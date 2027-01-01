// cutex runtime-create-permissions-v1: `permissionFallback` is one fixed English sentence per case (cli_app
// management_context claude_agent_permissions / Antigravity). Shown in plain words in the owner's language: a known
// sentence by its key, anything else as cutex wrote it.
import type { MessageKey } from "../i18n";

const KNOWN: Record<string, MessageKey> = {
  "Claude uses its Default mode with write and exec disabled because it cannot combine read-only tools with Never Ask.": "permissionFallback.claudeReadOnlyNever",
  "Claude uses its Default mode with write and exec disabled. Claude does not provide an OS sandbox.": "permissionFallback.claudeReadOnly",
  "Claude uses its Default mode and native tool approval. Claude does not provide a workspace sandbox.": "permissionFallback.claudeWorkspace",
  "The installed Claude runtime cannot use Never Ask. Claude uses its Default mode and native tool approval.": "permissionFallback.claudeNoNever",
  "Antigravity uses its native Default mode. Cutex applies the approval policy to requests sent by the runtime. Antigravity does not provide a Cutex workspace sandbox.": "permissionFallback.antigravity",
};

export function permissionFallbackText(note: string, t: (key: MessageKey) => string): string {
  const key = KNOWN[note.trim()];
  return key ? t(key) : note;
}
