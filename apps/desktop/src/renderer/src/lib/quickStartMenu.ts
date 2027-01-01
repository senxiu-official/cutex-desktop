// 快速启动's menu (sidebar v5, design 040 §4.1): start a quick chat on the default profile or on another one of the
// focus host's (in the owner's profile order, lib/profileOrder). Opened below a window-bar icon — 快速启动's and
// 新建智能体's right-click (`NavItem.menu`). Nothing when the focus host cannot create sessions.
// A menu never waits on a load (owner 2026-12-16): it opens at once on the last account list (lib/profileSnapshot)
// and asks again behind it; never listed yet, it shows 加载中… under 快速启动 and fills in while still open.
import { createElement } from "react";
import { EntityIcon } from "../components/EntityIcon";
import { translate as t } from "../i18n";
import { menuOpenFrom, openMenuFrom, type MenuEntry } from "./contextMenu";
import { modelName } from "./modelDisplay";
import { applyProfileOrder, profileOrderOf } from "./profileOrder";
import { cachedProfileList, loadProfileList, type ProfileList } from "./profileSnapshot";
import { useApp } from "../store";

const OWNER = "quick-start";

/** The menu on `list` (null: not listed yet — `failed` says why it could not be). */
function entries(list: ProfileList | null, failed?: string): MenuEntry[] {
  const head: MenuEntry[] = [{ label: t("quick-chats.nav"), onSelect: () => void useApp.getState().newQuickChat() }, "separator"];
  if (!list) return [...head, { label: failed ? t("quick-chats.profilesFailed", { error: failed }) : t("common.loading"), note: true, disabled: true, onSelect: () => {} }];
  return [
    ...head,
    ...applyProfileOrder(list.profiles ?? [], profileOrderOf()).map((p) => ({
      label: p.name,
      icon: createElement(EntityIcon, { entity: { kind: "profile", profile: p } }),
      hint: p.name === list.defaultProfile || p.id === list.defaultProfile ? t("quick-chats.defaultProfile") : p.model ? modelName(p.model, null, p.id) : undefined,
      onSelect: () => void useApp.getState().newQuickChat(p.id),
    })),
  ];
}

export function openQuickStartMenu(anchor: HTMLElement): void {
  const app = useApp.getState();
  if (!app.features.has("human-create-session")) return;
  const cached = cachedProfileList();
  openMenuFrom(anchor, entries(cached), { owner: OWNER });
  const fresh = loadProfileList();
  if (cached) return void fresh.catch(() => {});
  // Fill in the open menu (only if it is still this one).
  void fresh.then(
    (list) => menuOpenFrom(anchor, OWNER) && openMenuFrom(anchor, entries(list ?? { defaultProfile: null, profiles: [] }), { owner: OWNER, toggle: false }),
    (error: unknown) => menuOpenFrom(anchor, OWNER) && openMenuFrom(anchor, entries(null, error instanceof Error ? error.message : String(error)), { owner: OWNER, toggle: false }),
  );
}
