import { Icon } from "@cutex-desktop/ui-icons";
import type { MessageKey } from "../i18n";
import type { MenuAction, MenuEntry } from "./contextMenu";

export interface FileMenuContext {
  zone?: MenuEntry;
  preview?: () => void;
  previewInfo?: string;
  revealTree?: () => void;
  diff?: () => void;
  insert?: () => void;
  isDir?: boolean;
}

export function fileMenu(ctx: FileMenuContext & {
  system?: MenuEntry[];
  copies: MenuAction[];
  hostHint?: string;
}, t: (key: MessageKey) => string): MenuEntry[] {
  const system = (ctx.system ?? []).filter((entry): entry is MenuAction => !!entry && entry !== "separator");
  const hint = ctx.hostHint ?? "";
  const single = ctx.copies[0];
  const groups: MenuEntry[][] = [
    [
      !ctx.isDir && ctx.zone,
      !ctx.isDir && ctx.preview && { label: t("menu.preview"), icon: <Icon name="artifact" />, info: ctx.previewInfo, onSelect: ctx.preview },
      ctx.revealTree && { label: t("workspace.revealInTree"), icon: <Icon name="locate" />, hint: "Ctrl+Alt+R", onSelect: ctx.revealTree },
      !ctx.isDir && ctx.diff && { label: t("menu.showDiff"), icon: <Icon name="diff" />, onSelect: ctx.diff },
    ],
    system.filter((entry) => !entry.danger),
    [
      single && (ctx.copies.length === 1
        ? { ...single, label: single.label + hint, icon: <Icon name="copy" /> }
        : { label: t("menu.copyPath") + hint, icon: <Icon name="copy" />, onSelect: () => {}, submenu: ctx.copies }),
      ctx.insert && { label: t("menu.mention"), icon: <Icon name="quote" />, onSelect: ctx.insert },
    ],
    system.filter((entry) => entry.danger),
  ];
  const rows: MenuEntry[] = [];
  for (const group of groups) {
    const visible = group.filter(Boolean);
    if (!visible.length) continue;
    if (rows.length) rows.push("separator");
    rows.push(...visible);
  }
  return rows;
}
