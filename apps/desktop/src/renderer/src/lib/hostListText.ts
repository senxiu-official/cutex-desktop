// Settings → 主机's list (长列表 B, docs/ui/long-list.md): the words a host row shows, for the row and for the filter —
// its name, 本机, how this desktop reaches it (the SSH target), its owner, its status and 未配对 (review d1124d583).
import type { HostOwner, HostView } from "../../../shared/hosts";
import type { MessageKey } from "../i18n";
import { connectionOf, type HostOwnership } from "./hostOwnership";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** How this desktop reaches a host, as its row says it (none for this device). */
export function hostHowWords(t: T, connection: HostOwnership["connection"], sshTarget: string | undefined, label: string): string | null {
  return connection === "local" ? null : connection === "ssh" ? t("host.own.how.ssh", { target: sshTarget ?? label }) : connection === "dev" ? t("host.own.how.dev") : t("host.own.how.paired");
}

/** The owner person's name for a sentence (a name, else the fingerprint, else 「另一个人」). */
export function hostOwnerName(owner: HostOwner | null, someone: string): string {
  return owner?.displayName || owner?.fingerprint || someone;
}

/** 「属于 …」: another person's host, as its row says it. */
export function hostOwnerWords(t: T, owner: HostOwner | null): string | null {
  return owner ? t("host.own.belongsTo", { owner: hostOwnerName(owner, t("host.own.someone")) }) : null;
}

/** What the hosts filter matches on a row. `owner`: the owner the row names (`useHostOwnerWords().shown`); `status`: its status word. */
export function hostRowText(t: T, host: { id: string; view: Pick<HostView, "kind" | "label" | "target" | "paired"> }, owner: HostOwner | null, status: string, sshTarget: (target: string) => string): (string | null)[] {
  const view = host.view;
  return [
    view.label, view.kind === "local" ? t("connection.thisDevice") : null,
    hostHowWords(t, connectionOf(view.kind, host.id), view.target ? sshTarget(view.target) : undefined, view.label),
    hostOwnerWords(t, owner),
    status, view.kind === "ssh" && !view.paired ? t("host.notPaired") : null,
  ];
}
