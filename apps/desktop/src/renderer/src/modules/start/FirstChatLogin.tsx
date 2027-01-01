import { coreCommand } from "../../../../shared/brand";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DaemonApi, ProfileItem, ProfileLogin } from "../../../../shared/ipc";
import { api } from "../../bridge";
import { btn } from "../../components/Button";
import { OnboardingClaudeRuntime } from "../../components/OnboardingClaudeRuntime";
import { useI18n } from "../../i18n";
import { profileKind } from "../../lib/profileKind";
import { chatProfile, freeName, providers, safeLoginLink } from "./firstChatModel";

const command = `${coreCommand()} human claude account login default`;
type Props = {
  host: DaemonApi; profiles: ProfileItem[]; features: ReadonlySet<string>;
  card: "chatgpt" | "claude"; done: (profile: ProfileItem) => void;
};

export function FirstChatLogin({ host, profiles, features, card, done }: Props) {
  const { t } = useI18n();
  const [failed, fail] = useState(false);
  const [busy, working] = useState(false);
  const [pending, wait] = useState<ProfileLogin | "claude" | null>(null);
  const [manual, explain] = useState(false);
  const [copied, copiedCommand] = useState(false);
  const [loginIssue, setLoginIssue] = useState<"timeout" | "backendRootConflict" | null>(null);
  const signingIn = useRef(false);
  const profile = useRef<ProfileItem | null>(null);
  const epoch = useRef(0);
  useLayoutEffect(() => () => {
    epoch.current++;
    if (signingIn.current) {
      signingIn.current = false;
      void host.cancelDefaultClaudeLogin().catch(() => {});
    }
  }, [host]);

  function run(work: (current: () => boolean) => Promise<void>) {
    const id = ++epoch.current;
    const current = () => epoch.current === id;
    working(true);
    fail(false);
    setLoginIssue(null);
    void work(current).catch(() => { if (current()) { fail(true); wait(null); } })
      .finally(() => { if (current()) working(false); });
  }

  async function open(login: ProfileLogin) {
    const url = safeLoginLink(login.authUrl);
    if (!url) throw new Error("login unavailable");
    await api.openExternal(url);
  }

  async function accept(login: ProfileLogin, current: () => boolean) {
    if (!current()) return;
    if (login.type !== "chatgpt" || login.status !== "succeeded") throw new Error("login incomplete");
    const fresh = await host.getProfile(profile.current!.name);
    if (fresh.id !== profile.current!.id || !fresh.authPresent || profileKind(fresh) !== "chatgpt") throw new Error("login incomplete");
    if (current()) done(fresh);
  }

  function signIn() {
    run(async current => {
      if (card === "claude") {
        // Must be called directly from the button gesture. The main process checks the target again.
        signingIn.current = true;
        explain(false);
        wait("claude");
        const result = await host.startDefaultClaudeLogin().catch(() => false);
        if (!current()) return;
        signingIn.current = false;
        wait(null);
        if (result !== true) {
          if (result === "timeout" || result === "backendRootConflict") setLoginIssue(result);
          explain(true);
        } else if (!await checkClaude(current) && current()) {
          fail(true);
          explain(true);
        }
        return;
      }
      const p = profile.current ?? await chatProfile(host, profiles);
      if (!current()) return;
      profile.current = p;
      const view = await host.profileAccount(p.name);
      if (!current()) return;
      if (view?.account.loggedIn && view.account.authMode === "chatgpt") {
        const fresh = await host.getProfile(p.name);
        if (current() && fresh.id === p.id && fresh.authPresent) done(fresh);
        else throw new Error("login incomplete");
        return;
      }
      const login = view?.activeLogin?.status === "pending" ? view.activeLogin : await host.profileLogin(p.name, { type: "chatgpt" });
      if (!current()) return;
      if (login.type === "chatgpt" && login.status === "pending") {
        wait(login);
        await open(login);
      } else await accept(login, current);
    });
  }

  function stopClaude(manualLogin: boolean) {
    run(async current => {
      signingIn.current = false;
      wait(null);
      await host.cancelDefaultClaudeLogin();
      if (current()) explain(manualLogin);
    });
  }

  async function checkClaude(current: () => boolean) {
    const result = await host.checkClaudeAccount("default");
    if (!current()) return;
    if (!result.ok || result.account.id !== "default" || !result.account.isDefault ||
      result.account.kind !== "subscription" || !result.account.status?.loggedIn) return false;
    const p = profiles.find(p => profileKind(p) === "claude" && (!p.claudeAccount || p.claudeAccount === "default")) ??
      await host.createProfile({ kind: "claude", name: freeName("Claude", profiles.map(p => p.name)), claudeAccount: "default" });
    if (current()) done(p);
    return true;
  }

  useEffect(() => {
    if (!pending || pending === "claude" || busy) return;
    const id = epoch.current;
    let live = true;
    const current = () => live && id === epoch.current;
    let count = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const login = await host.profileLoginStatus(profile.current!.name, pending.loginId);
        if (login.loginId !== pending.loginId) throw new Error("login changed");
        if (login.status !== "pending") return await accept(login, current);
        if (++count >= 150) throw new Error("login timed out");
        if (current()) timer = setTimeout(poll, 2000);
      } catch {
        if (current()) { wait(null); fail(true); }
      }
    };
    timer = setTimeout(poll, 1200);
    return () => { live = false; clearTimeout(timer); };
  }, [pending, busy, host]);

  if (card === "claude" && !features.has("claude-accounts")) return <p role="alert">{t("firstChat.upgrade")}</p>;
  return <div className="space-y-3">
    {loginIssue && <p role="alert">{t(loginIssue === "timeout" ? "firstChat.claudeTimeout" : "firstChat.backendRootConflict")}</p>}
    {failed && <p role="alert">{t("firstChat.loginFailed")}</p>}
    {pending ? <>
      <p role="status">{t("firstChat.pending")}</p>
      <div className="flex flex-wrap gap-2">
        {pending === "claude" ? <>
          <button className={btn()} onClick={() => stopClaude(false)}>{t("firstChat.cancel")}</button>
          <button className={btn({wrap:true})} onClick={() => stopClaude(true)}>{t("firstChat.claudeTerminal")}</button>
        </> : <>
          <button className={btn()} onClick={() => run(() => open(pending))}>{t("firstChat.reopenLogin")}</button>
          <button className={btn()} onClick={() => run(async () => {
            wait(null);
            await host.profileLoginCancel(profile.current!.name, pending.loginId);
          })}>{t("firstChat.cancel")}</button>
        </>}
      </div>
    </> : <button disabled={busy} className={btn({variant:"primary"})} onClick={signIn}>{t("firstChat.signIn", {provider:providers[card]})}</button>}
    {card === "claude" && !pending && <div className="space-y-3">
      {!manual && <button disabled={busy} className={btn({wrap:true})} onClick={() => explain(true)}>{t("firstChat.claudeTerminal")}</button>}
      {manual && <>
        <p className="text-sm text-muted">{t("firstChat.claudeManual")}</p>
        <code className="block select-text break-all rounded-lg bg-surface-2 p-3">{command}</code>
        <button className={btn()} onClick={() => void navigator.clipboard.writeText(command).then(() => copiedCommand(true), () => copiedCommand(false))}>
          {t(copied ? "firstChat.copied" : "firstChat.copy")}
        </button>
      </>}
      <button disabled={busy} className={btn()} onClick={() => run(async current => {
        if (!await checkClaude(current) && current()) { fail(true); explain(true); }
      })}>{t("firstChat.check")}</button>
      {failed && <OnboardingClaudeRuntime />}
    </div>}
  </div>;
}
