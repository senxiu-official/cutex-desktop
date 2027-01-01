// Settings → Profiles overview: one roomy card per profile (people keep a handful, not dozens);
// click → its detail page.
//   [avatar + provider mark]  name · 默认 · ⚠ problems                     agents in use · ⋯
//                             kind · plan   │ 模型  glm-5 · high · 256K
//                                           │ 行为  可中途切换 · 需我批准      (narrow card: model joins line 2)
//   ───────────────────────────────────────────────────────────────────────────────────────
//   5h ▬▬▬▬▬▬▬▬ 62%  2h17m      7d ▬▬▬ 18%  2d21h       (two a row; balances as text)
// The 模型 value is a button when the default model can be changed here (lib/profileDefaultModel):
// it opens the profile's model list (+ 推理强度) and saves the pick at once.
// Every part always takes its height, so a card never grows when its quota arrives.
// Width breakpoints come from lib/sizeFlags (`data-md` / `data-lg` / `data-wide` on the card,
// `group-data-[…]/profile:`), not from a CSS size container: a quota refresh re-renders every card
// in one commit, the pattern that left Chromium size containers' children without layout boxes.
import type { KeyboardEvent, MouseEvent } from "react";
import type { ProfileItem, QuotaGauge } from "../../../../shared/ipc";
import { useI18n, type MessageKey } from "../../i18n";
import { ARMED_BUTTON, ARMED_FRAME } from "../../lib/armedConfirm";
import { useUiPrefs } from "../../lib/prefs";
import { useModelName } from "../../lib/modelDisplay";
import { headerExtras, contextLabel, profileKindLabel, profileProblems, profileRules } from "../../lib/profileCards";
import { cachedProfile } from "../../lib/profileSnapshot";
import { useProfilePresets } from "../../lib/useProfilePresets";
import { sessionsUsingProfile } from "../../lib/profileKind";
import { formatBalance, gaugeShortLabel, observedClock, quotaFill, quotaTextKey, resetsInCompact, type QuotaView } from "../../lib/quota";
import { quotaAge, useCardQuota, type CardQuota, type LocalQuotaReason, type PeerSource } from "../../lib/quotaPeer";
import { openClaudeAccountLogin } from "../../lib/claudeAccountNav";
import { claudeTokenHintKey } from "../../lib/claudeTokenHint";
import { knownLoggedIn, storedClaudeAccount } from "../../lib/claudeAccounts";
import { useClaudeAccountList } from "../../lib/useClaudeAccountList";
import { CLAUDE_ACCOUNTS_FEATURE } from "../../../../shared/claudeAccounts";
import { featuresOf, useApp } from "../../store";
import { profileColor } from "../../lib/profileLook";
import { dataFlags, useSizeFlags, widthAtLeast } from "../../lib/sizeFlags";
import { Avatar } from "../Avatar";
import { GaugeBar } from "../GaugeBar";
import { SettingsGroup } from "./Form";
import { ProfileAvatar } from "../ProfileAvatar";
import { useTargetHostId, useTargetQuotas, useTargetSelect, useTargetSidebar } from "../../lib/targetHost";
import { Tag } from "../../components/Tag";
import { ProfileAccountBadge } from "../ProfileAccountBadge";
import { ProfileLinkedAppearance } from "../ProfileLinkedAppearance";
import { ProfileAgentsButton } from "./ProfileAgentsButton";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";

/** Agent pictures shown before the count. */
const STACK = 4;

/** Card widths (content box): gauges two a row (28rem), reset times (32rem), the middle 模型 / 行为 column (34rem). */
const CARD_SIZES = { md: widthAtLeast(28), lg: widthAtLeast(32), wide: widthAtLeast(34) } as const;

function CardGauge({ gauge: g, view, from }: { gauge: QuotaGauge; view: QuotaView; from?: PeerSource }) {
  const { t } = useI18n();
  const fill = quotaFill(g, view);
  const reset = resetsInCompact(g.resetAt);
  return (
    <span data-quota-borrowed={from?.hostId} className={`flex h-5 min-w-0 items-center gap-2 tabular-nums ${g.stale ? "opacity-60" : ""}`} title={from ? peerText(t, from, null) : (g.error ?? undefined)}>
      <span className="w-14 shrink-0 truncate text-subtle" title={gaugeShortLabel(g)}>{gaugeShortLabel(g)}</span>
      {g.kind === "balance" ? (
        <span className="text-foreground">{formatBalance(g.balance)}</span>
      ) : fill === null ? (
        <span className="text-muted">—</span>
      ) : (
        <>
          <GaugeBar ratio={fill} view={view} gauge={g} className="h-1.5 min-w-10 flex-1" />
          <span className="min-w-9 shrink-0 text-right text-foreground">{t(quotaTextKey(view), { percent: Math.round(fill * 100) })}</span>
          <span className="hidden w-[6.5ch] shrink-0 whitespace-nowrap text-subtle group-data-[lg]/profile:inline">{reset}</span>
        </>
      )}
      {g.error && <span className="text-danger">!</span>}
    </span>
  );
}

function localReasonText(t: ReturnType<typeof useI18n>["t"], reason: LocalQuotaReason): string {
  switch (reason.kind) {
    // The access token (owner 2026-12-17): the same explanation as everywhere else (lib/claudeTokenHint).
    case "expiredLogin":
    case "loginRequired": return t(claudeTokenHintKey(null));
    case "error": return t("settings.profile.quota.local.error", { reason: reason.text });
    case "stale": return reason.observedAt ? t("settings.profile.quota.local.stale", { time: observedClock(reason.observedAt) }) : t("settings.profile.quota.local.none");
    case "pastReset": return t("settings.profile.quota.local.pastReset");
    case "missing": return t("settings.profile.quota.local.missing", { windows: reason.windows.join(" · ") });
    case "none": return t("settings.profile.quota.local.none");
  }
}

/** 「刚刚」 only when the reading is known to be under a minute old. */
function ageText(t: ReturnType<typeof useI18n>["t"], observedAt: number): string {
  const age = quotaAge(observedAt, Date.now());
  const n = age.slice(0, -1);
  if (age === "<1m") return t("settings.profile.quota.age.now");
  return age.endsWith("d") ? t("settings.profile.quota.age.d", { n }) : age.endsWith("h") ? t("settings.profile.quota.age.h", { n }) : t("settings.profile.quota.age.m", { n });
}

/** 「来自 Remote · 3 分钟前」, with the windows when only some are borrowed. */
function peerText(t: ReturnType<typeof useI18n>["t"], from: PeerSource, windows: string[] | null): string {
  const age = ageText(t, from.observedAt);
  return windows ? t("settings.profile.quota.peerFromWindows", { windows: windows.join(" · "), host: from.hostName, age }) : t("settings.profile.quota.peerFrom", { host: from.hostName, age });
}

/** Other hosts' readings of the same account (host and age), and this host's own reason beside them. */
function PeerQuotaLine({ quota }: { quota: CardQuota }) {
  const { t } = useI18n();
  // The login problem has its own line.
  const reason = quota.localReason && quota.localReason.kind !== "loginRequired" && quota.localReason.kind !== "expiredLogin" && !(quota.localReason.kind === "error" && !quota.localReason.text) ? quota.localReason : null;
  if (!quota.peers.length && !reason) return null;
  const stop = (e: MouseEvent) => e.stopPropagation();
  return (
    <span className="col-span-full flex min-w-0 flex-wrap items-center gap-x-3 text-subtle">
      {quota.peers.map((p) => <span key={p.hostId} data-quota-peer={p.hostId}>{peerText(t, p, p.windows)}</span>)}
      {reason && <span data-quota-local-reason="" className="min-w-0 truncate text-warn" title={localReasonText(t, reason)}>{localReasonText(t, reason)}</span>}
      {quota.retry && (
        <button type="button" data-quota-retry="" onClick={(e) => (stop(e), quota.retry!())} onKeyDown={(e) => e.stopPropagation()} className="rounded px-1 -mx-1 text-muted hover:bg-surface-2 hover:text-foreground">
          {t("settings.profile.quota.retry")}
        </button>
      )}
    </span>
  );
}

/** This host's Claude login problem, on the card's front even when another host's reading fills the gauges. */
function ClaudeLoginLine({ quota, item }: { quota: CardQuota; item: ProfileItem }) {
  const { t } = useI18n();
  const targetHost = useTargetHostId();
  const managed = useApp((s) => featuresOf(s, targetHost).has(CLAUDE_ACCOUNTS_FEATURE));
  // This host's last login check of the bound account, read only while the line shows (the 账户 select's list).
  const { list } = useClaudeAccountList(managed && !!quota.login);
  if (!quota.login) return null;
  const account = list?.find((a) => a.id === storedClaudeAccount(item));
  // The access token is missing or expired (owner 2026-12-17): the shared explanation; cutex's words on hover, and
  // 检查登录 for an account that really is logged out (then no refresh promise: r49 review).
  const text = t(claudeTokenHintKey(account ? knownLoggedIn(account) : null));
  const hint = t("settings.profile.quota.login.checkHint");
  const raw = quota.loginRaw ? `\n${t("claudeQuota.tokenRaw", { raw: quota.loginRaw })}` : "";
  return (
    <span data-quota-login={quota.login} data-claude-token-hint={quota.login === "required" ? "missing" : "expired"} className="col-span-full flex min-w-0 items-start gap-2 text-subtle">
      <Icon name="info" size="xs" inline className="mt-px shrink-0" />
      <span className="min-w-0" title={`${text}${raw}`}>{text}</span>
      <button
        type="button"
        data-quota-check-login=""
        disabled={!managed}
        title={managed ? hint : t("settings.profile.quota.login.unmanaged")}
        onClick={(e) => (e.stopPropagation(), openClaudeAccountLogin(storedClaudeAccount(item)))}
        onKeyDown={(e) => e.stopPropagation()}
        className="ml-auto shrink-0 rounded px-1.5 text-muted hover:bg-surface-2 hover:text-foreground disabled:text-subtle disabled:hover:bg-transparent"
      >
        {t("settings.profile.quota.login.check")}
      </button>
    </span>
  );
}

export function ProfileCard({ item, isDefault, armed, deleting, onOpen, onMenu, onConfirmDelete, onModelMenu }: {
  item: ProfileItem;
  isDefault: boolean;
  /** Delete armed (lib/armedConfirm): red frame, the ⋯ turns into the confirming button. */
  armed: boolean;
  deleting: boolean;
  onOpen(): void;
  /** ⋯ button (anchored) or right-click (at the pointer). */
  onMenu(at: { el: HTMLElement } | { x: number; y: number }): void;
  onConfirmDelete(): void;
  /** Default-model picker anchored at the 模型 value; absent = the value is read-only. */
  onModelMenu?(el: HTMLElement): void;
}) {
  const { t } = useI18n();
  const localGauges = useTargetQuotas()[item.name];
  const targetHost = useTargetHostId();
  // Display only: a peer host's reading when this host's is unusable; decisions keep localGauges.
  const quota = useCardQuota(targetHost, item);
  const gauges = quota.gauges;
  const sidebar = useTargetSidebar();
  const select = useTargetSelect();
  const view = useUiPrefs().quotaView;
  const presets = useProfilePresets();
  const problems = profileProblems(item, localGauges);
  const agents = sessionsUsingProfile(sidebar?.active ?? [], item);
  const kindLabel = profileKindLabel(item, t("agent-config.profile.preset.custom"), presets);
  // The plan label is shown only when it adds a name (a DeepSeek profile's default plan label is 「DeepSeek」 again).
  const kindLine = [kindLabel, headerExtras(kindLabel, item.planLabel ?? null, null).plan].filter(Boolean).join(" · ");
  const modelName = useModelName();
  // The default model under its display name (Settings → 通用 → 模型显示名); the tooltip keeps the raw id.
  const modelShown = item.model ? modelName(item.model, null, item.id) : null;
  const model = [modelShown, item.modelReasoningEffort, contextLabel(item.modelContextWindow)].filter(Boolean).join(" · ");
  const modelTitle = item.model && modelShown !== item.model ? `${model} (${item.model})` : model;
  const rules = profileRules(item, cachedProfile(item.name, targetHost)?.detail ?? null).map((r) => t(`settings.profile.rule.${r}` as MessageKey));
  const [sizeRef, size] = useSizeFlags(CARD_SIZES);
  const stop = (e: MouseEvent) => e.stopPropagation();
  const onKey = (e: KeyboardEvent) => {
    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) (e.preventDefault(), onOpen());
  };
  return (
    <div
      ref={sizeRef}
      {...dataFlags(size)}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={onKey}
      onContextMenu={(e) => (e.preventDefault(), onMenu({ x: e.clientX, y: e.clientY }))}
      className={`group/profile cursor-pointer rounded-card border outline-none focus-visible:border-accent ${armed ? ARMED_FRAME : "border-border bg-surface hover:border-foreground/20"}`}
    >
      <div className="flex items-center gap-3.5 px-4 pt-4 pb-3.5">
        <ProfileAvatar profile={item} size={44} badge />
        <div className="min-w-0 flex-1 group-data-[wide]/profile:max-w-52">
          <div className="flex h-6 items-center gap-2">
            <span className="min-w-0 truncate text-title/[inherit] font-semibold">{item.name}</span>
            {isDefault && <Tag tone="accent">{t("agent-config.profile.default")}</Tag>}
            {problems.map((p) => (
              <span key={p} className="shrink-0 truncate text-xs text-warn"><Icon name="warning" size="xs" inline className="mr-0.5" />{t(`agent-config.profile.problem.${p}` as MessageKey)}</span>
            ))}
          </div>
          <div className="mt-0.5 truncate text-xs text-subtle" title={kindLine}>
            {kindLine}
            {/* narrow card: no middle column, the model joins this line */}
            {model && <span className="group-data-[wide]/profile:hidden"> · {model}</span>}
          </div>
          <ProfileAccountBadge hostId={targetHost} profile={item} />
        </div>
        {/* middle: what a new agent on this profile starts with */}
        <dl className="hidden min-w-0 flex-1 grid-cols-[2.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 border-l border-border pl-4 text-xs group-data-[wide]/profile:grid">
          <dt className="text-subtle">{t("settings.profile.card.model")}</dt>
          <dd className="min-w-0 truncate font-mono text-muted" title={onModelMenu ? undefined : modelTitle}>
            <SettingsGroup agents={onModelMenu ? "next" : "none"} source="host" readOnly>
            {onModelMenu ? (
              <button
                type="button"
                data-profile-model-picker
                title={`${modelTitle} — ${t("settings.profile.card.modelPick")}`}
                onClick={(e) => (stop(e), onModelMenu(e.currentTarget))}
                onKeyDown={(e) => e.stopPropagation()}
                className="max-w-full truncate rounded px-1 -mx-1 text-left hover:bg-surface-2 hover:text-foreground"
              >
                {model || "—"}
              </button>
            ) : (
              model || "—"
            )}
            </SettingsGroup>
          </dd>
          <dt className="text-subtle">{t("settings.profile.card.rules")}</dt>
          <dd className="truncate text-muted" title={rules.join(" · ")}>{rules.length ? rules.join(" · ") : "—"}</dd>
        </dl>
        <span className="flex shrink-0 items-center gap-1 self-start">
          {armed ? (
            <>
              <span className="text-xs text-danger">{t("agent-config.profile.deleteArmed")}</span>
              <button disabled={deleting} onClick={(e) => (stop(e), onConfirmDelete())} className={ARMED_BUTTON}>
                {t("agent-config.profile.delete")}
              </button>
            </>
          ) : (
            <>
              <ProfileAgentsButton
                agents={agents}
                disabled={agents.length === 0}
                title={t("agent-config.profile.agentsUsing", { n: agents.length })}
                onPick={(id) => void select(id)}
                className="flex items-center gap-1.5 rounded-full py-0.5 pr-2 pl-0.5 text-xs text-muted tabular-nums hover:bg-surface-2 hover:text-foreground disabled:text-subtle disabled:hover:bg-transparent"
              >
                {agents.length === 0 ? (
                  <ICONS.members size={14} strokeWidth={1.75} />
                ) : (
                  <span className="mr-0.5 flex">
                    {agents.slice(0, STACK).map((a) => (
                      <span key={a.cutexSessionId} className="-ml-1.5 rounded-full ring-2 ring-surface first:ml-0">
                        <Avatar name={a.displayName} avatar={a.avatar} seed={a.cutexSessionId} color={profileColor(item)} size={20} />
                      </span>
                    ))}
                  </span>
                )}
                {agents.length}
              </ProfileAgentsButton>
              <button title={t("agent-config.profile.more")} onClick={(e) => (stop(e), onMenu({ el: e.currentTarget }))} className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-foreground">
                <Icon name="more" size="md" />
              </button>
            </>
          )}
        </span>
      </div>
      {/* Two gauges a row (Claude can have 5h / 7d / Opus 7d / credits: two rows). */}
      <ProfileLinkedAppearance hostId={targetHost} profile={item} />
      <div className="grid min-h-10 grid-cols-1 content-center gap-x-8 gap-y-2 border-t border-border px-4 py-2.5 text-xs group-data-[md]/profile:grid-cols-2">
        <ClaudeLoginLine quota={quota} item={item} />
        <PeerQuotaLine quota={quota} />
        {gauges === undefined ? null : gauges.length ? (
          gauges.map((g) => <CardGauge key={g.id} gauge={g} view={view} from={quota.borrowed[g.id]} />)
        ) : (
          <span className="col-span-full text-subtle">{t("settings.profile.noQuota")}</span>
        )}
      </div>
    </div>
  );
}
