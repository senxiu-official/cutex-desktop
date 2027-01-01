import { ProfileSessionSwitch } from "./ProfileSessionSwitch";
import { ProfileAgentsButton } from "./ProfileAgentsButton";
export { ProfileSessionSwitch } from "./ProfileSessionSwitch";
// Settings → Profiles → <profile> detail page (DESIGN §4.5), full width, top to bottom:
//   header (picture, name, kind, status · quota left, agents using it · default / ⋯ actions)
//   account · models/context · input images · quota · tools/permissions · local browser claim
//   · proxy · appearance (host, or local pictures on legacy hosts) · advanced (API-key only).
// Everything editable collects into one draft; a sticky bar saves it (cutex PATCH
// `/v2/profiles/{p}` + PUT `/quota-config`). Login / logout and model-catalog edits stay immediate.
// Writes apply to newly launched runtimes.
import { ProfileAccountBadge } from "../ProfileAccountBadge";
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, KeyRound } from "lucide-react";
import type { AgentTurnQuestions, CutexRefusal, ProfileDetail, ProfileItem, ProfileModelsView, ProfilePatch, QuotaConfigView, QuotaGauge } from "../../../../shared/ipc";
import { retainProfileFingerprints } from "../../../../shared/profileIsolation";
import { bridge } from "../../bridge";
import { useApp } from "../../store";
import { useI18n, type MessageKey } from "../../i18n";
import { credentialFailureText } from "../../lib/credentialFailure";
import { ARMED_FORM_BUTTON, ARMED_FRAME, useArmed } from "../../lib/armedConfirm";
import { useSettingsDraft } from "../../lib/settingsDrafts";
import { claudeAccountPatch, claudeAccountRowShown, storedClaudeAccount } from "../../lib/claudeAccounts";
import { openMenuFrom } from "../../lib/contextMenu";
import { PROFILE_FAMILY_FEATURE, refusalText } from "../../lib/profileCreate";

/** cutex: the per-profile `toolSchemaCompat` switch (off | strict). */
const PROFILE_TOOL_SCHEMA_COMPAT_FEATURE = "profile-tool-schema-compat";
import { defaultableState, fieldEditable, fieldOffered, headerPlan, isAcpKind, MAX_PLAN_LABEL_CHARS, planLabelPatch, planLabelReset, planLabelResettable, PROFILE_AGENT_FEATURES, PROFILE_FEATURES, profileKind, sessionsUsingProfile, type ProfileKind } from "../../lib/profileKind";
import { baseUrlState, maskBaseUrlDraft, urlRegion, validBaseUrl } from "../../lib/profilePresets";
import { privateChatgptProfile } from "../../lib/privateChatgptProfile";
import { useProfileLooksSynced } from "../../lib/profileLooks";
import { ProfileProviderSummary } from "./ProfileProviderSummary";
import { useUiPrefs } from "../../lib/prefs";
import { noteProfileAvatarStyleSaved, setProfileAvatarStyle, type AvatarStyle } from "../../lib/avatarStyle";
import { prepareProfilePortraitPatch, profilePortraitThemeProblem, type ProfilePortraitThemeProblem } from "../../../../shared/profilePortraitThemes";
import { heldBlockedStyle, holdBlockedStyle, portraitProblemText, releaseBlockedStyle, styleDraftRevision } from "../../lib/portraitThemeDraft";
import { usePortraitThemes } from "../../lib/portraitThemes";
import { setProfileAvatar, useHostKey } from "../../lib/profileAvatar";
import { setIntroAppearance, type IntroDraft } from "../../lib/introAppearance";
import { headerExtras, profileKindLabel } from "../../lib/profileCards";
import { cachedProfile, loadProfileSnapshot, updateCachedProfile } from "../../lib/profileSnapshot";
import { useProfilePresets } from "../../lib/useProfilePresets";
import { formatBalance, gaugeShortLabel, latestObservedAt, observedClock, PROFILE_GENERIC_SWITCHES_FEATURE, QUOTA_DISPLAY_LABEL_FEATURE, QUOTA_UPDATED_EVENT, quotaDraftNeedsReader, quotaEventPlanChanged, quotaFill, quotaTextKey, resetsInCompact, usesQuotaReaders, withQuotaLabel, type QuotaView } from "../../lib/quota";
import { Avatar } from "../Avatar";
import { GaugeBar } from "../GaugeBar";
import { ProfileAvatar } from "../ProfileAvatar";
import { AccountRows } from "./AccountSection";
import { PROFILE_AUTO_PICK_FEATURE, providerTermsUrl } from "../../../../shared/profileAutoPick";
import { api as appApi } from "../../bridge";
import { Button, DefaultableToggleRow, ErrorNote, HintAction, InfoTip, Loading, NumberField, SettingRow, Section, SettingsGroup, Segmented, TextInput, Toggle, RowGroup } from "./Form";
import { ClaudeAccountRow } from "./ProfileClaudeAccount";
import { ComponentNotice } from "../ComponentCard";
import { CLAUDE_RUNTIME_COMPONENT } from "../../lib/componentCard";
import { ModelList } from "./ProfileModels";
import { MODELS_ON_PAGE } from "../../lib/profileModels";
import { ProfileContextRows, ProfileModelFields, SummaryUnsupportedRow } from "./ProfileModelFields";
import { ProfileToolFields } from "./ProfileToolFields";
import { CLAUDE_COMPACTION_MODELS_FEATURE } from "../../../../shared/claudeCompaction";
import { ImageHistoryTrimRow } from "./ImageHistoryTrimRow";
import { IMAGE_HISTORY_TRIM_FEATURE, sameImageHistoryTrim } from "../../../../shared/imageHistoryTrim";
import { ProfileAppearance } from "./ProfileAppearance";
import { ProfilePictureCrop } from "./ProfilePictureCrop";
import { supportsAccountCleanup } from "../../lib/accountCleanup";
import { ProfileInUse } from "./ProfileInUse";
import type { DeleteProfileOptions } from "../../lib/profileRefs";
import { OfficialQuotaSection, QuotaConfigSection } from "./ProfileQuota";
import { useTargetApi, useTargetFeatures, useTargetHostId, useTargetLoadQuota, useTargetQuotas, useTargetSelect, useTargetSidebar } from "../../lib/targetHost";
import { BrowserProfileTools } from "./ProfileBrowserTools";
import { ProfileProxy, ProfileProxySummary } from "./ProfileProxy";
import { ProfileIsolation } from "./ProfileIsolation";
import { ClaudeCodeSourceRows, ClaudeSkillsImportRow } from "./ProfileClaudeCode";
import { AcpRuntimeCard } from "../DshRuntimeCard";
import { ACP_RUNTIME_INFO } from "../../lib/acpRuntimes";
import { DshModelFields } from "./DshModelFields";
import { ProfileCredentialSection } from "./ProfileCredentialSection";
import { ProfileVariantsSection } from "./ProfileVariantsSection";
import { variantsOn } from "@cutex-desktop/cutex-client/models";
import { Tag } from "../../components/Tag";
import { cleanAppearanceChanges, ProfileAppearanceSyncError, useProfileLinkAppearance } from "../../lib/profileLinkAppearance";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function KindIcon({ kind, size = 13 }: { kind: ProfileKind; size?: number }) {
  const Icon = kind === "apiKey" ? KeyRound : kind === "claude" || isAcpKind(kind) ? ICONS.accountLogin : BadgeCheck;
  return <Icon size={size} strokeWidth={1.75} className="shrink-0 text-subtle" />;
}

/** One quota gauge in the header: label, bar, what is left / used, reset countdown. */
function HeaderGauge({ gauge: g, view }: { gauge: QuotaGauge; view: QuotaView }) {
  const { t } = useI18n();
  const fill = quotaFill(g, view);
  const reset = resetsInCompact(g.resetAt);
  return (
    <span className={`flex min-w-0 items-center gap-2 tabular-nums ${g.stale ? "opacity-60" : ""}`} title={g.error ?? undefined}>
      <span className="shrink-0 text-subtle">{gaugeShortLabel(g)}</span>
      {g.kind === "balance" ? (
        <span className="text-foreground">{formatBalance(g.balance)}</span>
      ) : fill === null ? (
        <span className="text-muted">—</span>
      ) : (
        <>
          <GaugeBar ratio={fill} view={view} gauge={g} className="h-1.5 w-20" />
          <span className="shrink-0 text-foreground">{t(quotaTextKey(view), { percent: Math.round(fill * 100) })}</span>
          {reset && <span className="shrink-0 text-subtle">{t("composer.quota.resets", { in: reset })}</span>}
        </>
      )}
      {g.error && <span className="text-danger">!</span>}
    </span>
  );
}

const SHOWN_AGENTS = 5;

/** Header: who the profile is (picture, name, kind, status) and how it is doing (quota, agents). */
function Overview({ detail, livePlan, patch, set, picture, onPicture, isDefault, refusal, onChanged, onDuplicate, onDelete }: {
  detail: ProfileDetail;
  /** ChatGPT profiles: the signed-in account's plan (login view); older cutex let it win over the stored label (headerPlan). */
  livePlan: string | null;
  patch: ProfilePatch;
  set(p: ProfilePatch): void;
  /** Picture draft (see ProfileAppearance) and a click on the picture (→ choose a file). */
  picture: string | null | undefined;
  onPicture(): void;
  isDefault: boolean;
  refusal: CutexRefusal | null;
  onChanged(): void;
  onDuplicate(): void;
  onDelete(options?: DeleteProfileOptions): Promise<void>;
}) {
  const targetHost = useTargetHostId();
  const pictureSynced = useProfileLooksSynced(targetHost);
  const api = useTargetApi();
  const { t } = useI18n();
  const features = useTargetFeatures();
  const sidebar = useTargetSidebar();
  const select = useTargetSelect();
  const gauges = useTargetQuotas()[detail.name] ?? [];
  const view = useUiPrefs().quotaView;
  const presets = useProfilePresets();
  // 删除 arms the whole card first (lib/armedConfirm); the second click deletes.
  const [armed, setArmed] = useArmed(detail.name);
  const [deleting, setDeleting] = useState(false);
  const family = features.has(PROFILE_FAMILY_FEATURE) ? (detail.providerFamilyLabel ?? detail.providerFamily ?? null) : null;
  const plan = headerPlan(detail.planLabel, livePlan, features.has(PROFILE_FEATURES.planLabelOverride));
  const kind = profileKind(detail);
  const kindLabel = profileKindLabel(detail, t("agent-config.profile.preset.custom"), presets);
  const extras = headerExtras(kindLabel, plan, family);
  const agents = sessionsUsingProfile(sidebar?.active ?? [], detail);
  const renamable = detail.detail?.editable?.name === true;
  const observed = latestObservedAt(gauges);
  const needsCutex = t("agent-config.profile.needsCutex");
  const status =
    kind === "claude"
      ? { text: t("agent-config.profile.status.claude"), warn: false }
      : detail.credential?.source === "kimiAccount"
        ? { text: t(detail.credential.present ? "variants.credential.kimiSignedIn" : "variants.credential.kimiSignedOut"), warn: !detail.credential.present }
      : kind === "antigravity"
        ? { text: t(detail.credential?.present ? "antigravity.status.ready" : "antigravity.status.notVerified"), warn: !detail.credential?.present }
      : kind === "chatgpt"
        ? detail.authPresent
          ? { text: t("agent-config.profile.loggedIn"), warn: false }
          : { text: t("agent-config.profile.notLoggedIn"), warn: true }
        : detail.detail?.apiKeyPresent || patch.apiKey
          ? { text: t("settings.profile.keyReady"), warn: false }
          : { text: t("agent-config.profile.keyMissing"), warn: true };
  // Unsaved colour / provider show in the header right away.
  const color = patch.color !== undefined ? (patch.color ?? detail.appearance.effectiveColor ?? undefined) : undefined;
  const look = patch.providerCategory !== undefined ? { ...detail, appearance: { ...detail.appearance, providerCategory: patch.providerCategory, effectiveProviderCategory: patch.providerCategory } } : detail;
  const makeDefault = async () => {
    try {
      await api.patchSettings({ defaultProfile: detail.name });
      onChanged();
    } catch {
      /* the list keeps showing the old default */
    }
  };
  const cleanup = supportsAccountCleanup(features);
  const canDelete = cleanup || features.has(PROFILE_FEATURES.delete);
  const more = (el: HTMLElement) =>
    openMenuFrom(el, [
      { label: t("agent-config.profile.duplicate"), disabled: !features.has(PROFILE_FEATURES.duplicate), hint: features.has(PROFILE_FEATURES.duplicate) ? undefined : needsCutex, onSelect: onDuplicate },
      {
        label: t(cleanup ? "accountCleanup.title" : "agent-config.profile.delete"),
        danger: true,
        disabled: !canDelete || (!cleanup && isDefault),
        hint: canDelete ? (!cleanup && isDefault ? t("agent-config.profile.deleteDefault") : undefined) : needsCutex,
        onSelect: cleanup ? () => void onDelete() : () => setArmed(true),
      },
    ]);
  const confirmDelete = () => {
    setDeleting(true);
    void onDelete().finally(() => (setDeleting(false), setArmed(false)));
  };
  return (
    <section className={`mb-6 rounded-card border ${armed ? ARMED_FRAME : "border-card-border bg-surface"}`}>
      {/* Narrow panel (r265 D6): the actions wrap under the name instead of squeezing it to 「ds-fina」. */}
      <div className="flex flex-wrap items-center gap-4 p-4">
        <SettingsGroup agents="none" source={pictureSynced ? "host" : "local"}>
        <button type="button" onClick={onPicture} title={t("settings.profile.picture.change")} className="group relative shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <ProfileAvatar profile={look} size={52} badge picture={picture} color={color} />
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
            <ICONS.avatar size={20} strokeWidth={1.75} />
          </span>
        </button>
        </SettingsGroup>
        <div className="min-w-[11rem] flex-1">
          <SettingsGroup agents="none" source="host" readOnly={!renamable}>
          <div className="flex min-w-0 items-center gap-2">
            {renamable ? (
              <input
                value={patch.name ?? detail.name}
                onChange={(e) => set({ name: e.target.value })}
                title={t("settings.profile.rename")}
                className="-ml-1 min-w-0 rounded-md border border-transparent bg-transparent px-1 text-lg font-semibold outline-none [field-sizing:content] hover:border-border focus:border-accent"
              />
            ) : (
              <h3 className="truncate text-lg font-semibold" title={t("agent-config.profile.renameNeedsCutex")}>{detail.name}</h3>
            )}
            {isDefault && <Tag tone="accent">{t("agent-config.profile.default")}</Tag>}
          </div>
          </SettingsGroup>
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-subtle">
            <KindIcon kind={kind} size={12} />
            <span>{kindLabel}</span>
            {extras.plan && <span>· {extras.plan}</span>}
            {extras.family && <span title={t("settings.profile.familyHint")}>· {extras.family}</span>}
            <span className={status.warn ? "text-warn" : undefined}>· {status.warn && <Icon name="warning" size="xs" inline className="mr-0.5" />}{status.text}</span>
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 self-start">
          {armed ? (
            <>
              <span className="text-xs text-danger">{t("agent-config.profile.deleteArmed")}</span>
              <button disabled={deleting} onClick={confirmDelete} className={ARMED_FORM_BUTTON}>
                {t("agent-config.profile.delete")}
              </button>
            </>
          ) : (
            <>
              {!isDefault && <SettingsGroup agents="newAgents" source="host"><Button onClick={() => void makeDefault()}>{t("agent-config.profile.makeDefault")}</Button></SettingsGroup>}
              <button title={t("agent-config.profile.more")} onClick={(e) => more(e.currentTarget)} className="rounded-md border border-border p-1 hover:bg-surface-2">
                <ICONS.more size={14} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 border-t border-border px-4 py-3 text-xs">
        <span className="text-subtle">{t("settings.profile.quota")}</span>
        <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1.5">
          {gauges.length ? gauges.map((g) => <HeaderGauge key={g.id} gauge={g} view={view} />) : <span className="text-subtle">—</span>}
          {/* 同一账号 · X 也在用 (042 profile-link): here and on 用量, not in the composer. */}
          <ProfileAccountBadge hostId={targetHost} profile={detail} />
          {observed !== null && <span className="ml-auto text-subtle">{t("composer.quota.observedAt", { at: observedClock(observed) })}</span>}
          <button type="button" data-quota-link="all" onClick={() => useApp.getState().openSettings("usage")} className={`text-accent hover:underline ${observed === null ? "ml-auto" : ""}`}>{t("quota.link.all")}</button>
        </div>
        <span className="text-subtle">{t("settings.profile.inUse")}</span>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {agents.length === 0 && <span className="text-subtle">{t("settings.profile.inUseNone")}</span>}
          {agents.slice(0, SHOWN_AGENTS).map((a) => (
            <button key={a.cutexSessionId} onClick={() => void select(a.cutexSessionId)} className="flex max-w-40 items-center gap-1.5 rounded-full bg-surface-2 py-0.5 pr-2 pl-0.5 hover:text-accent">
              <Avatar name={a.displayName} avatar={a.avatar} seed={a.cutexSessionId} color={color ?? detail.appearance.effectiveColor} size={20} />
              <span className="truncate">{a.displayName}</span>
            </button>
          ))}
          {agents.length > SHOWN_AGENTS && (
            <ProfileAgentsButton
              agents={agents.slice(SHOWN_AGENTS)}
              title={t("agent-config.profile.agentsUsing", { n: agents.length })}
              onPick={(id) => void select(id)}
              className="rounded-full px-1.5 py-0.5 text-muted hover:bg-surface-2 hover:text-foreground"
            >
              +{agents.length - SHOWN_AGENTS}
            </ProfileAgentsButton>
          )}
        </div>
        <ProfileProxySummary detail={detail} />
      </div>
      {refusal && (
        <div className="border-t border-border px-4 py-3 text-xs">
          {refusal.code === "profile_in_use" ? <ProfileInUse refusal={refusal} color={color ?? detail.appearance.effectiveColor} profile={detail.name} onDeleteProfile={onDelete} /> : <p className="text-danger">{refusalText(refusal, t)}</p>}
        </div>
      )}
    </section>
  );
}

/**
 * 行为 rows from cutex's agent-tool security work, each shown only when this cutex has it:
 * native subagents (Codex), "agents need my approval to use it", delegation_wait (default Codex
 * on, Claude off), and for Claude profiles the write / exec rules, file checkpoints and what
 * AskUserQuestion does in agent-started turns. Options with a cutex default are one switch (the
 * effective value) + ↺ back to the default (DefaultableToggleRow).
 */
function AgentBehaviourRows({ detail, kind, patch, set, timing }: { detail: ProfileDetail; kind: ProfileKind; patch: ProfilePatch; set(p: ProfilePatch): void; timing: "next" | "now" }) {
  const { t } = useI18n();
  const features = useTargetFeatures();
  const onOff = (v: boolean) => (v ? t("agent-config.profile.on") : t("agent-config.profile.off"));
  const resetTitle = (def: boolean) => t("agent-config.profile.resetDefault", { def: onOff(def) });
  const subagents = !isAcpKind(kind) && kind !== "claude" && (features.has(PROFILE_AGENT_FEATURES.nativeSubagents) || detail.detail?.nativeSubagentsExplicit !== undefined);
  const subDefault = detail.detail?.nativeSubagentsDefault ?? true;
  const sub = defaultableState(patch.nativeSubagents, detail.detail?.nativeSubagentsExplicit, subDefault);
  const approval = features.has(PROFILE_AGENT_FEATURES.agentApproval) || detail.agentUseRequiresApproval !== undefined;
  // profile-auto-pick (design 041): owner opt-in per account, off by default; the terms line always shows.
  const autoPick = features.has(PROFILE_AUTO_PICK_FEATURE) && detail.autoPick !== undefined;
  const termsUrl = providerTermsUrl(detail.providerFamily);
  const delegation = features.has(PROFILE_AGENT_FEATURES.delegationTools);
  const waitDefault = detail.detail?.delegationWaitDefault ?? false;
  const wait = defaultableState(patch.delegationWait, detail.detail?.delegationWaitExplicit, waitDefault);
  const questionsStored = detail.agentTurnQuestions ?? detail.detail?.agentTurnQuestions;
  const claudeTools = kind === "claude" && detail.claudeAllowWrite != null;
  const checkpoints = kind === "claude" && detail.detail?.claudeFileCheckpointingExplicit !== undefined;
  const checkpointsDefault = detail.detail?.claudeFileCheckpointingDefault ?? false;
  const questions = kind === "claude" && (questionsStored !== undefined || "agentTurnQuestions" in (detail.detail?.editable ?? {}));
  return (
    <>
      {timing === "next" && subagents && (
        <DefaultableToggleRow
           label={t("agent-config.profile.nativeSubagents")}
          hint={t("agent-config.profile.nativeSubagentsHint")}
          {...sub}
          disabled={!fieldEditable(detail, "nativeSubagents")}
          resetTitle={resetTitle(subDefault)}
          onChange={(v) => set({ nativeSubagents: v })}
          onReset={() => set({ nativeSubagents: null })}
         source="host" agents="next"/>
      )}
      {timing === "now" && delegation && (
        <DefaultableToggleRow
           label={<span title="delegation_wait">{t("agent-config.profile.delegationWait")}</span>}
          hint={<>{t("agent-config.profile.delegationWaitHint")}<span className="block">{t("settings.profileTiming.delegation" as MessageKey)}</span></>}
          {...wait}
          disabled={!fieldEditable(detail, "delegationWait")}
          resetTitle={resetTitle(waitDefault)}
          onChange={(v) => set({ delegationWait: v })}
          onReset={() => set({ delegationWait: null })}
         source="host" agents="now"/>
      )}
      {timing === "now" && approval && (
        <SettingRow source="host" agents="now" label={t("agent-config.profile.agentApproval")} info={t("agent-config.profile.agentApprovalHint")}
          hint={t("agent-config.profile.agentApprovalSaved")}>
          <Toggle
            checked={patch.agentUseRequiresApproval ?? detail.agentUseRequiresApproval ?? false}
            disabled={!fieldEditable(detail, "agentUseRequiresApproval")}
            onChange={(v) => set({ agentUseRequiresApproval: v })}
          />
        </SettingRow>
      )}
      {timing === "now" && autoPick && (
        <SettingRow source="host" agents="newAgents" label={<>{t("autoPick.setting")}<InfoTip>{t("autoPick.settingHint")}</InfoTip></>}
          hint={<span data-testid="auto-pick-terms">{t("autoPick.terms")}{termsUrl && <> · <button type="button" className="underline hover:text-foreground" title={termsUrl} onClick={() => void appApi.openExternal(termsUrl)}>{t("autoPick.termsLink")}</button></>}</span>}>
          <Toggle label={t("autoPick.setting")} checked={patch.autoPick ?? detail.autoPick ?? false} onChange={(v) => set({ autoPick: v })} />
        </SettingRow>
      )}
      {timing === "next" && claudeTools &&
        (["Write", "Exec"] as const).map((rule) => {
          const key = rule === "Write" ? "claudeAllowWrite" : "claudeAllowExec";
          const label = t(rule === "Write" ? "agent-config.profile.claudeWrite" : "agent-config.profile.claudeExec");
          const explicit = detail.detail[`claudeAllow${rule}Explicit`];
          // claude-tool-defaults: switch + ↺ (unset = on); older cutex: a plain switch (stored value).
          if (explicit === undefined)
            return (
              <SettingRow source="host" agents="next" key={rule} label={label} hint={t("agent-config.profile.claudeToolsHint")}>
                <Toggle checked={(patch[key] ?? detail[key]) === true} disabled={!fieldEditable(detail, "claudeTools")} onChange={(v) => set({ [key]: v })} />
              </SettingRow>
            );
          const def = detail.detail[`claudeAllow${rule}Default`] ?? true;
          return (
            <DefaultableToggleRow
              key={rule}

              label={label}
              hint={t("agent-config.profile.claudeToolsFollowHint")}
              {...defaultableState(patch[key], explicit, def)}
              disabled={!fieldEditable(detail, "claudeTools")}
              resetTitle={resetTitle(def)}
              onChange={(v) => set({ [key]: v })}
              onReset={() => set({ [key]: null })}
             source="host" agents="next"/>
          );
        })}
      {timing === "next" && checkpoints && (
        <DefaultableToggleRow
           label={t("agent-config.profile.claudeFileCheckpointing")}
          hint={t("agent-config.profile.claudeFileCheckpointingHint")}
          {...defaultableState(patch.claudeFileCheckpointing, detail.detail?.claudeFileCheckpointingExplicit, checkpointsDefault)}
          disabled={!fieldEditable(detail, "claudeFileCheckpointing")}
          resetTitle={resetTitle(checkpointsDefault)}
          onChange={(v) => set({ claudeFileCheckpointing: v })}
          onReset={() => set({ claudeFileCheckpointing: null })}
         source="host" agents="next"/>
      )}
      {timing === "next" && questions && (
        <SettingRow source="host" agents="next" label={t("agent-config.profile.agentTurnQuestions")} hint={t("agent-config.profile.agentTurnQuestionsHint")}>
          <Segmented<AgentTurnQuestions>
            value={patch.agentTurnQuestions ?? questionsStored ?? "decide"}
            disabled={!fieldEditable(detail, "agentTurnQuestions")}
            options={[
              { value: "decide", label: t("agent-config.profile.agentTurnQuestions.decide") },
              { value: "wait", label: t("agent-config.profile.agentTurnQuestions.wait") },
            ]}
            onChange={(v) => set({ agentTurnQuestions: v })}
          />
        </SettingRow>
      )}
    </>
  );
}

export function ProfileEditor({ profile, item, isDefault, refusal, onChanged, onDuplicate, onDelete, onCreateProvider }: {
  profile: string;
  item: ProfileItem;
  isDefault: boolean;
  /** Why cutex refused the last delete of this profile (shown in the overview card). */
  refusal: CutexRefusal | null;
  /** `renamed`: the new name after a rename (PATCH `{name}`), so the page keeps it selected. */
  onChanged(renamed?: string): void;
  onDuplicate(): void;
  onDelete(options?: DeleteProfileOptions): Promise<void>;
  onCreateProvider?(id: string): void;
}) {
  const api = useTargetApi();
  const { t } = useI18n();
  const loadQuota = useTargetLoadQuota();
  const features = useTargetFeatures();
  const presets = useProfilePresets();
  // Keyed by profile (remounts per profile). Starts from the cached snapshot when there is one and
  // otherwise waits for detail + models + account together, so the page paints once.
  const targetHost = useTargetHostId();
  const [syncAppearance, setSyncAppearance] = useState(true);
  const [cached] = useState(() => {
    const snapshot = cachedProfile(profile, targetHost);
    return snapshot?.detail.id === item.id ? snapshot : null;
  });
  const [detail, setDetailState] = useState<ProfileDetail | null>(cached?.detail ?? null);
  const [models, setModelsState] = useState<ProfileModelsView | null>(cached?.models ?? null);
  const [ready, setReady] = useState(cached !== null);
  const [quota, setQuota] = useState<QuotaConfigView | null>(cached?.quota ?? null);
  const [quotaDraft, setQuotaDraft] = useState<QuotaConfigView | null>(cached?.quota ?? null);
  const [account, setAccount] = useState(cached?.account);
  const setDetail = (d: ProfileDetail) => (setDetailState(d), updateCachedProfile(profile, { detail: d }, targetHost));
  const acceptEdit = (d: ProfileDetail) => setDetail(retainProfileFingerprints(detail, d));
  const setModels = (m: ProfileModelsView | null) => (setModelsState(m), updateCachedProfile(profile, { models: m }, targetHost));
  const [patch, setPatch] = useState<ProfilePatch>({});
  /** Picture draft: undefined = unchanged, null = remove (stays on this device; lib/profileAvatar). */
  const [picture, setPicture] = useState<string | null | undefined>(undefined);
  const pictureFile = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  /** Opening draft (portrait + greeting, lib/introAppearance): saved with the sticky bar like the picture. */
  const [intro, setIntroState] = useState<IntroDraft>({ portrait: undefined, greeting: undefined });
  const [introError, setIntroError] = useState<"full" | null>(null);
  /** Full avatar style: undefined unchanged, null inherit app; saved locally with the sticky bar. A draft this host could not
   *  store (lib/portraitThemeDraft) comes back after a rename remounted the editor. */
  const [avatarTheme, setAvatarThemeState] = useState<AvatarStyle | null | undefined>(() => heldBlockedStyle(targetHost, item.id)?.style);
  /** What the host's own save said about the style (its capabilities changed after the check here); null: nothing. */
  const [hostThemeProblem, setHostThemeProblem] = useState<ProfilePortraitThemeProblem | null>(() => heldBlockedStyle(targetHost, item.id)?.problem ?? null);
  // Before the loading return below: a hook must run on every render.
  const { themes: portraitThemes } = usePortraitThemes();
  /** The style draft now (a save that ran while the owner changed it reads this, not what it captured). */
  const latestTheme = useRef(avatarTheme);
  latestTheme.current = avatarTheme;
  /** The owner changed, reverted or saved the style: a held draft is let go. */
  const setAvatarTheme = (next: AvatarStyle | null | undefined) => {
    releaseBlockedStyle(targetHost, item.id);
    setHostThemeProblem(null);
    setAvatarThemeState(next);
  };
  /** Picture drafts save under the focus host's daemon key (lib/profileAvatar); the opening under the edited host (targetHost). */
  const host = useHostKey();
  const [saving, setSaving] = useState(false);
  /** 上下文与压缩: false while a typed 自定义 value is invalid (the draft holds the last valid one). */
  const [contextValid, setContextValid] = useState(true);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The last save failed with a Claude account in the draft (shown under the 账户 select too). */
  const [accountError, setAccountError] = useState<string | null>(null);
  const kind = profileKind(item);
  /** cutex profile-runtime-variants reported on this host and this profile. */
  const variants = variantsOn(features) && !!detail?.runtimeVariants?.length;
  const linkedAppearance = useProfileLinkAppearance(targetHost, detail ?? item);
  const hasAppearanceDraft = Object.keys(patch).length > 0 || picture !== undefined || avatarTheme !== undefined || intro.portrait !== undefined || intro.greeting !== undefined || JSON.stringify(quotaDraft) !== JSON.stringify(quota);
  useEffect(() => {
    if (linkedAppearance.notice?.kind !== "synced" || saving || hasAppearanceDraft) return;
    let live = true;
    void api.getProfile(profile).then((next) => {
      if (!live) return;
      setDetailState(next);
      updateCachedProfile(profile, { detail: next }, targetHost);
    }, () => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedAppearance.notice?.id, saving, hasAppearanceDraft, profile, targetHost]);

  const reloadDetail = () => api.getProfile(profile).then(setDetail, (e: unknown) => setError(errorText(e)));
  /** 服务与凭证 / 运行时变体 changed something at once: show cutex's answer, and let the list follow. */
  const afterVariantChange = (next?: ProfileDetail) => {
    if (next) acceptEdit(next);
    void (next ? Promise.resolve() : reloadDetail()).then(() => onChanged());
  };
  useEffect(() => {
    let live = true;
    loadProfileSnapshot(item, targetHost).then(
      (snap) => {
        if (!live) return;
        setDetailState(snap.detail);
        setModelsState(snap.models);
        setAccount(snap.account);
        // A background refresh must not clobber an unsaved quota edit.
        setQuotaDraft((draft) => (draft === null || JSON.stringify(draft) === JSON.stringify(quota) ? snap.quota : draft));
        setQuota(snap.quota);
        setReady(true);
      },
      (e: unknown) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);
  // cutex observed a different account plan (quota event `planChanged`): re-read the label and the login's plan.
  useEffect(
    () =>
      bridge.on("hostEvent", ({ hostId, envelope }) => {
        if (envelope.cutex?.method !== QUOTA_UPDATED_EVENT || hostId !== targetHost) return;
        const named = quotaEventPlanChanged(envelope.cutex.params);
        if (!named.includes(profile) && !named.includes(item.id)) return;
        void reloadDetail();
        if (kind === "chatgpt") api.profileAccount(profile).then((a) => (setAccount(a), updateCachedProfile(profile, { account: a }, targetHost)), () => {});
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile],
  );

  // Report the draft for navigation both within and out of Settings (lib/settingsDrafts).
  const leaveDraft = useSettingsDraft(undefined, "profile");
  if (error && !detail) return <p className="text-sm text-danger">{error}</p>;
  if (!detail || !ready)
    return (
      <Section>
        <Loading rows={4} />
      </Section>
    );
  // Claude profiles have no Codex config: their default model / effort are the item's own values
  // (claude-profile-default-model; ProfileModelFields).
  const baseConfig = detail.detail?.config ?? (kind === "claude" ? { model: detail.model, modelReasoningEffort: detail.modelReasoningEffort } : {});
  const cfg = { ...baseConfig, ...patch } as ProfileDetail["detail"]["config"];
  const set = (p: ProfilePatch) => {
    setStatus(null);
    setPatch((prev) => ({ ...prev, ...p }));
  };
  /** Sets one draft field, or drops it when it is back at the saved value (nothing to save). */
  const setOrDrop = <K extends keyof ProfilePatch>(key: K, value: ProfilePatch[K], stored: ProfilePatch[K] | undefined) => {
    setStatus(null);
    setPatch((prev) => {
      const next = { ...prev };
      if (value === stored) delete next[key];
      else next[key] = value;
      return next;
    });
  };
  /** API-key profiles: the saved Base URL (the profile's config, else the list item's). */
  const storedUrl = detail.detail?.config?.providerBaseUrl ?? detail.baseUrl ?? null;
  const quotaDirty = quotaDraft !== null && JSON.stringify(quotaDraft) !== JSON.stringify(quota);
  // A portrait choice this host cannot store (checked as it is made, or reported by the host's save): its note under the picker.
  const themeName = (key: string) => portraitThemes.find((th) => th.key === key)?.name ?? key;
  const shownThemeProblem = avatarTheme === undefined ? null : ((avatarTheme && features.has("profile-avatar-style") ? profilePortraitThemeProblem(avatarTheme, features) : null) ?? hostThemeProblem);
  /** A refusal about portrait theme ids (an older host's own check): the short note, never the raw message. */
  const portraitErrorText = (message: string): string | null => {
    if (!/portraitThemes|invalid_portrait_themes/.test(message) || avatarTheme?.kind !== "portrait") return null;
    const problem = profilePortraitThemeProblem(avatarTheme, new Set()) ?? { kind: "invalidReferences" as const, references: [...avatarTheme.portraitThemes], maxThemeLength: 20 as const };
    return portraitProblemText(problem, themeName, t);
  };
  const dirty = Object.keys(patch).some((k) => (k === "apiKey" ? !!patch.apiKey : true)) || quotaDirty || picture !== undefined || intro.portrait !== undefined || intro.greeting !== undefined || avatarTheme !== undefined;
  /** Sets one part of the opening draft (empty patch parts keep their previous value); any new
   *  draft action clears the old picker / save error, removing a portrait included. */
  const setIntro = (patchIntro: Partial<IntroDraft>) => {
    setStatus(null);
    setIntroError(null);
    setIntroState((prev) => ({ ...prev, ...patchIntro }));
  };
  /** Claude account: kept in the draft only when it differs from the stored binding. */
  const chooseClaudeAccount = (choice: string) => {
    setStatus(null);
    setAccountError(null);
    const value = claudeAccountPatch(choice, storedClaudeAccount(detail));
    setPatch((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next.claudeAccount;
      else next.claudeAccount = value;
      return next;
    });
  };
  /** `true` when everything is saved (a refusal shows on the page). */
  const save = async (): Promise<boolean> => {
    if (saving || !contextValid) return false;
    // A newer edit during Save & Go keeps the editor open. Only clear fields
    // that still match the draft we submitted, including on a partial save.
    const clearSubmitted = () => setPatch((current) => {
      const remaining = { ...current };
      for (const key of Object.keys(patch) as (keyof ProfilePatch)[]) {
        if (Object.is(current[key], patch[key])) delete remaining[key];
      }
      return remaining;
    });
    let body: ProfilePatch = { ...patch };
    // The style draft's revision when this save starts (lib/portraitThemeDraft): checked again when it ends.
    const styleRevision = styleDraftRevision(targetHost, detail.id);
    const hostStyle = avatarTheme !== undefined && features.has("profile-avatar-style");
    if (hostStyle) body.avatarStyle = avatarTheme;
    // Portrait themes this host cannot store (e.g. ids over an older host's 20 characters): every other field still
    // saves, the style stays a draft with its note (owner 2026-11-18; never the backend's error).
    let themeProblem: ProfilePortraitThemeProblem | null = null;
    if (hostStyle) ({ patch: body, problem: themeProblem } = prepareProfilePortraitPatch(body, features));
    // API-key profiles always need a usable endpoint (an emptied field would drop the profile's URL).
    if ("providerBaseUrl" in body) {
      const url = body.providerBaseUrl?.trim() ?? "";
      if (!url) return (setError(t("agent-config.profile.error.baseUrlMissing")), false);
      if (!validBaseUrl(url)) return (setError(t("agent-config.profiles.new.error.baseUrlInvalid")), false);
      if (url === storedUrl) delete body.providerBaseUrl;
      else body.providerBaseUrl = url;
    }
    // profile-generic-switches: cutex refuses the legacy `auto`; the 额度 section asks for a reader.
    if (quotaDirty && quotaDraftNeedsReader(quotaDraft, usesQuotaReaders(quotaDraft, features.has(PROFILE_GENERIC_SWITCHES_FEATURE)))) return (setError(t("agent-config.quota.legacyAuto")), false);
    if ("planLabel" in body) {
      const label = planLabelPatch(body.planLabel, detail.detail?.planLabelManual);
      if (label === undefined) delete body.planLabel;
      else body.planLabel = label;
    }
    const changedLooks = cleanAppearanceChanges({ ...body,
      ...(picture !== undefined ? { avatar: picture } : {}),
      ...(hostStyle && !themeProblem ? { avatarStyle: avatarTheme } : {}),
      ...(intro.portrait !== undefined ? { introPortrait: intro.portrait } : {}),
      ...(intro.greeting !== undefined ? { introGreeting: intro.greeting } : {}),
    });
    const syncLooks = linkedAppearance.linked && Object.keys(changedLooks).length > 0;
    const finishAppearanceEdit = syncLooks ? linkedAppearance.beginEdit() : () => {};
    setSaving(true);
    setError(null);
    setAccountError(null);
    try {
      if (!body.apiKey) delete body.apiKey;
      if (body.name !== undefined) {
        body.name = body.name.trim();
        if (!body.name || body.name === detail.name) delete body.name;
      }
      // A rename moves the profile: later calls use the name cutex answered with.
      let name = profile;
      /** Something besides a refused style was stored (the "saved" line). */
      let stored = false;
      if (Object.keys(body).length) {
        const { portraitProblem, ...next } = await api.patchProfile(profile, body);
        // The host left the style out itself (its capabilities changed after the check here): same as above.
        if (portraitProblem) {
          themeProblem = portraitProblem;
          delete changedLooks.avatarStyle;
        }
        if ("avatarStyle" in body) noteProfileAvatarStyleSaved(targetHost, { ...next, portraitProblem });
        acceptEdit(next);
        name = next.name;
        stored = !portraitProblem || Object.keys(body).some((k) => k !== "avatarStyle");
      }
      if (quotaDirty && quotaDraft) {
        // An empty 标签 is saved as the window name (7d) or "Q" (lib/quota.ts withQuotaLabel).
        const displayLabels = features.has(QUOTA_DISPLAY_LABEL_FEATURE);
        const next = await api.putQuotaConfig(name, { preset: quotaDraft.preset, primary: withQuotaLabel(quotaDraft.primary, displayLabels), extras: quotaDraft.extras.map((r) => withQuotaLabel(r, displayLabels)) });
        setQuota(next);
        setQuotaDraft(next);
        void loadQuota(name, true);
      } else if ("providerBaseUrl" in body && kind === "apiKey") {
        // cutex re-resolves the automatic quota reader for the new host right away: show its answer
        // (`presetError` when the host has none) and fresh gauges, not the old endpoint's.
        const next = await api.quotaConfig(name).catch(() => null);
        if (next) (setQuota(next), setQuotaDraft(next), updateCachedProfile(name, { quota: next }, targetHost));
        void loadQuota(name, true);
      }
      if (quotaDirty || picture !== undefined || intro.portrait !== undefined || intro.greeting !== undefined) stored = true;
      if (picture !== undefined) setProfileAvatar(host, detail.id, picture);
      setPicture(undefined);
      if (avatarTheme !== undefined && !features.has("profile-avatar-style")) (setProfileAvatarStyle(targetHost, detail.id, avatarTheme), (stored = true));
      if (styleDraftRevision(targetHost, detail.id) !== styleRevision) {
        // The owner changed or reverted the style while this save ran: what this save sent (or held back) no longer is
        // the draft. The newer one stays as it is; a rename remounts the editor, so it is carried there (nothing after 撤销).
        if (name !== profile && latestTheme.current !== undefined) holdBlockedStyle(targetHost, detail.id, latestTheme.current, null);
      } else if (themeProblem) {
        // Kept, and held across the remount a rename causes (the editor is keyed by name).
        holdBlockedStyle(targetHost, detail.id, avatarTheme ?? null, themeProblem);
        setHostThemeProblem(themeProblem);
      } else setAvatarTheme(undefined);
      if (intro.portrait !== undefined || intro.greeting !== undefined) {
        // The opening is keyed by the edited host (targetHost), like the timeline outlet reads it.
        // A refused write (store full / quota) keeps the draft and shows the failure; the daemon
        // parts of this save above are already in — clear their drafts and let a rename propagate.
        const saved = setIntroAppearance(targetHost, detail.id, {
          ...(intro.portrait !== undefined ? { portrait: intro.portrait } : {}),
          ...(intro.greeting !== undefined ? { greeting: intro.greeting } : {}),
        });
        if (!saved) {
          setIntroError("full");
          setStatus(null);
          clearSubmitted();
          if (name !== profile) onChanged(name);
          setSaving(false);
          return false;
        }
      }
      if (syncLooks && Object.keys(changedLooks).length) await linkedAppearance.saved(changedLooks, syncAppearance);
      setIntroState({ portrait: undefined, greeting: undefined });
      clearSubmitted();
      setStatus(stored ? t("agent-config.profile.savedNext") : null);
      // Following a successful rename selects this same account under its new
      // name before React commits the cleared patch.
      if (name !== profile) leaveDraft.current = { ...leaveDraft.current, dirty: false };
      if (name === profile) api.profileModels(profile).then(setModels, () => {});
      onChanged(name !== profile ? name : undefined);
      return !themeProblem;
    } catch (e) {
      const message = credentialFailureText(e, t) ?? errorText(e);
      setError(e instanceof ProfileAppearanceSyncError ? t(`settings.profile.link.appearance.${e.kind}`) : portraitErrorText(message) ?? message);
      // PATCH is all-or-nothing: the account was not saved either; say so next to the select.
      if ("claudeAccount" in body) setAccountError(message);
      return false;
    } finally {
      finishAppearanceEdit();
      setSaving(false);
    }
  };
  const revert = () => {
    setAccountError(null);
    setPatch({});
    setPicture(undefined);
    setAvatarTheme(undefined);
    setIntroState({ portrait: undefined, greeting: undefined });
    setIntroError(null);
    setQuotaDraft(quota);
  };
  leaveDraft.current = { dirty, save, discard: revert };
  // Base URL: official or custom by the URL's host (lib/profilePresets), never by the provider's name —
  // a provider called "GLM" on a third-party relay is custom. Always editable (cutex: `providerOptions`).
  const draftUrl = patch.providerBaseUrl !== undefined ? (patch.providerBaseUrl ?? "") : (storedUrl ?? "");
  const urlInvalid = !!patch.providerBaseUrl?.trim() && !validBaseUrl(draftUrl);
  const url = baseUrlState(urlInvalid ? storedUrl : draftUrl, presets, { stored: storedUrl, family: detail.providerFamily });
  const urlEditable = fieldEditable(detail, "providerOptions") && fieldEditable(detail, "providerBaseUrl");
  const urlPreset = url.preset ? [url.preset.label, urlRegion(draftUrl) && t(`agent-config.profile.region.${urlRegion(draftUrl)!}`)].filter(Boolean).join(" · ") : "";
  const urlHint = url.official
    ? url.restore
      ? t("agent-config.profile.baseUrlOfficialOther", { preset: url.preset!.label, url: url.restore })
      : t("agent-config.profile.baseUrlOfficial", { preset: urlPreset })
    : url.preset && url.restore
      ? draftUrl.trim()
        ? t("agent-config.profile.baseUrlCustomWas", { preset: url.preset.label, url: url.restore })
        : t("agent-config.profile.baseUrlOfficialOther", { preset: url.preset.label, url: url.restore })
      : t("agent-config.profile.baseUrlCustom");
  const livePlan = kind === "chatgpt" && account?.account.loggedIn ? (account.account.planType ?? null) : null;
  // A stored plan label (API key: e.g. "GLM Pro"; ChatGPT: overrides the account's plan with
  // profile-plan-label-override, older cutex: used only while signed out; Claude: the label only, with
  // profile-plan-label-claude — older cutex refuses it there).
  const planLabelRow =
    !isAcpKind(kind) && features.has(PROFILE_FEATURES.planLabel) && (kind !== "claude" || features.has(PROFILE_FEATURES.planLabelClaude));
  const privateAuth = privateChatgptProfile(detail, patch, presets);
  const privateAuthRow = !isAcpKind(kind) && kind !== "claude" && features.has(PROFILE_GENERIC_SWITCHES_FEATURE) && fieldOffered(detail, "privateChatgptAuthFile") && privateAuth.visible;
  const schemaCompatRow = !isAcpKind(kind) && kind !== "claude" && features.has(PROFILE_TOOL_SCHEMA_COMPAT_FEATURE) && fieldOffered(detail, "toolSchemaCompat");
  const storedSchemaCompat = detail.toolSchemaCompat === "strict" ? "strict" : null;
  const imageTrimRow = !isAcpKind(kind) && kind !== "claude" && features.has(IMAGE_HISTORY_TRIM_FEATURE) && fieldOffered(detail, "imageHistoryTrim");
  const storedLabel = detail.detail?.planLabelManual ?? null;
  // 恢复默认 drops the manual label: ChatGPT then shows the account's plan (manual > live plan > legacy), API key none.
  const planDefault =
    kind === "chatgpt"
      ? livePlan
        ? t("agent-config.profile.planLabelDefault", { plan: livePlan })
        : t("agent-config.profile.planLabelDefaultAccount")
      : t("agent-config.profile.planLabelDefaultNone");
  const resetPlanLabel = () => setOrDrop("planLabel", planLabelReset(storedLabel), undefined);

  return (
    <div className="pb-2" data-settings-draft="">
      <input
        ref={pictureFile}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) setCropFile(f);
        }}
      />
      {cropFile && <ProfilePictureCrop file={cropFile} onCancel={() => setCropFile(null)} onConfirm={(p) => { setStatus(null); setPicture(p); setCropFile(null); }} />}
      {kind === "claude" && <ComponentNotice name={CLAUDE_RUNTIME_COMPONENT} hostId={targetHost} className="mb-3" />}
      {isAcpKind(kind) && features.has(ACP_RUNTIME_INFO[kind].capability) && <AcpRuntimeCard runtime={kind} hostId={targetHost} />}
      <Overview
        detail={detail}
        livePlan={livePlan}
        patch={patch}
        set={set}
        picture={picture}
        onPicture={() => pictureFile.current?.click()}
        isDefault={isDefault}
        refusal={refusal}
        onChanged={() => onChanged()}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
      {/* profile-runtime-variants (docs/design/042): the one credential and the runtime variants; older hosts: the rows below. */}
      {variants && (
        <>
          <ProfileCredentialSection detail={detail} onChanged={afterVariantChange} />
          <ProfileVariantsSection detail={detail} onChanged={afterVariantChange} />
        </>
      )}

      <div id="profile-account">
      {kind === "apiKey" && <Section   title={t("settings.provider.picker" as MessageKey)}>
        <ProfileProviderSummary detail={detail} presets={presets} disabled={saving} onCreateProvider={onCreateProvider} />
      </Section>}

        <Section   title={t("agent-config.profile.account")} hint={<>{t("settings.profileIa.hostProfile" as MessageKey, { name: detail.name })}{kind === "chatgpt" && <span className="block">{t("account.hint")}</span>}</>}>
          {kind === "dsh" && !variants && <SettingRow source="host" agents="next" readOnly label={detail.options?.dsh?.apiKeyEnv ?? "DEEPSEEK_API_KEY"} hint={t("dsh.credentials", { env: detail.options?.dsh?.apiKeyEnv ?? "DEEPSEEK_API_KEY" })}><span className="text-xs text-subtle">{t("dsh.hostEnvironment")}</span></SettingRow>}
          {kind === "chatgpt" && (
            <AccountRows
              profile={profile}
              initial={account}
              onChanged={() => {
                // AccountRows has put its fresh view in the snapshot cache: the header's plan follows it.
                setAccount(cachedProfile(profile, targetHost)?.account);
                void reloadDetail().then(() => onChanged());
              }}
            />
          )}
          {/* claude-accounts: the account replaces "the CLI's own login" (each account has its own; older cutex: as before). */}
          {claudeAccountRowShown(features, kind) ? (
            <ClaudeAccountRow detail={detail} patch={patch} onChoose={chooseClaudeAccount} saveError={accountError} />
          ) : (
            kind === "claude" && (
              <SettingRow agents="none" source="host" readOnly label={t("agent-config.profile.login")}>
                <span className="text-xs text-subtle">{t("agent-config.profile.claudeLogin")}</span>
              </SettingRow>
            )
          )}
          {kind === "antigravity" && (
            <SettingRow agents="none" source="host" readOnly label={t("agent-config.profile.login")}>
              <span className="text-xs text-subtle">{t("antigravity.accountAbove")}</span>
            </SettingRow>
          )}
          {kind === "apiKey" && (
            <>
              <SettingRow source="host" agents="none" readOnly label={t("settings.provider.auth" as MessageKey)} hint={t("settings.provider.authHint" as MessageKey)}>
                <span className="text-xs text-muted">{t("settings.provider.authKey" as MessageKey)}</span>
              </SettingRow>
              {/* With variants the key is set / replaced in 服务与凭证 (write-only, at once). */}
              {!variants && <SettingRow source="host" agents="next" label="API key" hint={detail.detail?.apiKeyPresent ? t("agent-config.profile.keySetHint") : t("agent-config.profile.keyMissing")}>
                <TextInput mono width="w-64" type="password" value={patch.apiKey ?? ""} placeholder={detail.detail?.apiKeyPresent ? "••••••••" : "sk-…"} onChange={(v) => set({ apiKey: v })} />
              </SettingRow>}
              <SettingRow source="host"
                agents="next" label="Base URL"
                hint={
                  <>
                    {urlInvalid ? <ErrorNote>{t("agent-config.profiles.new.error.baseUrlInvalid")}</ErrorNote> : urlHint}
                    {url.restore && urlEditable && (
                      <HintAction title={url.restore} onClick={() => setOrDrop("providerBaseUrl", url.restore, storedUrl)}>
                        {t("agent-config.profile.restoreOfficial")}
                      </HintAction>
                    )}
                  </>
                }
              >
                <TextInput
                  mono
                  width="w-80"
                  value={draftUrl}
                  type={maskBaseUrlDraft(draftUrl) ? "password" : "text"}
                  invalid={urlInvalid}
                  disabled={!urlEditable}
                  placeholder={url.preset?.baseUrl ?? "https://example.com/v1"}
                  onChange={(v) => setOrDrop("providerBaseUrl", v, storedUrl ?? "")}
                />
              </SettingRow>
            </>
          )}
          {/* profile-generic-switches: Codex profiles only, when cutex offers the field. */}
          {privateAuthRow && (
            <SettingRow source="host" agents="next" label={t("agent-config.profile.privateChatgptAuthFile")} hint={privateAuth.warn ? t("settings.provider.privateAuthUnneeded" as MessageKey) : t("agent-config.profile.privateChatgptAuthFileHint")}>
              <Toggle checked={patch.privateChatgptAuthFile ?? detail.privateChatgptAuthFile ?? false} onChange={(v) => setOrDrop("privateChatgptAuthFile", v, detail.privateChatgptAuthFile ?? false)} />
            </SettingRow>
          )}
          {planLabelRow && (
            <SettingRow source="host"
              agents="none" readOnly={!fieldEditable(detail, "planLabel")} label={t("agent-config.profile.planLabel")}
              hint={
                kind === "chatgpt"
                  ? features.has(PROFILE_FEATURES.planLabelOverride)
                    ? livePlan
                      ? t("agent-config.profile.planLabelOverrideLive", { plan: livePlan })
                      : t("agent-config.profile.planLabelOverrideHint")
                    : livePlan
                      ? t("agent-config.profile.planLabelChatgptLive", { plan: livePlan })
                      : t("agent-config.profile.planLabelChatgptHint")
                  : kind === "claude"
                    ? t("agent-config.profile.planLabelClaudeHint")
                    : t("agent-config.profile.planLabelHint")
              }
            >
              {planLabelResettable(patch.planLabel, storedLabel) && (
                <Button title={t("agent-config.profile.planLabelResetTitle")} disabled={!fieldEditable(detail, "planLabel")} onClick={resetPlanLabel}>
                  {t("agent-config.profile.planLabelReset")}
                </Button>
              )}
              <TextInput
                width="w-48"
                maxLength={MAX_PLAN_LABEL_CHARS}
                value={patch.planLabel !== undefined ? (patch.planLabel ?? "") : (storedLabel ?? "")}
                placeholder={planDefault}
                disabled={!fieldEditable(detail, "planLabel")}
                onChange={(v) => set({ planLabel: v })}
              />
            </SettingRow>
          )}
        </Section>
      </div>

      <Section id="profile-models"   title={t("settings.profileIa.modelsContext" as MessageKey)} hint={t("settings.profileIa.hostProfile" as MessageKey, { name: detail.name })}>
        {/* One skeleton for every runtime (owner 2026-11-18): rows a runtime lacks stay, greyed, with the reason. */}
        <RowGroup title={t("settings.modelContext.groupDefaults" as MessageKey)}>
          {kind === "dsh" ? (
            <>
              <DshModelFields detail={detail} patch={patch} set={set} />
              <SummaryUnsupportedRow reason={t("settings.modelContext.summaryNoRuntime" as MessageKey)} />
            </>
          ) : kind === "kimi" || kind === "antigravity" ? (
            <>
              {/* A Kimi- / Antigravity-kind Profile's default model / effort are its primary variant's (运行时变体 above). */}
              <SettingRow source="host" agents="next" readOnly label={t("settings.modelContext.modelAndEffort" as MessageKey)} hint={t(kind === "antigravity" ? "variants.antigravityDefaultsAbove" : "variants.kimiDefaultsAbove")} />
              <SummaryUnsupportedRow reason={t("settings.modelContext.summaryNoRuntime" as MessageKey)} />
            </>
          ) : (
            <ProfileModelFields detail={detail} models={models} cfg={cfg} set={set} />
          )}
        </RowGroup>
        <RowGroup title={t("settings.modelContext.groupContext" as MessageKey)} hint={isAcpKind(kind) ? undefined : t("settings.modelContext.groupContextHint" as MessageKey)}>
          <ProfileContextRows kind={kind} detail={detail} models={models} cfg={cfg} patch={patch} setOrDrop={setOrDrop} onValidityChange={setContextValid} />
        </RowGroup>
        {!isAcpKind(kind) && models && (
          <ModelList
            profile={profile}
            view={models}
            setView={setModels}
            limit={MODELS_ON_PAGE}
            claude={
              kind === "claude" && features.has(CLAUDE_COMPACTION_MODELS_FEATURE) && detail.claudeCompactionModels !== undefined
                ? {
                    table: detail.claudeCompactionModels ?? null,
                    profile: patch.claudeCompaction !== undefined ? patch.claudeCompaction : (detail.claudeCompaction ?? null),
                    error: detail.detail?.claudeCompactionModelsError,
                    disabled: !fieldEditable(detail, "claudeCompactionModels"),
                    onDetail: acceptEdit,
                  }
                : undefined
            }
          />
        )}
      </Section>

      {imageTrimRow && (
        <Section id="profile-images"   title={t("settings.profileIa.inputImages" as MessageKey)} hint={t("settings.profileIa.hostProfile" as MessageKey, { name: detail.name })}>
          <ImageHistoryTrimRow
            detail={detail}
            draft={patch.imageHistoryTrim}
            change={(v) => {
              const stored = detail.imageHistoryTrim ?? null;
              setOrDrop("imageHistoryTrim", v === undefined || sameImageHistoryTrim(v, stored) ? stored : v, stored);
            }}
          />
          <p className="mt-2 text-xs text-subtle">{t("settings.profileIa.inputImagesHint" as MessageKey)}</p>
          <Button onClick={() => useApp.getState().openSettings("conversation", { anchor: "display" })}>{t("settings.profileIa.imageDisplayLink" as MessageKey)}</Button>
        </Section>
      )}

      {(!isAcpKind(kind) || kind === "antigravity") && <div id="profile-quota">
        {kind === "apiKey" ? <QuotaConfigSection profile={profile} name={detail.name} draft={quotaDraft} setDraft={setQuotaDraft} account={{ id: detail.id, cliKind: detail.cliKind }} /> : <OfficialQuotaSection profile={profile} name={detail.name} claude={kind === "claude"} gemini={kind === "antigravity"} account={{ id: detail.id, cliKind: detail.cliKind }} />}
      </div>}

      <Section id="profile-tools"   title={t("settings.profileIa.toolsPermissions" as MessageKey)} hint={t("settings.profileIa.hostProfileDraft" as MessageKey, { name: detail.name })}>
        {!isAcpKind(kind) && <ProfileToolFields detail={detail} cfg={cfg} set={set} part="native" />}
        {/* profile-tool-schema-compat: Codex profiles only, when cutex offers the field. */}
        {schemaCompatRow && (
          <SettingRow source="host" agents="next" label={<>{t("agent-config.profile.toolSchemaCompat")}<InfoTip>{t("settings.profileCompat.strict" as MessageKey)}</InfoTip></>} hint={t("agent-config.profile.toolSchemaCompatHint")}>
            <Toggle checked={(patch.toolSchemaCompat !== undefined ? patch.toolSchemaCompat : storedSchemaCompat) === "strict"} onChange={(v) => setOrDrop("toolSchemaCompat", v ? "strict" : null, storedSchemaCompat)} />
          </SettingRow>
        )}

        <AgentBehaviourRows detail={detail} kind={kind} patch={patch} set={set} timing="next" />
        {kind === "claude" && <ClaudeCodeSourceRows detail={detail} patch={patch} set={set} />}
        {kind === "claude" && <ClaudeSkillsImportRow />}

        {/* Room for a future "可切换到" target list under this toggle. */}
        <ProfileSessionSwitch detail={detail} kind={kind} patch={patch} set={set} />
        <AgentBehaviourRows detail={detail} kind={kind} patch={patch} set={set} timing="now" />

        {!isAcpKind(kind) && <ProfileToolFields detail={detail} cfg={cfg} set={set} searchTool={patch.searchTool} part="search" />}
          <BrowserProfileTools key={profile} profile={profile} name={detail.name} />

      </Section>
      <ProfileProxy key={`proxy:${profile}`} profile={profile} detail={detail} onSaved={acceptEdit} />
      <ProfileIsolation detail={detail} />

      {/* Looks last (review UI-04): account and connection come first, a new profile is signed in before it is styled. */}
      <div id="profile-appearance">
        <ProfileAppearance detail={detail} patch={patch} set={set} host={targetHost} picture={picture} setPicture={(p) => (setStatus(null), setPicture(p))} onPicture={() => pictureFile.current?.click()} intro={intro} setIntro={setIntro} introError={introError} theme={avatarTheme} setTheme={(v) => (setStatus(null), setAvatarTheme(v))} themeProblem={shownThemeProblem} linked={{ state: linkedAppearance, checked: syncAppearance, onChecked: setSyncAppearance }} />
      </div>

      {kind === "apiKey" && (
        <Section id="profile-advanced"   title={t("agent-config.profile.advanced")}>
          <SettingRow agents="none" source="host" readOnly label={<>{t("agent-config.profile.wireApi")}<InfoTip>{t("settings.profileCompat.wireApi" as MessageKey)}</InfoTip></>}>
            <span className="font-mono text-xs text-muted">{cfg.providerWireApi ?? "responses"}</span>
          </SettingRow>
          <SettingRow agents="next" source="host" label={<>{t("agent-config.profile.requestRetries")}<InfoTip>{t("settings.profileCompat.requestRetries" as MessageKey)}</InfoTip></>} hint={t("agent-config.profile.requestRetriesHint")}>
            <NumberField value={cfg.requestMaxRetries ?? null} placeholder={t("agent-config.profile.nativeDefault")} range={[0, 100]} unit="" onCommit={(v) => set({ requestMaxRetries: v })} />
          </SettingRow>
          <SettingRow agents="next" source="host" label={<>{t("agent-config.profile.streamRetries")}<InfoTip>{t("settings.profileCompat.streamRetries" as MessageKey)}</InfoTip></>} hint={t("agent-config.profile.streamRetriesHint")}>
            <NumberField value={cfg.streamMaxRetries ?? null} placeholder={t("agent-config.profile.nativeDefault")} range={[0, 100]} unit="" onCommit={(v) => set({ streamMaxRetries: v })} />
          </SettingRow>
          <SettingRow agents="next" source="host" label={<>{t("agent-config.profile.streamIdle")}<InfoTip>{t("settings.profileCompat.streamIdle" as MessageKey)}</InfoTip></>} hint={t("agent-config.profile.streamIdleHint")}>
            <NumberField value={cfg.streamIdleTimeoutMs ?? null} placeholder={t("agent-config.profile.nativeDefault")} range={[0, 3_600_000]} unit="ms" onCommit={(v) => set({ streamIdleTimeoutMs: v })} />
          </SettingRow>
          <SettingRow agents="next" source="host" label={<>WebSockets<InfoTip>{t("settings.profileCompat.websockets" as MessageKey)}</InfoTip></>} hint={t("agent-config.profile.websocketsHint")}>
            <Toggle checked={cfg.supportsWebsockets ?? false} onChange={(v) => set({ supportsWebsockets: v })} />
          </SettingRow>
        </Section>
      )}

      {(dirty || error || status) && (
        <div className="sticky bottom-0 z-10 -mx-1 flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 shadow-lg">
          {dirty ? (
            <>
              <span className="text-sm">{t("agent-config.profile.unsaved")}</span>
            </>
          ) : (
            <span className="text-xs text-subtle">{status}</span>
          )}
          {error && <span className="truncate text-xs text-danger" title={error}>{error}</span>}
          <span className="ml-auto flex gap-2">
            {dirty && <Button onClick={revert}>{t("agent-config.profile.revert")}</Button>}
            {dirty && <Button primary disabled={saving || !contextValid || urlInvalid} onClick={() => void save()}>{t("settings.save")}</Button>}
          </span>
        </div>
      )}
    </div>
  );
}
