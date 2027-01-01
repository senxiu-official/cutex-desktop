// Earlier side chats, read-only (archive.ts; owner 2026-12-22, direction B): the 「之前的 (N)」 list, one of them looked at
// again, the one a side chat took over from after a restart (above it), and 带上之前的内容. Each takes an archived chat by
// id, so a later card with several side chats (direction A) can use them as they are.
import { useMemo, type MouseEvent } from "react";
import { Icon, ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { useApp } from "../../store";
import { openMenuFrom } from "../../lib/contextMenu";
import { shortTime } from "../../lib/refs";
import { AgentMarkdownScope } from "../../components/AgentMarkdownScope";
import { btn } from "../../components/Button";
import { firstAsk, sideAgentKey, useSideArchive, useSideArchives, type SideArchived } from "./archive";
import { turnLabelOf } from "./hooks";
import { sideEntries } from "./model";
import { SideEntry } from "./SideEntry";
import { setSideCarry, sideKey, useSides } from "./state";

/** "14:20" today, else "11-27 14:20" (local time) of a unix time in ms. */
function whenText(ms: number): string {
  const seconds = ms / 1000;
  return new Date(ms).toDateString() === new Date().toDateString() ? shortTime(seconds).slice(6) : shortTime(seconds);
}

/** 「之前的 (N)」: the agent's earlier side chats, newest first; picking one shows it (`onPick`). */
export function SideArchiveButton({ hostId, sessionId, onPick }: { hostId: string; sessionId: string; onPick(chatId: string): void }) {
  const { t } = useI18n();
  const archives = useSideArchives(hostId, sessionId);
  if (!archives.length) return null;
  const open = (e: MouseEvent<HTMLButtonElement>) => {
    const s = useApp.getState();
    openMenuFrom(e.currentTarget, archives.map(a => {
      const turn = turnLabelOf(s, hostId, sessionId, a.chat.anchorTurnId);
      return { label: [turn, firstAsk(a.chat) || t("side-chat.title")].filter(Boolean).join(" "), icon: <ICONS.sideChat size={14} />,
        hint: `${whenText(a.endedAt)} · ${t("side-chat.readOnly")}`, onSelect: () => onPick(a.chat.id) };
    }), { owner: `side-chat-archive:${hostId}:${sessionId}` });
  };
  return <button type="button" data-side-archive-button="" data-tip={t("side-chat.earlierHint")} onClick={open}
    className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-muted hover:bg-hover hover:text-foreground">
    <Icon name="history" size="xs" />{t("side-chat.earlier", { count: archives.length })}<Icon name="expand" size="xs" />
  </button>;
}

/** Why it ended, as the owner knows it. */
function endedText(t: ReturnType<typeof useI18n>["t"], a: SideArchived): string {
  return t(a.reason === "restarted" ? "side-chat.endedRestarted" : a.reason === "reopened" ? "side-chat.endedReopened" : "side-chat.endedClosed");
}

/** The entries of an archived chat, as the live one shows them. */
function ArchivedEntries({ hostId, sessionId, archived, dim = false }: { hostId: string; sessionId: string; archived: SideArchived; dim?: boolean }) {
  const entries = useMemo(() => sideEntries(archived.chat), [archived.chat]);
  return <div data-side-archived-entries={archived.chat.id} className={`flex flex-col gap-4 ${dim ? "opacity-60" : ""}`}>
    <AgentMarkdownScope paneId={`side-chat-archive:${archived.chat.id}`} hostId={hostId} sessionId={sessionId} visible>
      {entries.map(entry => <SideEntry key={entry.id} entry={entry} />)}
    </AgentMarkdownScope>
  </div>;
}

/**
 * One earlier side chat, looked at again: read-only, with the way back and 带上这段内容 — into the open side chat
 * (`onCarry`), or into a new one when none is open.
 */
export function SideArchiveView({ hostId, sessionId, chatId, onBack, onCarry, carryLabel }: {
  hostId: string; sessionId: string; chatId: string; onBack(): void; onCarry: (() => void) | null; carryLabel: string;
}) {
  const { t } = useI18n();
  const archived = useSideArchive(s => s.byAgent[`${hostId}\0${sessionId}`]?.find(a => a.chat.id === chatId));
  const turn = useApp(s => turnLabelOf(s, hostId, sessionId, archived?.chat.anchorTurnId));
  return <div data-side-archive-view={chatId} className="flex h-full min-h-0 flex-col">
    <div className="flex items-center gap-2 border-b border-border px-4 py-1.5 text-xs text-muted">
      <button type="button" data-side-archive-back="" className="flex shrink-0 items-center gap-1 text-accent hover:underline" onClick={onBack}><Icon name="back" size="xs" />{t("side-chat.backToCurrent")}</button>
      {archived && <span className="ml-auto min-w-0 truncate">{[turn && t("side-chat.fromTurn", { turn }), endedText(t, archived), whenText(archived.endedAt), t("side-chat.readOnly")].filter(Boolean).join(" · ")}</span>}
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5">
        {archived ? <ArchivedEntries hostId={hostId} sessionId={sessionId} archived={archived} /> : <p className="py-8 text-center text-sm text-subtle">{t("side-chat.archiveGone")}</p>}
      </div>
    </div>
    {archived && <div className="mx-auto flex w-full max-w-3xl shrink-0 items-center gap-2 px-4 pb-4">
      <span className="min-w-0 flex-1 text-xs text-subtle">{t("side-chat.readOnlyHint")}</span>
      <button type="button" data-side-archive-carry="" disabled={!onCarry} className={btn({ size: "sm" })} onClick={() => onCarry?.()}><Icon name="quote" />{carryLabel}</button>
    </div>}
  </div>;
}

/**
 * Above a side chat that took over after its host lost the earlier one (a runtime / daemon restart): what was said there,
 * read-only and dimmed, and 带上之前的内容 (the model doesn't see it otherwise).
 */
export function SidePreviousChat({ hostId, sessionId, chatId, previousId }: { hostId: string; sessionId: string; chatId: string; previousId: string }) {
  const { t } = useI18n();
  const archived = useSideArchive(s => s.byAgent[`${hostId}\0${sessionId}`]?.find(a => a.chat.id === previousId));
  const carried = useSides(s => { const v = s.views[sideKey(hostId, chatId)]; return v?.carry?.chatId === previousId || !!v?.carriedIds?.includes(previousId); });
  const locked = useSides(s => !!s.views[sideKey(hostId, chatId)]?.pendingMessage);
  if (!archived) return null;
  return <div data-side-previous={previousId} className="flex flex-col gap-3 border-b border-border pb-4">
    <ArchivedEntries hostId={hostId} sessionId={sessionId} archived={archived} dim />
    <div className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
      <Icon name="tip" size="xs" className="shrink-0" />
      <span className="min-w-0 flex-1">{t("side-chat.restartedNotice")}</span>
      {carried ? <span data-side-carried="" className="shrink-0 text-subtle">{t("side-chat.carried")}</span>
        : <button type="button" data-side-carry="" disabled={locked} className="shrink-0 text-accent hover:underline disabled:opacity-40" onClick={() => setSideCarry(hostId, chatId, { chatId: previousId })}>{t("side-chat.carry")}</button>}
    </div>
  </div>;
}

/** Above the composer: the earlier side chat going along with the next message, and remove. */
export function SideCarryChip({ hostId, sessionId, chatId, locked }: { hostId: string; sessionId: string; chatId: string; locked: boolean }) {
  const { t } = useI18n();
  const carry = useSides(s => s.views[sideKey(hostId, chatId)]?.carry);
  // Subscribed: the archive may drop it meanwhile (its limits), and then it says so (review 1d81cf45b P2-3).
  const archived = useSideArchive(s => carry ? s.byAgent[sideAgentKey(hostId, sessionId)]?.find(a => a.chat.id === carry.chatId) : undefined);
  if (!carry) return null;
  const ask = archived ? firstAsk(archived.chat) : "";
  return <div data-side-carry-chip={archived ? "" : "gone"} className={`mb-2 flex min-w-0 items-center gap-2 rounded-lg border-l-2 bg-surface-2 px-2.5 py-1.5 text-xs ${archived ? "border-accent text-subtle" : "border-warn text-warn-text"}`}>
    <Icon name="history" size="xs" className="shrink-0" />
    <span className="min-w-0 flex-1 truncate" data-tip={t(archived ? "side-chat.carryHint" : "side-chat.carryGone")}>{archived ? `${t("side-chat.carrying")}${ask ? ` · ${ask}` : ""}` : t("side-chat.carryGone")}</span>
    <button type="button" disabled={locked} aria-label={t("side-chat.carryRemove")} data-tip={t("side-chat.carryRemove")} className="shrink-0 rounded p-0.5 hover:bg-hover disabled:opacity-40" onClick={() => setSideCarry(hostId, chatId, null)}><Icon name="close" size="xs" /></button>
  </div>;
}
