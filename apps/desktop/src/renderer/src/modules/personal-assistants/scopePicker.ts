// The one scope picker of 权限 (owner 2026-11-29: 项目范围 and 各项目的角色 had two): 全部项目 · 主机 ▸ · 文件夹 ▸. Both
// cards add their rules through it, so a scope reads and is chosen the same way in each.
import type { MessageKey } from "../../i18n";
import type { MenuEntry } from "../../lib/contextMenu";

export type ScopeChoice = { kind: "all" } | { kind: "host"; instanceId: string } | { kind: "group"; groupId: string; name: string };

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function scopeMenu(t: T, opts: {
  hosts: readonly { instanceId: string; label: string }[];
  folders: readonly { id: string; name: string }[];
  /** Already a rule: shown disabled. */
  taken(choice: ScopeChoice): boolean;
  /** A short line under an entry (e.g. 「决定 3 个项目」). */
  hint?(choice: ScopeChoice): string | undefined;
  onPick(choice: ScopeChoice): void;
  /** No more rules: the reason, as the only entry. */
  full?: string | null;
}): MenuEntry[] {
  if (opts.full) return [{ label: opts.full, note: true, disabled: true, onSelect: () => {} }];
  const entry = (label: string, choice: ScopeChoice): MenuEntry => ({ label, hint: opts.hint?.(choice), disabled: opts.taken(choice), onSelect: () => opts.onPick(choice) });
  const hostItems = opts.hosts.map((h) => entry(h.label, { kind: "host", instanceId: h.instanceId }));
  const folderItems = opts.folders.map((f) => entry(f.name, { kind: "group", groupId: f.id, name: f.name }));
  return [
    entry(t("personal-assistants.pscope.all"), { kind: "all" }),
    { label: t("personal-assistants.pscope.hosts"), onSelect: () => {}, submenu: hostItems.length ? hostItems : [{ label: t("personal-assistants.pscope.none"), disabled: true, onSelect: () => {} }] },
    { label: t("personal-assistants.pscope.folders"), onSelect: () => {}, submenu: folderItems.length ? folderItems : [{ label: t("personal-assistants.pscope.noFolders"), disabled: true, onSelect: () => {} }] },
  ];
}
