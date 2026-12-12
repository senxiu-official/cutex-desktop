// The settings surfaces of 聊天气泡:
// - Settings › 外观 › 我的聊天气泡 (`settings.section`): this connection's own bubble on the Settings target host, the
//   owner's 「使用聊天气泡」 switch, hover play (this device), import, a link to the library;
// - an assistant's 设置 › 聊天气泡 (`assistant.settingsCard`, contract 1.36): its bubble;
// - Settings › 外观 › 气泡库 (`settings.page`, navParent appearance): the host's packs as a thumbnail grid; a pack's
//   previews, versions and delete open on click.
// Hosts without chat-bubbles-v1 show why, with the capability name; nothing host-backed is offered there.
import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@cutex-desktop/ui-icons";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import { isImeComposing } from "../../lib/ime";
import { useOverlayRoot } from "../../lib/ownerContext";
import { useTrackOverlay } from "../../lib/openOverlays";
import { AgentLink } from "../../components/AgentLink";
import { hostApi } from "../../lib/hostLists";
import { useI18n } from "../../i18n";
import { Button, InfoTip, ListFilter, Notice, Section, SettingRow, Toggle } from "../../components/settings/Form";
import { HostPicker } from "../../components/HostPicker";
import { hostPickerMode } from "../../lib/hostPick";
import { hostData } from "../../lib/hostScope";
import { setSettingsHost, useSettingsTarget } from "../../lib/settingsHost";
import { useHostLook, useHostScope } from "../../lib/useHostScope";
import { useApp } from "../../store";
import { updateAssistant, usePa } from "../../lib/personalAssistantStore";
import { settingsAnchorId } from "../../lib/settingsNav";
import { services } from "../app";
import { useModulePref } from "../react";
import type { AssistantCardProps } from "../slots";
import { bubbleEntryName, CHAT_BUBBLES_FEATURE, type BubbleLibraryEntry, type BubbleQuota, type BubbleRef } from "../../../../shared/chatBubbles";
import { formatSize } from "../../lib/docPreview";
import { assistantBubble, closeBatch, deletePack, ensureHost, errorCode, errorQuota, importPack, importPacks, refreshHost, setAppearance, setImportError, useBubbles, type BubbleBatchItem } from "./store";
import { useBubblesSupported } from "./skin";
import { BubbleChoice, entryMeta, NewerVersion, SampleBubble, Thumb, Tile } from "./Picker";
import { CHAT_BUBBLES_MODULE, HOVER_PLAY_PREF, LIBRARY_PAGE } from "./ids";
import { BubbleColorsEditor } from "./Colors";

type T = ReturnType<typeof useI18n>["t"];
const PREVIEW_LABEL = { light: "chat-bubbles.preview.light", dark: "chat-bubbles.preview.dark", narrow: "chat-bubbles.preview.narrow" } as const;

/** A host error code in words where one is known; the code stays visible (R2). Quotas use the host's own figures. */
export function bubbleProblem(t: T, code: string, quota?: BubbleQuota): string {
  if (code === "too_big") return t("chat-bubbles.err.tooBig");
  if (code === "too_many_files") return t("chat-bubbles.err.tooManyFiles", { max: 64, code });
  if (code === "bubble_uploader_quota_exceeded") {
    if (!quota) return t("chat-bubbles.err.uploaderQuotaPlain", { code });
    return t("chat-bubbles.err.uploaderQuota", { packs: quota.limit.packs ?? "—", size: formatSize(quota.limit.bytes), count: quota.usage.packs, used: formatSize(quota.usage.bytes), code });
  }
  if (code === "bubble_host_quota_exceeded") {
    if (!quota) return t("chat-bubbles.err.hostQuotaPlain", { code });
    return t("chat-bubbles.err.hostQuota", { size: formatSize(quota.limit.bytes), used: formatSize(quota.usage.bytes), code });
  }
  if (code === "bubble_disk_full") return t("chat-bubbles.err.diskFull", { code });
  if (code === "bubble_storage_conflict") return t("chat-bubbles.err.storage", { code });
  // Still busy after main's retries (503, retryable).
  if (code === "bubble_library_busy") return t("chat-bubbles.err.busy", { code });
  if (code === "bubble_version_conflict") return t("chat-bubbles.err.versionConflict", { code });
  if (code === "unsupported") return t("chat-bubbles.err.unsupported", { code });
  return t("chat-bubbles.err.invalid", { code });
}

async function runImport(hostId: string, t: T, locale: string): Promise<BubbleRef | null> {
  setImportError(hostId, null);
  try {
    const ref = await importPack(hostId);
    if (ref) {
      const entry = useBubbles.getState().hosts[hostId]?.library?.find((e) => e.sha256 === ref.sha256);
      services.ui.toast(t("chat-bubbles.imported", { name: entry ? bubbleEntryName(entry.name, locale) : ref.id }));
    }
    return ref;
  } catch (e) {
    // Inline, next to the button (a notice would show in the conversation column, out of sight from Settings).
    const quota = errorQuota(e);
    setImportError(hostId, { code: errorCode(e), ...(quota && { quota }) });
    return null;
  }
}

function HoverPlayRow() {
  const { t } = useI18n();
  const [hover, setHover] = useModulePref<boolean>(CHAT_BUBBLES_MODULE, HOVER_PLAY_PREF, false);
  return (
    <SettingRow agents="none" source="local" label={t("chat-bubbles.hoverPlay")} info={t("chat-bubbles.hoverPlayInfo")}>
      <Toggle checked={hover} onChange={setHover} label={t("chat-bubbles.hoverPlay")} />
    </SettingRow>
  );
}

/** Why the last import was refused: what was exceeded and the host's usage (its own figures), the code inline. */
export function ImportProblem({ hostId }: { hostId: string }) {
  const { t } = useI18n();
  const refusal = useBubbles((s) => s.hosts[hostId]?.importError ?? null);
  if (!refusal) return null;
  return <div data-bubble-import-error={refusal.code}><Notice>{t("chat-bubbles.importFailed", { reason: bubbleProblem(t, refusal.code, refusal.quota) })}</Notice></div>;
}

/** One file of a batch: imported, already on the host, or refused with the reason and its code (R2). */
function batchLine(t: T, item: BubbleBatchItem, locale: string, library: readonly BubbleLibraryEntry[] | null | undefined): string {
  if (item.outcome === "present") return t("chat-bubbles.batch.present");
  if (item.outcome === "refused") return t("chat-bubbles.batch.refused", { reason: bubbleProblem(t, item.code, item.quota) });
  const entry = library?.find((e) => e.sha256 === item.value.sha256);
  const what = t("chat-bubbles.batch.importedAs", { name: entry ? bubbleEntryName(entry.name, locale) : item.value.id, version: item.value.version || "—" });
  return item.followed ? `${what} ${t("chat-bubbles.batch.followed")}` : what;
}

/** The 气泡库's batch import: progress while it runs, then one summary with every file until closed. */
export function BatchImport({ hostId }: { hostId: string }) {
  const { t, locale } = useI18n();
  const batch = useBubbles((s) => s.hosts[hostId]?.batch ?? null);
  const library = useBubbles((s) => s.hosts[hostId]?.library);
  const host = useHostLook(hostId)?.label ?? hostId;
  if (!batch) return null;
  const count = (outcome: BubbleBatchItem["outcome"]) => batch.items.filter((i) => i.outcome === outcome).length;
  return (
    <div data-bubble-batch={batch.finished ? "done" : "running"} className="mb-2 rounded-lg border border-border px-3 py-2 text-sm">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 font-medium text-foreground" role="status">
          {batch.finished
            ? t("chat-bubbles.batch.summary", { host, imported: count("imported"), present: count("present"), refused: count("refused") })
            : t("chat-bubbles.batch.progress", { host, n: batch.items.length + 1, total: batch.total, name: batch.current ?? "" })}
        </span>
        {batch.finished && <Button onClick={() => closeBatch(hostId)}>{t("chat-bubbles.batch.close")}</Button>}
      </div>
      {batch.items.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-0.5 text-xs">
          {batch.items.map((item, i) => (
            <li key={i} data-bubble-batch-item={item.outcome} className="flex min-w-0 gap-2">
              <span className="max-w-[45%] shrink-0 truncate text-foreground" title={item.name}>{item.name}</span>
              <span className={`min-w-0 break-words ${item.outcome === "refused" ? "text-danger" : "text-subtle"}`}>{batchLine(t, item, locale, library)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The host 我的聊天气泡 and 气泡库 act on (owner 2026-12-09: import from one computer into another host's library):
 * the Settings host when it has chat-bubbles-v1, else the first connected host that has it. `hosts`: every connected
 * host with the capability (the switcher's list).
 */
function useBubbleHost(): { hostId: string; hosts: readonly string[] } {
  const target = useSettingsTarget();
  const scope = useHostScope();
  const ids = scope.hosts.filter((h) => h.connected).map((h) => h.id);
  // A string, so the selector's value is stable between renders.
  const joined = useApp((s) => ids.filter((id) => hostData(s, id)?.features.has(CHAT_BUBBLES_FEATURE)).join("\n"));
  const hosts = joined ? joined.split("\n") : [];
  return { hostId: hosts.includes(target.hostId) ? target.hostId : hosts[0] ?? target.hostId, hosts };
}

/** The host switcher of the bubble settings (the title bar switcher's look, HostPicker); it sets the Settings host. */
function BubbleHostSwitch({ hostId, hosts }: { hostId: string; hosts: readonly string[] }) {
  const { t } = useI18n();
  const scope = useHostScope();
  const mode = hostPickerMode(scope, hostId);
  if (mode === "none") return null;
  return <span data-bubble-host={hostId}><HostPicker switcher value={hostId} onChange={setSettingsHost} mode={mode} only={hosts} title={t("chat-bubbles.hostTitle")} /></span>;
}

/** Saves an assistant's bubble (chat-bubbles-v1: a revision-checked config change); a refusal shows with its code. */
async function pickForAssistant(hostId: string, assistant: PaAssistant, ref: BubbleRef | null, t: T): Promise<void> {
  try {
    await updateAssistant(hostId, assistant, { kind: "chatBubble", chatBubble: ref });
  } catch (e) {
    services.ui.notice(t("chat-bubbles.saveFailed", { code: errorCode(e) }), "error");
  }
}

/** One assistant's row on 我的聊天气泡: its name (a link to its agent), its current bubble and 更换…. */
function AssistantChoiceRow({ hostId, assistant, disabled }: { hostId: string; assistant: PaAssistant; disabled: boolean }) {
  const { t } = useI18n();
  const look = useHostLook(hostId);
  const [busy, setBusy] = useState(false);
  const name = assistant.config.name;
  const label = assistant.sessionId ? <AgentLink id={assistant.sessionId} name={name} hostId={hostId} /> : name;
  return (
    <div data-bubble-assistant={assistant.id}>
      <BubbleChoice hostId={hostId} side="left" value={assistantBubble(assistant.config)} label={label} title={t("chat-bubbles.pickFor", { name })} hostNote={t("chat-bubbles.assistantHost", { host: look?.label ?? hostId })} disabled={disabled || busy}
        onPick={(ref) => { setBusy(true); void pickForAssistant(hostId, assistant, ref, t).finally(() => setBusy(false)); }} />
    </div>
  );
}

/**
 * Settings › 外观 › 我的聊天气泡: the same height whatever the library holds (owner 2026-12-09): the current choice for
 * me and for each assistant, each a compact row whose 更换… opens the picker; the packs themselves are 管理气泡库's.
 */
export function MyBubbleSection() {
  const { t, locale } = useI18n();
  const { hostId, hosts } = useBubbleHost();
  const switchable = hostPickerMode(useHostScope(), hostId) !== "none";
  const look = useHostLook(hostId);
  const supported = useBubblesSupported(hostId);
  const me = useBubbles((s) => s.hosts[hostId]?.me ?? null);
  const meError = useBubbles((s) => s.hosts[hostId]?.meError ?? null);
  // The owner's assistants (a shared user has none listed); archived ones keep their bubble but are not offered here.
  const assistants = usePa((s) => s.byHost[hostId]?.assistants) ?? [];
  const live = assistants.filter((a) => a.lifecycle !== "archived");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (supported) ensureHost(hostId);
  }, [supported, hostId]);
  const save = async (patch: Parameters<typeof setAppearance>[1]) => {
    setBusy(true);
    try {
      await setAppearance(hostId, patch);
    } catch (e) {
      services.ui.notice(t("chat-bubbles.saveFailed", { code: errorCode(e) }), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section id={settingsAnchorId("chat-bubbles")} title={t("chat-bubbles.mine")} info={t("chat-bubbles.mineInfo")} hint={look && !switchable ? t("chat-bubbles.onHost", { host: look.label }) : undefined} actions={<BubbleHostSwitch hostId={hostId} hosts={hosts} />}>
      {!supported ? (
        <Notice>{t("chat-bubbles.unsupported")}</Notice>
      ) : (
        <>
          {meError && <Notice>{t("chat-bubbles.saveFailed", { code: meError })}</Notice>}
          <SettingRow agents="none" source="host" label={t("chat-bubbles.enabled")} info={t("chat-bubbles.enabledInfo")}>
            <Toggle checked={me?.chatBubbleEnabled ?? true} disabled={!me || busy} onChange={(v) => void save({ chatBubbleEnabled: v })} label={t("chat-bubbles.enabled")} />
          </SettingRow>
          <BubbleChoice hostId={hostId} side="right" value={me?.chatBubble ?? null} label={t("chat-bubbles.me")} title={t("chat-bubbles.mine")} hostNote={t("chat-bubbles.libraryOn", { host: look?.label ?? hostId })} disabled={!me || busy || me.chatBubbleEnabled === false} onPick={(ref) => void save({ chatBubble: ref })} />
          {live.length > 0 && (
            <div className="border-t border-border pt-1" data-bubble-assistants="">
              <div className="flex items-center gap-1 pt-2 text-xs font-medium text-subtle">{t("chat-bubbles.assistants")}<InfoTip>{t("chat-bubbles.assistantsInfo")}</InfoTip></div>
              {live.map((a) => <AssistantChoiceRow key={a.id} hostId={hostId} assistant={a} disabled={false} />)}
            </div>
          )}
          <HoverPlayRow />
          <div className="flex flex-wrap justify-end gap-2 py-2">
            <Button onClick={() => void runImport(hostId, t, locale).then((ref) => ref && save({ chatBubble: ref }))}>{t("chat-bubbles.import")}</Button>
            <Button onClick={() => services.ui.openSettings(LIBRARY_PAGE as never)}>{t("chat-bubbles.manage")}</Button>
          </div>
          <ImportProblem hostId={hostId} />
        </>
      )}
    </Section>
  );
}

/** An assistant's 设置 › 聊天气泡 (assistant.settingsCard): its compact choice row. */
export function AssistantBubbleCard({ hostId, assistantId, readOnly }: AssistantCardProps) {
  const { t, locale } = useI18n();
  const supported = useBubblesSupported(hostId);
  const look = useHostLook(hostId);
  const assistant = usePa((s) => s.byHost[hostId]?.assistants.find((a) => a.id === assistantId) ?? null);
  const [busy, setBusy] = useState(false);
  if (!supported) return <Notice>{t("chat-bubbles.unsupported")}</Notice>;
  if (!assistant) return null;
  const pick = async (ref: BubbleRef | null) => {
    setBusy(true);
    await pickForAssistant(hostId, assistant, ref, t).finally(() => setBusy(false));
  };
  return (
    <>
      <BubbleChoice hostId={hostId} side="left" value={assistantBubble(assistant.config)} title={t("chat-bubbles.pickFor", { name: assistant.config.name })} hostNote={t("chat-bubbles.assistantHost", { host: look?.label ?? hostId })} disabled={readOnly || busy} onPick={(ref) => void pick(ref)} />
      {!readOnly && (
        <div className="flex flex-wrap justify-end gap-2 py-2">
          <Button onClick={() => void runImport(hostId, t, locale).then((ref) => ref && pick(ref))}>{t("chat-bubbles.import")}</Button>
          <Button onClick={() => services.ui.openSettings(LIBRARY_PAGE as never)}>{t("chat-bubbles.manage")}</Button>
        </div>
      )}
      {!readOnly && <ImportProblem hostId={hostId} />}
    </>
  );
}

/** Settings › 外观 › 气泡库: a thumbnail grid (filterable); a pack's previews, versions and 删除 open on click. */
export function LibraryPage() {
  const { hostId, hosts } = useBubbleHost();
  // Another host: the page starts over (no pack of one host opened on another's).
  return <LibraryOf key={hostId} hostId={hostId} hosts={hosts} />;
}

function LibraryOf({ hostId, hosts }: { hostId: string; hosts: readonly string[] }) {
  const { t, locale } = useI18n();
  const switchable = hostPickerMode(useHostScope(), hostId) !== "none";
  const look = useHostLook(hostId);
  const supported = useBubblesSupported(hostId);
  const host = useBubbles((s) => s.hosts[hostId]);
  const importing = !!host?.batch && !host.batch.finished;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  // Users' names for 使用中 (the owner's user list; a shared caller sees only its own usage, named 你).
  const [users, setUsers] = useState<Readonly<Record<string, string>>>({});
  useEffect(() => {
    if (!supported) return;
    void refreshHost(hostId).catch(() => {});
    void hostApi(hostId).users().then((list) => setUsers(Object.fromEntries((list?.users ?? []).map((u) => [u.id, u.displayName || u.name])))).catch(() => {});
  }, [supported, hostId]);
  if (!supported) return <Section title={t("chat-bubbles.library")} actions={<BubbleHostSwitch hostId={hostId} hosts={hosts} />}><Notice>{t("chat-bubbles.unsupported")}</Notice></Section>;
  const library = host?.library;
  const q = query.trim().toLowerCase();
  const shown = library && q ? library.filter((e) => [...(typeof e.name === "string" ? [e.name] : Object.values(e.name)), e.id].some((n) => n.toLowerCase().includes(q))) : library;
  const detail = open ? library?.find((e) => e.sha256 === open) : undefined;
  return (
    <>
      <Section id={settingsAnchorId("chat-bubbles-library")} title={t("chat-bubbles.library")} hint={look && !switchable ? t("chat-bubbles.onHost", { host: look.label }) : undefined}
        actions={<span className="flex items-center gap-2"><BubbleHostSwitch hostId={hostId} hosts={hosts} /><Button disabled={importing} onClick={() => void importPacks(hostId)}>{t("chat-bubbles.import")}</Button></span>}>
        <ImportProblem hostId={hostId} />
        <BatchImport hostId={hostId} />
        {host?.libraryError ? <Notice>{t("chat-bubbles.libraryError", { code: host.libraryError })}</Notice>
          : !library || !shown ? <Notice tone="info">{t("chat-bubbles.loading")}</Notice>
          : !library.length ? <Notice tone="info">{t("chat-bubbles.libraryEmpty")}</Notice>
          : (
            <>
              <div role="search" className="contents"><ListFilter count={library.length} value={query} onChange={setQuery} /></div>
              {!shown.length ? <p className="py-4 text-center text-xs text-subtle">{t("chat-bubbles.noMatch")}</p> : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 py-2" data-bubble-library="">
                  {shown.map((e) => (
                    <Tile key={e.sha256} radio={false} selected={false} data-bubble-row={e.sha256} onPick={() => setOpen(e.sha256)} name={bubbleEntryName(e.name, locale)} meta={entryMeta(e, t)}
                      badge={<>
                        {e.usedBy.length > 0 && <span className="shrink-0 rounded bg-accent/10 px-1 text-caption text-accent" title={t("chat-bubbles.inUseCount", { n: e.usedBy.length })} data-bubble-in-use="">{t("chat-bubbles.inUseShort")}</span>}
                        {e.newerVersion && <span className="shrink-0 rounded bg-surface-2 px-1 text-caption text-subtle" title={t("chat-bubbles.newer", { version: e.newerVersion.version })}>{t("chat-bubbles.newerShort")}</span>}
                      </>}>
                      <Thumb hostId={hostId} sha={e.sha256} side="right" />
                    </Tile>
                  ))}
                </div>
              )}
            </>
          )}
      </Section>
      <Section title={t("chat-bubbles.hoverPlay")}><HoverPlayRow /></Section>
      {detail && <LibraryDetail hostId={hostId} hostLabel={look?.label ?? hostId} entry={detail} users={users} onClose={() => setOpen(null)} />}
    </>
  );
}

/** One pack of the 气泡库, opened from its tile: previews (浅色 / 深色 / 窄栏), version, size, 使用中, 有新版本, 删除. */
function LibraryDetail({ hostId, hostLabel, entry, users, onClose }: { hostId: string; hostLabel: string; entry: BubbleLibraryEntry; users: Readonly<Record<string, string>>; onClose(): void }) {
  const { t, locale } = useI18n();
  const root = useOverlayRoot();
  const titleId = useId();
  useTrackOverlay(true);
  const name = bubbleEntryName(entry.name, locale);
  const assistants = usePa((s) => s.byHost[hostId]?.assistants ?? []);
  const meId = useBubbles((s) => s.hosts[hostId]?.me?.id ?? null);
  const mine = useBubbles((s) => s.hosts[hostId]?.me?.chatBubble?.sha256 === entry.sha256);
  // An assistant is an agent: its name links to it (GLOSSARY「{{agent}}链接」); a user is named, unknown ids stay visible.
  const who: ReactNode[] = entry.usedBy.map((u) => {
    if (u.kind === "personalAssistant") {
      const a = assistants.find((x) => x.id === u.id);
      return a?.sessionId ? <AgentLink key={u.id} id={a.sessionId} name={a.config.name} hostId={hostId} /> : <span key={u.id}>{a?.config.name ?? u.id}</span>;
    }
    return <span key={u.id}>{u.id === meId ? t("chat-bubbles.you") : users[u.id] ?? t("chat-bubbles.user", { id: u.id })}</span>;
  });
  const remove = async () => {
    if (!(await services.ui.confirm(t("chat-bubbles.deleteConfirm", { name, host: hostLabel }), true))) return;
    try {
      await deletePack(hostId, entry.sha256);
      onClose();
    } catch (e) {
      services.ui.notice(t("chat-bubbles.deleteFailed", { code: errorCode(e) }), "error");
    }
  };
  const sample = t("chat-bubbles.sample.mine");
  return createPortal(
    <div className="fixed inset-0 z-[151] flex items-start justify-center bg-black/30 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} data-bubble-detail={entry.sha256}
        className="flex max-h-[84vh] w-[40rem] max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto rounded-xl border border-border bg-surface p-4 shadow-2xl"
        onKeyDown={(e) => !isImeComposing(e) && e.key === "Escape" && (e.stopPropagation(), onClose())}>
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0 flex-1">
            <div id={titleId} className="truncate text-sm font-medium text-foreground">{name}</div>
            <div className="truncate text-xs text-subtle">
              {[t(entry.animated ? "chat-bubbles.animated" : "chat-bubbles.static"), entry.version ? t("chat-bubbles.version", { version: entry.version }) : null, `${Math.max(1, Math.round(entry.bytes / 1024))} KB`, entry.id, entry.sha256.slice(0, 8)].filter(Boolean).join(" · ")}
            </div>
          </div>
          <button type="button" autoFocus onClick={onClose} className="rounded-md p-1 text-muted hover:bg-surface-2" aria-label={t("chat-bubbles.batch.close")}>
            <Icon name="close" size="sm" />
          </button>
        </div>
        {/* 浅色 / 深色 / 窄栏 previews (DESIGN §3): the same layers as the timeline. */}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
          {(["light", "dark", "narrow"] as const).map((v) => (
            <div key={v} className={`flex flex-col gap-1 rounded-lg border border-border p-3 ${v === "dark" ? "bg-[#161616]" : "bg-[#ffffff]"}`} data-theme-preview={v === "dark" ? "dark" : "light"}>
              <span className={`text-caption ${v === "dark" ? "text-[#9a9a9a]" : "text-subtle"}`}>{t(PREVIEW_LABEL[v])}</span>
              <div className={`flex justify-end py-2 ${v === "narrow" ? "max-w-[9rem]" : ""}`}>
                <SampleBubble hostId={hostId} sha={entry.sha256} side="right" text={sample} mode={v === "dark" ? "dark" : "light"} narrow={v === "narrow"} />
              </div>
            </div>
          ))}
        </div>
        {/* 我的颜色 (chat-bubble-colors-v1): this viewer's text / fill for light and dark; hidden on hosts without it. */}
        <BubbleColorsEditor hostId={hostId} entry={entry} />
        {who.length > 0 && <div className="text-xs text-subtle">{t("chat-bubbles.inUse")}{who.map((w, i) => <Fragment key={i}>{i > 0 && (locale.startsWith("zh") ? "、" : ", ")}{w}</Fragment>)}</div>}
        {/* 有新版本: 更新 moves this connection's own selection; an assistant's moves on its 气泡 card. */}
        {entry.newerVersion && (mine
          ? <NewerVersion newer={entry.newerVersion} onUpdate={(n) => setAppearance(hostId, { chatBubble: { id: entry.id, sha256: n.sha256 } }).catch((e) => services.ui.notice(t("chat-bubbles.saveFailed", { code: errorCode(e) }), "error"))} />
          : <div className="text-xs text-subtle" data-bubble-newer={entry.newerVersion.sha256}>{t("chat-bubbles.newer", { version: entry.newerVersion.version })}</div>)}
        <div className="flex justify-end border-t border-border pt-3">
          <span title={who.length ? t("chat-bubbles.inUseNoDelete") : undefined}>
            <Button disabled={who.length > 0} onClick={() => void remove()}>{t("chat-bubbles.delete")}</Button>
          </span>
        </div>
      </div>
    </div>,
    root,
  );
}
