// 检查登录 (profile card, claude-peer-quota 2026-12-16): this host's Claude 账号 section, scrolled to the account with
// its existing 登录 / 重新登录 guide open. Nothing starts a login by itself; the owner runs the guide's command.
import { useApp } from "../store";
import { claudeAccountAnchor } from "./claudeAccounts";
import { requestSettingsReveal } from "./settingsSearchView";

export function openClaudeAccountLogin(accountId: string): void {
  useApp.getState().openSettings("profiles");
  requestSettingsReveal(claudeAccountAnchor(accountId));
}
