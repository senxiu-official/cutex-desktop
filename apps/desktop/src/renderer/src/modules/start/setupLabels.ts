// Words for 「你想用什么」's options and their row status: fixed app ids to fixed keys (no key built from a value).
import type { SetupChoiceId } from "../../../../shared/runtimeSetup";
import type { MessageKey } from "../../i18n";
import type { RowStatus } from "./setupView";

export const CHOICE_LABEL: Record<SetupChoiceId, MessageKey> = {
  chatgpt: "start.setup.choice.chatgpt",
  claude: "start.setup.choice.claude",
  google: "start.setup.choice.google",
  kimiAccount: "start.setup.choice.kimiAccount",
  dsh: "start.setup.choice.dsh",
  ["apiKey"]: "start.setup.choice.apiKey",
  custom: "start.setup.choice.custom",
  other: "start.setup.choice.other",
};

export const CHOICE_HINT: Record<SetupChoiceId, MessageKey> = {
  chatgpt: "start.setup.choice.chatgpt.hint",
  claude: "start.setup.choice.claude.hint",
  google: "start.setup.choice.google.hint",
  kimiAccount: "start.setup.choice.kimiAccount.hint",
  dsh: "start.setup.choice.dsh.hint",
  ["apiKey"]: "start.setup.choice.apiKey.hint",
  custom: "start.setup.choice.custom.hint",
  other: "start.setup.choice.other.hint",
};

export const STATUS_LABEL: Record<RowStatus, MessageKey> = {
  checking: "start.setup.status.checking",
  ready: "start.setup.status.ready",
  install: "start.setup.status.install",
  installing: "start.setup.status.installing",
  external: "start.setup.status.external",
  update: "start.setup.status.update",
  unsupported: "start.setup.status.unsupported",
  attention: "start.setup.status.attention",
};
