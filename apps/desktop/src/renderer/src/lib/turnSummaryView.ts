// A summary describes a reply. Following a link is the owner's choice, including checking that it exists.
import { openInZoneEntry } from "./publicZone";
import { ICONS } from "@cutex-desktop/ui-icons";
import { createElement, useMemo } from "react";
import { type LucideIcon } from "lucide-react";
import { api } from "../bridge";
import { useI18n } from "../i18n";
import { authoredFile } from "./authoredFile";
import { useHostPlatform } from "./codeBlockActions";
import { useConvFeatures, useConvHost, useConvWorkspace } from "./conversationScope";
import type { MenuEntry } from "./contextMenu";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { copyText, outsideFileMenu } from "./menus";
import type { OpenModifiers } from "./openModifiers";
import type { TurnLink } from "./turnSummary";
import { HOST_FILE_READ_FEATURE } from "./workspace";
import { fileActions } from "./fileActions";

const icon = (Icon: LucideIcon) => createElement(Icon, { size: 14 });

export interface FileActions {
  /** The shown path: workspace-relative inside the root, else as written. */
  display: string;
  abs: string | null;
  /** Side-pane preview (workspace fs/file or host fs-file-read); null when neither can read it. */
  preview: ((mods?: OpenModifiers) => void) | null;
  /** Default click: preview or explain why the path cannot be read. `mods`: Ctrl/⌘ / middle click = a new kept tab (lib/openModifiers). */
  open(el: HTMLElement, mods?: OpenModifiers): void;
  /** 打开方式 entries. */
  menu(change?: { diff(): void; gone: boolean }): MenuEntry[];
}

/** What the summary can do with paths of `sessionId`'s workspace. */
export function useFileActions(sessionId: string): (path: string) => FileActions {
  const { t } = useI18n();
  // The conversation's host (lib/conversationScope).
  const { scope, root } = useConvWorkspace(sessionId);
  const hostRead = useConvFeatures().has(HOST_FILE_READ_FEATURE);
  const hostId = useConvHost();
  const platform = useHostPlatform(hostId);
  const remote = hostId !== LOCAL_HOST_ID;
  return useMemo(() => {
    const source = { hostId, sessionId };
    return (path: string): FileActions => {
      const target = authoredFile(path, { scope, root, source, hostRead, platform });
      const ref = target?.ref;
      const rel = target?.rel ?? null;
      const abs = ref?.abs ?? null;
      const preview = target?.available ? target.open : null;
      const full = abs ?? path;
      const menu: FileActions["menu"] = (change) => {
        const show = preview && !change?.gone ? () => preview() : undefined;
        if (ref && !rel && !change) return outsideFileMenu(ref, full, remote, t, show, hostId);
        return fileActions({
          hostId, path: full, relativePath: rel ?? undefined, line: ref?.line,
          scope: rel && scope ? scope : undefined, zone: show && openInZoneEntry(show),
          preview: show, viewText: show, diff: change?.diff,
        }, t);
      };
      return {
        display: rel ?? path,
        abs,
        preview,
        open: (_el, mods) => void target?.open(mods),
        menu,
      };
    };
  }, [scope, root, hostRead, remote, t, sessionId, hostId, platform]);
}

/** Default click and 打开方式 entries of a picked link. */
export function linkActions(link: TurnLink, files: (path: string) => FileActions, t: ReturnType<typeof useI18n>["t"]): { open(el: HTMLElement, mods?: OpenModifiers): void; menu(): MenuEntry[] } {
  if (link.kind === "web") {
    const browse = () => void api.openExternal(link.target);
    return {
      open: browse,
      menu: () => [
        { label: t("conversation.turnSummary.browser"), icon: icon(ICONS.openExternal), onSelect: browse },
        { label: t("menu.copyLink"), icon: icon(ICONS.copy), onSelect: () => copyText(link.target) },
      ],
    };
  }
  const f = files(link.abs ?? link.target);
  return { open: f.open, menu: f.menu };
}
