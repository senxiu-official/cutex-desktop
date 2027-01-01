// The sharing badge after a chip in the draft, and its small menu (mention grants v1, owner 2026-11-28): the chip carries
// what the recipient gets — 仅引用 / 可查看 / 可发消息 / 可委托 (+ duration). Read-only applies at once and lasts until
// revoked (no confirmation); messaging and delegation need the menu's 应用 and default to seven days. Esc discards an
// unapplied change. F2 opens the menu of the chip at the caret (Composer). Nothing pops up at Send: a chip that cannot
// be shared says why here, with 重试 / 仅发送引用 (MentionGrantNotice).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { createPortal } from "react-dom";
import { TriangleAlert, LoaderCircle } from "lucide-react";
import { useI18n } from "../i18n";
import { chipStatusText as statusText, whereText, chipTrouble, closeGrantMenu, currentLevel, DURATION_KEY, LEVEL_KEY, levelRank, openGrantMenu, shownLevel, useGrantMenu } from "../lib/mentionGrantMenu";
import { openLongTerm, useLongTermListed, useLongTermTarget } from "../lib/mentionGrantLongTerm";
import { GRANTS_PAGE } from "../lib/mentionGrantNav";
import { useApp } from "../store";
import { agentIndex } from "../lib/agentLook";
import { useTrackOverlay } from "../lib/openOverlays";
import { useOverlayRoot, useOwnerDocument } from "../lib/ownerContext";
import { checkChip, setChipLevel, useMentionGrants } from "../lib/mentionGrantStore";
import { chipAdds, defaultDuration, levelAllowed, levelsFor, needsApply, type ChipGrant, type GrantLevel, GRANT_DURATIONS, type GrantAgent, type GrantDuration } from "@cutex-desktop/cutex-client/mentions";
import { isAssistantSession, usePa } from "../lib/personalAssistantStore";
import { useArtifactWhere } from "../lib/artifactOrigins";

export function MentionGrantBadge({ draft, grantKey, recipient, recipientName, name }: { draft: string; grantKey: string; recipient: GrantAgent; recipientName: string; name: string }) {
  const { t } = useI18n();
  const chip = useMentionGrants(s => s.drafts[draft]?.[grantKey]);
  const open = useGrantMenu(s => s.open?.draft === draft && s.open.key === grantKey);
  const ref = useRef<HTMLButtonElement>(null);
  const where = useArtifactWhere(chip, recipient.hostId);
  // 改权限 (lib/mentionGrantLongTerm) asked for this chip's menu before its badge was on screen.
  const pending = useGrantMenu(s => s.pending?.draft === draft && s.pending.key === grantKey);
  useEffect(() => { if (pending && chip) openGrantMenu(draft, grantKey); }, [pending, chip, draft, grantKey]);
  if (!chip) return null;
  // Reach already enough (the recipient has it): a quiet 「已可查看」 badge that still opens the menu, where the level can
  // be raised (owner 2026-12-15: a second @ had no way from 可查看 to 发消息; the badge used to hide, F2 only).
  const quiet = chip.level !== "reference" && !chipAdds(chip) && !chip.failure;
  const trouble = chipTrouble(chip);
  const checking = chip.check.state === "checking" && chip.level !== "reference";
  const level = t(LEVEL_KEY[quiet ? shownLevel(chip) : chip.level]);
  const text = quiet ? t("mention-grants.chip.current", { level }) : needsApply(chip.level) ? t("mention-grants.chip.badgeTimed", { level, duration: t(DURATION_KEY[chip.duration]) }) : t("mention-grants.chip.badge", { level });
  return <>
    {<button ref={ref} type="button" data-grant-badge={chip.level} data-grant-state={trouble ? "trouble" : quiet ? "current" : chip.check.state}
      aria-haspopup="dialog" aria-expanded={open} aria-label={t("mention-grants.chip.open", { name, level })} data-tip={statusText(t, chip, recipientName, where) ?? text}
      onMouseDown={e => e.preventDefault()}
      onClick={e => { e.preventDefault(); e.stopPropagation(); if (open) closeGrantMenu(); else openGrantMenu(draft, grantKey); }}
      className={`ml-0.5 inline-flex h-[1em] shrink-0 items-center gap-0.5 self-center rounded px-1 text-[0.75em] leading-none ${trouble ? "bg-warn/15 text-warn" : chip.level === "reference" || quiet ? "bg-surface-2 text-subtle" : "bg-accent/15 text-accent"}`}>
      {checking ? <LoaderCircle size={10} className="animate-spin motion-reduce:animate-none" aria-hidden /> : trouble ? <TriangleAlert size={10} aria-hidden /> : null}
      <span className="whitespace-nowrap">{text}</span>
    </button>}
    {open && <GrantMenu draft={draft} chip={chip} recipient={recipient} recipientName={recipientName} name={name} anchorRef={ref} />}
  </>;
}

/** The menu: levels (each with what it gives), the duration for contact rights, 应用 / 取消; Esc discards. */
function GrantMenu({ draft, chip, recipient, recipientName, name, anchorRef }: { draft: string; chip: ChipGrant; recipient: GrantAgent; recipientName: string; name: string; anchorRef: React.RefObject<HTMLButtonElement | null> }) {
  const { t } = useI18n();
  useTrackOverlay(true);
  const doc = useOwnerDocument(), overlayRoot = useOverlayRoot();
  const [pending, setPending] = useState<{ level: GrantLevel; duration: GrantDuration } | null>(null);
  const shown = pending ?? { level: shownLevel(chip), duration: chip.duration };
  // What the recipient already has: marked 「当前」; a lower level (but 仅引用) cannot be reached by a send.
  const current = currentLevel(chip);
  const longTerm = useLongTermTarget(recipient, chip.resource);
  const listed = useLongTermListed(longTerm);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setAnchor(anchorRef.current), [anchorRef]);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const director = useApp(s => recipient.sessionId ? agentIndex(s).get(recipient.sessionId)?.isDirector === true : false);
  // A personal assistant takes requests and notes, never delegations (owner 2026-12-02): no 可委托 for one.
  const assistant = usePa(s => chip.resource.kind === "agent" && isAssistantSession(s, chip.resource.agent.hostId, chip.resource.agent.sessionId));
  useLayoutEffect(() => {
    const rect = anchor?.getBoundingClientRect();
    const el = box.current;
    if (!rect || !el) return;
    const win = el.ownerDocument.defaultView!;
    const width = el.offsetWidth, height = el.offsetHeight;
    const left = Math.max(8, Math.min(rect.left, win.innerWidth - width - 8));
    // Above the chip when there is room (the input box sits low), else below.
    const top = rect.top - height - 6 >= 8 ? rect.top - height - 6 : Math.min(rect.bottom + 6, win.innerHeight - height - 8);
    setAt({ left, top });
  }, [anchor]);
  useEffect(() => {
    // Esc closes the menu and drops what was not applied; it never reaches the input box (stop the turn).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); e.stopPropagation();
      closeGrantMenu();
    };
    const onDown = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node) && !(anchor?.contains(e.target as Node))) closeGrantMenu(); };
    doc.addEventListener("keydown", onKey, true);
    doc.addEventListener("pointerdown", onDown, true);
    box.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    return () => { doc.removeEventListener("keydown", onKey, true); doc.removeEventListener("pointerdown", onDown, true); };
  }, [anchor, doc]);
  const pick = (level: GrantLevel) => {
    if (!needsApply(level)) { setChipLevel(draft, recipient, chip.key, level); closeGrantMenu(); return; }
    setPending({ level, duration: needsApply(shown.level) && pending ? shown.duration : defaultDuration(level) });
  };
  const apply = () => { if (pending) setChipLevel(draft, recipient, chip.key, pending.level, pending.duration); closeGrantMenu(); };
  const where = useArtifactWhere(chip, recipient.hostId);
  const status = statusText(t, chip, recipientName, where);
  const kind = chip.resource.kind;
  return createPortal(
    <div ref={box} role="dialog" aria-modal="false" aria-label={t("mention-grants.chip.menu", { recipient: recipientName, name })} data-grant-menu=""
      style={{ position: "fixed", left: at?.left ?? -9999, top: at?.top ?? -9999 }}
      className="float z-[170] w-72 p-1 text-sm" onMouseDown={e => { if (!(e.target as HTMLElement).closest("select")) e.preventDefault(); }}>
      <div className="px-2.5 pt-1.5 pb-1">
        <div className="truncate text-xs text-subtle">{t("mention-grants.chip.recipient", { recipient: recipientName })}</div>
        <div className="truncate text-foreground">{name}</div>
        {chip.resource.kind === "artifact" && <div className="text-xs text-subtle">{t("mention-grants.chip.pinned", { version: chip.resource.version })}</div>}
        {/* Where it lives (owner 2026-12-02): a link names no host; this is the host it was copied on or found on. */}
        {where?.located && <div data-grant-where="" className="truncate text-xs text-subtle">{t("mention-grants.chip.where", { where: whereText(t, where) })}</div>}
      </div>
      <div role="radiogroup" aria-label={t("mention-grants.chip.menu", { recipient: recipientName, name })}>
        {levelsFor(kind).filter(level => !(assistant && level === "delegate")).map(level => {
          const below = level !== "reference" && current !== null && levelRank(level) < levelRank(current);
          const allowed = levelAllowed(chip, level) && !below;
          const hint = level === "reference" ? t("mention-grants.levelHint.reference") : level === "view"
            ? (chip.resource.kind === "artifact" ? t("mention-grants.levelHint.viewArtifact", { version: chip.resource.version }) : t("mention-grants.levelHint.viewAgent"))
            : t(level === "message" ? "mention-grants.levelHint.message" : "mention-grants.levelHint.delegate");
          const why = below ? t("mention-grants.levelBelowCurrent", { recipient: recipientName }) : t("mention-grants.levelNotAllowed");
          return <button key={level} type="button" role="radio" aria-checked={shown.level === level} disabled={!allowed} title={allowed ? undefined : why}
            data-grant-level={level} onClick={() => pick(level)}
            onKeyDown={e => {
              if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
              e.preventDefault();
              const all = [...(box.current?.querySelectorAll<HTMLElement>('[role="radio"]:not(:disabled)') ?? [])];
              const i = all.indexOf(e.currentTarget);
              all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
            }}
            className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none disabled:opacity-50 ${shown.level === level ? "text-foreground" : "text-muted"}`}>
            <span className="mt-0.5 w-3.5 shrink-0">{shown.level === level && <Icon name="checked" />}</span>
            <span className="min-w-0"><span className="block">{t(LEVEL_KEY[level])}{current === level && current !== "reference" && <span data-grant-current="" className="ml-1.5 rounded bg-surface-2 px-1 py-px text-[0.75em] text-subtle">{t("mention-grants.chip.currentTag")}</span>}</span><span className="block text-xs text-subtle">{allowed ? hint : why}</span></span>
          </button>;
        })}
      </div>
      {pending && needsApply(pending.level) && (
        <div className="mt-1 border-t border-border px-2.5 pt-2 pb-1.5">
          <label className="flex items-center justify-between gap-2 text-xs text-subtle">
            <span>{t("mention-grants.duration")}</span>
            <select value={pending.duration} onChange={e => setPending({ ...pending, duration: e.target.value as GrantDuration })} className="rounded border border-border bg-surface px-1.5 py-0.5 text-sm text-foreground">
              {GRANT_DURATIONS.map(d => <option key={d} value={d}>{t(DURATION_KEY[d])}</option>)}
            </select>
          </label>
          <p className="mt-1.5 text-xs text-subtle">{t("mention-grants.chip.applyNeeded")}</p>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setPending(null)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-surface-2">{t("mention-grants.cancel")}</button>
            <button type="button" data-grant-apply="" onClick={apply} className="rounded-md bg-accent px-2 py-1 text-xs text-on-accent">{t("mention-grants.apply")}</button>
          </div>
        </div>
      )}
      {director && shown.level !== "reference" && <p className="border-t border-border px-2.5 pt-1.5 pb-1 text-xs text-subtle">{t("mention-grants.chip.director", { recipient: recipientName })}</p>}
      {/* Lowering or revoking is a revoke in 共享的访问 (cutex has no update); long-term contact is the project's
          可见的外部智能体 (owner 2026-12-15: 「主人没找到」). Both open their page; nothing changes from here. */}
      {current !== null && current !== "reference" && <button type="button" data-grant-lower="" onClick={() => { closeGrantMenu(); useApp.getState().openSettings(GRANTS_PAGE); }}
        className="block w-full border-t border-border px-2.5 pt-1.5 pb-1 text-left text-xs text-accent hover:underline">{t("mention-grants.chip.lowerOrRevoke")}</button>}
      {longTerm && (listed
        ? <p data-grant-long-term="listed" className="border-t border-border px-2.5 pt-1.5 pb-1 text-xs text-subtle">{t("mention-grants.chip.longTermDone", { project: longTerm.projectName, name })}</p>
        : <button type="button" data-grant-long-term="" onClick={() => { closeGrantMenu(); openLongTerm(longTerm); }}
            className="block w-full border-t border-border px-2.5 pt-1.5 pb-1 text-left text-xs text-accent hover:underline">{t("mention-grants.chip.longTerm", { project: longTerm.projectName, name })}</button>)}
      {status && <p className={`flex items-start gap-1.5 border-t border-border px-2.5 pt-1.5 pb-1 text-xs ${chipTrouble(chip) ? "text-warn" : "text-subtle"}`}>
        <span className="min-w-0 flex-1">{status}</span>
        {chipTrouble(chip) && <button type="button" onClick={() => void checkChip(draft, recipient, chip.key)} className="shrink-0 underline">{t("mention-grants.retry")}</button>}
      </p>}
    </div>,
    overlayRoot,
  );
}
