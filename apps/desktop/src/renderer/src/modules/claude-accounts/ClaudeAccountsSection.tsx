// Settings → Profile → Claude 账户 (cutex claude-accounts; owner 2026-10-10: a section after the
// profile list, not a page of its own): the host's Claude accounts — the shared default home,
// subscription logins and API accounts — with their status, bound profiles, agents and quota.
// Add / rename / remove go through cutex; logging in happens in a terminal on the host (the guide shows
// the command, 完成 asks cutex for the status). An API key is typed here write-only or stored from a
// terminal (owner 2026-10-27, docs/design/042); the desktop never reads one back, and nothing here moves agents or
// profiles between accounts (decision 8). The add flow and the guides are AccountFlow.tsx.
import { Tag } from "../../components/Tag";
import { isImeComposing } from "../../lib/ime";
import { useEffect, useState } from "react";
import { ComponentNotice } from "../../components/ComponentCard";
import { CLAUDE_RUNTIME_COMPONENT } from "../../lib/componentCard";
import { KeyRound, Pencil, UserRound } from "lucide-react";
import { claudeAccountLabel, type ClaudeAccount, type ClaudeAccountKind, type ClaudeAccountQuota } from "../../../../shared/claudeAccounts";
import type { CutexRefusal } from "../../../../shared/ipc";
import { GaugeChip } from "../../components/GaugeBar";
import { AddButton, ArmedRemove, Button, ErrorNote, IconButton, Loading, Notice, RefreshButton, Section, SettingsGroup, TextInput, type SettingsRowDecoration } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { formatAbsolute, formatWhen, useClock } from "../../lib/time";
import { formatTokens } from "../../lib/usage";
import { services } from "../app";
import { CLAUDE_ACCOUNT_ROW_ANCHOR, CLAUDE_ACCOUNTS_SECTION, CLAUDE_API_ACCOUNT_ADD_ANCHOR, claudeAccountAnchor, knownLoggedIn, sortClaudeAccounts } from "../../lib/claudeAccounts";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useOnSettingsReveal, useOnSettingsRevealPrefix } from "../../lib/settingsSearchView";
import { AccountGuide, AddForm } from "./AccountFlow";
import { accountsNeedingAttention, accountState, accountSummary, checkedAtSeconds, formatCost, needsTerminal, quotaNote, STATE_TONE, type AccountState, type StateTone } from "./accountView";
import { errorText, useAccountTitle, useRefusalText } from "./hooks";
import { useLongList } from "../../lib/longList";
import { FilterNone, LongListBar } from "../../components/LongListBar";

const NO_ACCOUNTS: readonly ClaudeAccount[] = [];
/** An account's state word (its tag; the list's filter matches it too). */
const accountStateWord = (t: ReturnType<typeof useI18n>["t"], state: AccountState): string => t(`claude-accounts.state.${state}` as MessageKey);
import { useClaudeAccounts } from "./useClaudeAccounts";
import { useTargetApi, useTargetHostId } from "../../lib/targetHost";
import { EntityIcon } from "../../components/EntityIcon";
import { ClaudeTokenHintLine } from "../../components/ClaudeTokenHint";
import { SettingsDisclosureRow } from "../../components/settings/SettingsDisclosureRow";

const TONE_TAG: Record<StateTone, string> = {
  ok: "bg-ok/15 text-ok-text",
  warn: "bg-warn/15 text-warn",
  danger: "bg-danger/15 text-danger",
  muted: "bg-surface-2 text-subtle",
};
const TAG = "inline-flex h-4 shrink-0 items-center rounded px-1 text-caption/[inherit] whitespace-nowrap";

/** The `settings.section` body (its anchor is the item id, set by `<SettingsSections>`). */
export function ClaudeAccountsSection() {
  // Keyed by host: switching hosts starts over (no late reply from the previous host lands here).
  const hostId = useTargetHostId();
  return <AccountsSection key={hostId} hostId={hostId} />;
}

// Collapsed by default (owner 2026-10-10); the choice is this viewer's convenience, kept in localStorage.
const OPEN_KEY = "cutex-desktop.claude-accounts.open";
function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === "1";
  } catch {
    return false;
  }
}
function writeOpen(open: boolean): void {
  try {
    localStorage.setItem(OPEN_KEY, open ? "1" : "0");
  } catch {
    /* private window / blocked storage: stays per session */
  }
}

function AccountsSection({ hostId }: { hostId: string }) {
  const { t } = useI18n();
  const data = useClaudeAccounts();
  const titleOf = useAccountTitle();
  const [open, setOpen] = useState(readOpen);
  const toggle = (next: boolean) => (setOpen(next), writeOpen(next));
  // 管理账户 in the profile editor and settings search land here: open without changing the saved choice.
  useOnSettingsReveal(CLAUDE_ACCOUNTS_SECTION, () => setOpen(true));
  /** The open add form's kind (the button that opened it). */
  const [adding, setAdding] = useState<ClaudeAccountKind | null>(null);
  // At most one guide open (login or key, by the account's kind).
  const [guide, setGuide] = useState<string | null>(null);
  useOnSettingsReveal(CLAUDE_API_ACCOUNT_ADD_ANCHOR, () => { setOpen(true); setAdding("api"); setGuide(null); });
  // 检查登录 on a profile card: this account's row with its existing login guide open (nothing starts by itself).
  // Each locate (and each new account) asks once for its row to be shown (review ebc9fe134): the body clears a query
  // that hides it when the row is there, then the request is done — a later query or re-render is left alone.
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const revealAccount = (id: string) => setReveal((r) => ({ id, n: (r?.n ?? 0) + 1 }));
  useOnSettingsRevealPrefix(CLAUDE_ACCOUNT_ROW_ANCHOR, (anchor) => { const id = anchor.slice(CLAUDE_ACCOUNT_ROW_ANCHOR.length); setOpen(true); setAdding(null); setGuide(id); revealAccount(id); });
  const addDisabled = adding !== null || !data.list;
  const add = (kind: ClaudeAccountKind) => (setOpen(true), setAdding(kind));
  const sorted = data.list ? sortClaudeAccounts(data.list) : null;
  const attention = sorted ? accountsNeedingAttention(sorted) : 0;
  return (
    <Section
      title={t("claude-accounts.section")}
      hint={t("claude-accounts.sectionHintKeys")}
      actions={
        <>
          <RefreshButton onClick={() => data.load()} pending={data.loading} />
          <AddButton disabled={addDisabled} onClick={() => add("api")}>
            {t("claude-accounts.addApi")}
          </AddButton>
          <AddButton primary disabled={addDisabled} onClick={() => add("subscription")}>
            {t("claude-accounts.addSubscription")}
          </AddButton>
        </>
      }
    >
      {/* Claude agents need the claude-runtime component on this host (components spec v2 §5). */}
      <ComponentNotice name={CLAUDE_RUNTIME_COMPONENT} hostId={hostId} className="mb-2" />
      <SettingsDisclosureRow
        title={sorted ? t("claude-accounts.collapsedCount" as MessageKey, { n: sorted.length }) : t("claude-accounts.section")}
        summary={sorted ? sorted.map(titleOf).join(" · ") : undefined}
        status={data.error || (attention > 0 ? t("claude-accounts.collapsedAttention", { n: attention }) : !sorted ? "…" : undefined)}
        attention={!!data.error || attention > 0}
        open={open}
        onOpenChange={toggle}
      >
        <AccountsBody data={data} adding={adding} setAdding={setAdding} guide={guide} setGuide={setGuide} sorted={sorted} reveal={reveal} onReveal={revealAccount} onRevealed={(n) => setReveal((r) => (r && r.n === n ? null : r))} />
      </SettingsDisclosureRow>
    </Section>
  );
}

/** A pending 「show this account's row」 (`n`: which request, so a newer one is not dropped). */
interface Reveal { id: string; n: number }

function AccountsBody({ data, adding, setAdding, guide, setGuide, sorted, reveal, onReveal, onRevealed }: {
  reveal: Reveal | null;
  onReveal(id: string): void;
  onRevealed(n: number): void;
  data: ReturnType<typeof useClaudeAccounts>;
  adding: ClaudeAccountKind | null;
  setAdding(kind: ClaudeAccountKind | null): void;
  guide: string | null;
  setGuide(id: string | null): void;
  sorted: ClaudeAccount[] | null;
}) {
  const { t } = useI18n();
  const titleOf = useAccountTitle();
  // 长列表 C (docs/ui/long-list.md): a filter once long on the account's name and state; order unchanged.
  const search = useLongList(sorted ?? NO_ACCOUNTS, { page: Infinity, text: (a) => [
    titleOf(a), a.label, a.id, accountStateWord(t, accountState(a)),
    // The row's kind tag and its summary (email, organisation, plan; an API account's domain and key variable; review baad8760d).
    t(a.kind === "api" ? "claude-accounts.kind.api" : "claude-accounts.kind.subscription"), ...accountSummary(a),
  ] });
  // An account located from a profile card, or just made, shows its row: once it is listed, a query that hides it goes
  // (review baad8760d, ebc9fe134). Only that request clears the query; it is done once handled.
  const { query, setQuery, matched } = search;
  useEffect(() => {
    if (!reveal || !sorted?.some((a) => a.id === reveal.id)) return;
    if (query.trim() && !matched.some((a) => a.id === reveal.id)) setQuery("");
    onRevealed(reveal.n);
  }, [reveal, sorted]); // eslint-disable-line react-hooks/exhaustive-deps -- a pending request, checked when the list changes
  return (
    <>
      {adding && (
        <div id={adding === "api" ? settingsAnchorId(CLAUDE_API_ACCOUNT_ADD_ANCHOR) : undefined}>
        <AddForm
          key={adding}
          kind={adding}
          onCancel={() => setAdding(null)}
          onCreated={(account) => {
            data.put(account);
            setAdding(null);
            // A key typed in the form is already stored: no guide needed.
            if (!(account.kind === "api" && account.api?.apiKeyPresent)) setGuide(account.id);
            onReveal(account.id);
          }}
        />
        </div>
      )}
      {!data.list && !data.error && !data.unsupported && <Loading rows={3} />}
      {data.unsupported && <Notice>{t("claude-accounts.unsupported")}</Notice>}
      {sorted && (
      <>
      <LongListBar list={search} />
      {search.query && sorted.length > 0 && !search.matched.length && <FilterNone />}
      {search.matched.map((account) => (
        <SettingsGroup key={account.id} agents="next" source="host">{decoration => <AccountRow
          decoration={decoration}
          account={account}
          quota={data.quotas[account.id]}
          guideOpen={guide === account.id}
          onGuide={(open) => setGuide(open ? account.id : null)}
          onChanged={(next) => {
            data.put(next);
            void data.loadQuota(next);
          }}
          onRemoved={() => {
            data.drop(account.id);
            if (guide === account.id) setGuide(null);
          }}
          onStale={() => void data.load()}
        />}</SettingsGroup>
      ))}
      </>
      )}
      {data.error && <ErrorNote>{data.error}</ErrorNote>}
    </>
  );
}

interface RowProps {
  decoration: SettingsRowDecoration;
  account: ClaudeAccount;
  quota: ClaudeAccountQuota | null | undefined;
  guideOpen: boolean;
  onGuide(open: boolean): void;
  onChanged(account: ClaudeAccount): void;
  onRemoved(): void;
  /** The account vanished or the list is out of date: reload it. */
  onStale(): void;
}

function AccountRow({ decoration, account: a, quota, guideOpen, onGuide, onChanged, onRemoved, onStale }: RowProps) {
  const api = useTargetApi();
  const { t, locale } = useI18n();
  const now = useClock();
  const refusalText = useRefusalText();
  const titleOf = useAccountTitle();
  const [busy, setBusy] = useState<null | "check" | "rename" | "remove">(null);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const state = accountState(a);
  const api_ = a.kind === "api";
  const summary = accountSummary(a);
  const checked = checkedAtSeconds(a);
  const title = titleOf(a);

  const refused = (error: CutexRefusal) => {
    setProblem(refusalText(error));
    if (error.code === "claude_account_not_found") onStale();
  };
  const check = async () => {
    setBusy("check");
    setProblem(null);
    try {
      const r = await api.checkClaudeAccount(a.id);
      if (r.ok) onChanged(r.account);
      else refused(r.error);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(null);
    }
  };
  const rename = async () => {
    const label = claudeAccountLabel(draft);
    if (!label) return setProblem(t("claude-accounts.form.badLabel"));
    if (label === a.label) return setRenaming(false);
    setBusy("rename");
    setProblem(null);
    try {
      const r = await api.renameClaudeAccount(a.id, label);
      if (r.ok) {
        onChanged(r.account);
        setRenaming(false);
      } else refused(r.error);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    setBusy("remove");
    setProblem(null);
    try {
      const r = await api.deleteClaudeAccount(a.id);
      if (r.ok) {
        services.ui.notice(r.removed.keptHome ? t("claude-accounts.removed", { label: title, home: r.removed.keptHome }) : t("claude-accounts.removedPlain", { label: title }));
        onRemoved();
      } else refused(r.error);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  const Icon = api_ ? KeyRound : UserRound;
  const terminalLabel: MessageKey = api_ ? (state === "keyReady" ? "claude-accounts.replaceKey" : "claude-accounts.setKey") : state === "loggedIn" ? "claude-accounts.relogin" : "claude-accounts.login";
  const detail = [...summary, ...(!summary.length && a.isDefault ? [t("claude-accounts.defaultHint")] : []), ...(checked && !api_ ? [t("claude-accounts.checkedAt", { time: formatWhen(checked, now, locale) })] : [])];
  return (
    <div {...decoration.attributes} id={settingsAnchorId(claudeAccountAnchor(a.id))} className="-mx-4 border-b border-border px-4 py-2.5 last:border-b-0">
      <div className="flex min-h-7 items-center gap-2.5">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${a.isDefault ? "bg-accent/12 text-accent" : "bg-surface-2 text-muted"}`}>
          <Icon size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5 text-sm">
            {renaming ? (
              <>
                <TextInput
                  autoFocus
                  width="w-48"
                  label={t("claude-accounts.rename")}
                  value={draft}
                  maxLength={64}
                  disabled={busy === "rename"}
                  onChange={(v) => (setDraft(v), setProblem(null))}
                  onKeyDown={(e) => {
                    if (isImeComposing(e)) return;
                    if (e.key === "Enter") void rename();
                    if (e.key === "Escape") (e.preventDefault(), setRenaming(false), setProblem(null));
                  }}
                />
                <Button primary disabled={busy === "rename" || !draft.trim()} onClick={() => void rename()}>
                  {t("settings.save")}
                </Button>
                <Button onClick={() => (setRenaming(false), setProblem(null))}>{t("dialog.cancel")}</Button>
              </>
            ) : (
              <span className="truncate" title={a.home ?? undefined}>
                {title}
              </span>
            )}
            {decoration.marker}
            <Tag data-claude-account-kind={api_ ? "api" : "subscription"}>{t(api_ ? "claude-accounts.kind.api" : "claude-accounts.kind.subscription")}</Tag>
            <StateTag state={state} />
          </div>
          {detail.length > 0 && (
            <div className="truncate text-xs text-subtle" title={detail.join(" · ")}>
              {detail.join(" · ")}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button disabled={busy !== null} title={t(api_ ? "claude-accounts.checkKeyHint" : "claude-accounts.checkHint")} onClick={() => void check()}>
            {busy === "check" ? <span className="animate-pulse">{t("claude-accounts.check")}</span> : t("claude-accounts.check")}
          </Button>
          <Button primary={needsTerminal(state) && !guideOpen} onClick={() => onGuide(!guideOpen)}>
            {t(terminalLabel)}
          </Button>
          {!a.isDefault && (
            <>
              <IconButton label={t("claude-accounts.rename")} disabled={busy !== null || renaming} onClick={() => (setDraft(a.label ?? ""), setRenaming(true), setProblem(null))}>
                <Pencil size={14} />
              </IconButton>
              <ArmedRemove title={a.removable ? t("claude-accounts.remove") : t("claude-accounts.removeBlocked")} disabled={busy !== null || !a.removable} onRemove={() => void remove()} />
            </>
          )}
        </div>
      </div>
      <div className="mt-1 space-y-1.5 pl-[2.375rem]">
        {state === "error" && a.status?.error && (
          <p className="truncate text-xs text-danger" title={a.status.error}>
            {a.status.error}
          </p>
        )}
        <UsedBy account={a} />
        <QuotaLine quota={quota} loggedIn={knownLoggedIn(a)} />
        {guideOpen && <AccountGuide account={a} onChecked={onChanged} onClose={() => onGuide(false)} />}
        {problem && <ErrorNote>{problem}</ErrorNote>}
      </div>
    </div>
  );
}

function StateTag({ state }: { state: AccountState }) {
  const { t } = useI18n();
  return <span className={`${TAG} ${TONE_TAG[STATE_TONE[state]]}`}>{accountStateWord(t, state)}</span>;
}

/** Bound profiles (open their editor) and how many agents run on the account. */
export function UsedBy({ account: a }: { account: ClaudeAccount }) {
  const { t } = useI18n();
  // A bound Profile with its own avatar on this host (docs/ui/identity.md B3): the account's key icon does not stand for it.
  const hostId = useTargetHostId();
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
      <span className="text-subtle">{t("claude-accounts.profiles")}</span>
      {a.profiles.length === 0 ? (
        <span className="text-subtle">{t("claude-accounts.noProfiles")}</span>
      ) : (
        a.profiles.map((p) => (
          <button
            key={p.id}
            title={t("claude-accounts.openProfile", { name: p.name })}
            onClick={() => services.ui.openSettings("profiles", { profile: p.name })}
            data-account-profile={p.id}
            className="inline-flex max-w-44 min-w-0 items-center gap-1 rounded bg-surface-2 py-px pr-1.5 pl-0.5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
          >
            <EntityIcon entity={{ kind: "profile", ref: p.id, hostId }} />
            <span className="min-w-0 truncate">{p.name}</span>
          </button>
        ))
      )}
      <span className="text-subtle">·</span>
      <span className={a.sessions.active ? "" : "text-subtle"}>{a.sessions.active ? t("claude-accounts.agents", { active: a.sessions.active, online: a.sessions.online }) : t("claude-accounts.noAgents")}</span>
    </div>
  );
}

/** 5h / 7d windows of a subscription account, or the ledger totals of an API account. */
function QuotaLine({ quota, loggedIn }: { quota: ClaudeAccountQuota | null | undefined; loggedIn: boolean | null }) {
  const { t } = useI18n();
  if (!quota) return null;
  // The access token is missing or expired (owner 2026-12-17): one explanation instead of cutex's English error (on hover).
  const token = quota.kind === "windows" && quota.tokenProblem ? <ClaudeTokenHintLine hint={{ problem: quota.tokenProblem, raw: quota.tokenRaw ?? "" }} loggedIn={loggedIn} /> : null;
  if (quota.kind === "apiUsage") {
    const u = quota.apiUsage;
    if (!u) return null;
    const windows = [
      ["claude-accounts.usage.today", u.today],
      ["claude-accounts.usage.week", u.last7Days],
      ["claude-accounts.usage.month", u.last30Days],
    ] as const;
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
        <span className="text-subtle">{t("claude-accounts.usage")}</span>
        {windows.map(([key, w]) => (
          <span key={key} className="text-muted" title={t("claude-accounts.usage.turns", { n: w.turns })}>
            {t(key)} <span className="text-foreground">{w.estimatedCost !== null ? formatCost(w.estimatedCost, u.currency) : w.total > 0 ? t("claude-accounts.usage.unpriced") : formatCost(0, u.currency)}</span>
            {w.total > 0 && <span className="text-subtle"> · {formatTokens(w.total)}</span>}
          </span>
        ))}
      </div>
    );
  }
  const note = quotaNote(quota);
  const noteText = note ? (note.error !== undefined ? t(note.key, { error: note.error }) : t(note.key)) : "";
  // r295 credential notes: when it expires / expired, and that Claude refreshes it (or 重新登录 on the row).
  const noteTitle = note?.at !== undefined ? [noteText, note.at ? t("claude-accounts.loginAt", { time: formatAbsolute(note.at) }) : null, t("claude-accounts.loginHint")].filter(Boolean).join("\n") : noteText;
  const noteTone = note?.tone === "warn" ? "text-warn" : "text-subtle";
  if (!quota.gauges.length) {
    return token ?? (
      <p className={`truncate text-xs ${noteTone}`} title={noteTitle}>
        {noteText}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-1.5">
      {quota.gauges.map((g) => (
        <GaugeChip key={g.id} gauge={g} />
      ))}
      {token ? <div className="basis-full">{token}</div> : note && (
        <span className={`self-center truncate text-xs ${noteTone}`} title={noteTitle}>
          {noteText}
        </span>
      )}
    </div>
  );
}
