// Hooks and helpers shared by the users module's sections (UsersPage, DevicesSection, PeersSection).
import { useState } from "react";
import { shownUserName, USER_OWN_TOKEN_FEATURE, type UserRecord, type UsersList } from "../../../../shared/users";
import { useI18n } from "../../i18n";
import { CLIENT_TOKEN_RENAME_FEATURE } from "../../lib/deviceNames";
import { useHostAccess } from "../../lib/hostAccess";
import { useTargetApi, useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { useApp } from "../../store";
import type { useUsersWrite } from "./hooks";
import { sortedUsers } from "./model";
import { create } from "zustand";
import { ON_PAGE } from "../../lib/listPages";

/** A link to one user (「打开用户」 in a device's details; long lists batch 2): a user among the card's five is on the 用户
 *  card; any other opens 用户 › 全部, which turns to the user's page and opens their editor (once per link: `n`). */
export const useUserReveal = create<{ id: string | null; n: number }>(() => ({ id: null, n: 0 }));

/** Whether the user is on the 用户 card (the owner first, then by name; the first ON_PAGE). */
export const userOnCard = (users: readonly UserRecord[], id: string) => sortedUsers(users).slice(0, ON_PAGE).some((u) => u.id === id);

export function revealUser(id: string): void {
  useUserReveal.setState((s) => ({ id, n: s.n + 1 }));
}

/** Opens one user (a device's 「打开用户」, a project's 「在设置中更改」): on the 用户 card when among its five, else on
 *  用户 › 全部 at their page; either way their editor opens and they are scrolled to (review e86a1cf04 P2-2). From any
 *  page or sub-page: the card is looked for after the page is open, not before. */
export function openUser(users: readonly UserRecord[], id: string): void {
  revealUser(id);
  useApp.getState().openSettings("access", userOnCard(users, id) ? { anchor: USERS_ANCHOR } : { sub: "users" });
}

export type Write = ReturnType<typeof useUsersWrite>;

/** The value of the user selects' 待分配 option. */
export const PENDING = "__pending__";

/** The i18n `t` as model.ts helpers take it. */
export function useT() {
  const { t } = useI18n();
  return (key: string, vars?: Record<string, string | number>) => t(key as never, vars);
}

/** Users as select options (owner first, by the name shown). */
export function userOptions(users: readonly UserRecord[]) {
  return sortedUsers(users).map((u) => ({ value: u.id, label: shownUserName(u) }));
}

/** A user id's shown name in this listing (person_key_in_use refusals). */
export const nameIn = (list: UsersList) => (userId: string) => {
  const user = list.users.find((u) => u.id === userId);
  return user ? shownUserName(user) : userId;
};

/** Remove a device (`DELETE /v2/client-tokens/{id}`): it disconnects and has to pair again. */
export function useRevoke(write: Write) {
  const api = useTargetApi();
  return (tokenId: string, report: (text: string) => void) =>
    write(async () => {
      await api.revokeClientToken(tokenId);
      return { ok: true as const, value: null };
    }, report);
}

/**
 * cutex `client-token-rename`: which device row is being renamed, and the save (`PATCH
 * /v2/client-tokens/{id}`; null clears). `can` is false on an older host (no pencil).
 */
export function useRename(write: Write) {
  const api = useTargetApi();
  const can = useTargetFeatures().has(CLIENT_TOKEN_RENAME_FEATURE);
  const [editing, setEditing] = useState<string | null>(null);
  const save = async (tokenId: string, name: string | null, report: (text: string) => void) =>
    (await write(async () => {
      await api.renameClientToken(tokenId, name);
      return { ok: true as const, value: true };
    }, report)) === true;
  return { can, editing, setEditing, save };
}

/** DOM anchors of the 用户 page's flat lists (settings search, the attention strip, 可见用户 links). */
export const USERS_ANCHOR = "users-list";
export const DEVICES_ANCHOR = "users-devices";
export const PEERS_ANCHOR = "users-peers";

/** The target host's authenticated token; an explicit null means root, not a device. */
export function useOwnTokenId(): string | null {
  const hostId = useTargetHostId();
  const access = useHostAccess(hostId);
  const reportsToken = useTargetFeatures().has(USER_OWN_TOKEN_FEATURE);
  const pairedToken = useApp((s) => s.hosts?.hosts.find((h) => h.id === hostId)?.tokenId);
  // Direct/dev hosts have no stored pairing token. Modern hosts report it themselves;
  // never replace a root/null (or missing modern reply) with stale pairing metadata.
  if (reportsToken || access.token !== undefined) return access.token?.id ?? null;
  return pairedToken ?? null; // Older SSH hosts: keep their explicitly paired token.
}

