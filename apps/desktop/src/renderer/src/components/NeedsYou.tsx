// 需要你 (owner 2026-11-05): the tray's 通知中心 button, the bell in the status row and the one list both open
// (lib/needsYouView). The tray button is always there, dim at 0; the bell shows only when something waits, as a
// status-row chip of the same height (no avatars, no role words), so the composer under it never moves. The list is a
// floating panel (design 040 浮层: rounded-inner, shadow-e2) opened away from the tray's edge, at most a page of rows
// (lib/needsYouPage); each row is avatar · name (「就在这里」 when it is on screen) and the reason in a few words.
// A row opens the agent where its need is handled (lib/attentionActivate); × hides it until its need changes — on a host
// with cross-device read state (design 061) for the person on every device: exactly those items, by their keys.
// Settings entries (owner 2026-12-07): the header gear opens Settings › 通知 on the scope's focus host; a row's gear
// opens it on the row's host at the event it waits on (lib/notifySettingsNav).
import { useEffect, useRef, useState, type RefObject } from "react";
import { useHostOwnership } from "../lib/hostOwnership";
import { setSettingsHost } from "../lib/settingsHost";
import { requestSettingsReveal } from "../lib/settingsSearchView";
import { knownOr } from "../lib/unknownCode";
import { useApp } from "../store";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { reasonEvent } from "../lib/notifyTargets";
import { activateAttention } from "../lib/attentionActivate";
import { ALL_HOSTS } from "../lib/hostScope";
import { dismissNeed, dismissRuntimeError, runtimeErrorFingerprint } from "../lib/needsYouDismiss";
import { traySide, type PanelSide } from "../lib/anchoredPanel";
import { NEEDS_PAGED_LIST_HEIGHT, needsPage } from "../lib/needsYouPage";
import { needReason, useNeedsYouView, type IdentityRefusal, type NeedItem } from "../lib/needsYouView";
import { usePanes } from "../lib/paneStore";
import { useUiPrefs } from "../lib/prefs";
import { useSide } from "../lib/sideLayoutStore";
import { markReadOn, markSeenOn } from "../lib/turnUnread";
import { dismissNeeds } from "../lib/hostAttention";
import { dismissalsByAgent } from "../lib/workflowStepNeeds";
import { setViewScope } from "../lib/useHostScope";
import { isOnScreen } from "../lib/workspaces";
import { AnchoredPanel } from "./AnchoredPanel";
import { StatusAvatar } from "./AgentStatus";
import { AssistantFace } from "./AssistantFace";
import { HostMark } from "./HostMark";
import { CountBadge, Tag } from "./Tag";
import { FloatHead } from "./MenuParts";

/**
 * The tray's 通知中心: always shown; at 0 a dim bell without a number. `foot`: the same entry in the sidebar's foot
 * while the tray is not fixed (owner 2026-12-14; components/Sidebar), drawn like the foot's icons.
 */
export function TrayNeedsYou({ onUsed, foot = false }: { onUsed(): void; foot?: boolean }) {
  const { t } = useI18n();
  const { items } = useNeedsYouView();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const n = items.length;
  const label = t("tray.needsYou", { n });
  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-tray-item={foot ? undefined : ""}
        data-tray-needs={foot ? undefined : ""}
        data-sidebar-foot-item={foot ? "needs-you" : undefined}
        data-empty={n === 0 ? "" : undefined}
        className={foot ? `press-icon relative flex shrink-0 items-center rounded p-1.5 hover:bg-surface-2 ${n > 0 ? "text-attention" : "hover:text-foreground"} ${open ? "bg-surface-2" : ""}` : "tray-needs"}
        data-tip={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="notification" size={foot ? "sm" : "md"} />
        {n > 0 && <CountBadge count={n} className={foot ? "absolute -top-1 -right-1.5" : "absolute -top-1 -right-1"} />}
      </button>
      {open && <NeedsYouList anchor={trigger} side={traySide(trigger.current)} onClose={() => setOpen(false)} onUsed={onUsed} />}
    </>
  );
}

/** The bell in the status row: a chip like 「委托 2 ›」, only while something waits. Settings → 外观 keeps its switch. */
export function NeedsYouBell() {
  const { t } = useI18n();
  const { needsYouStrip } = useUiPrefs();
  const { items } = useNeedsYouView();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const n = items.length;
  if (!needsYouStrip || n === 0) return null;
  const label = t("tray.needsYou", { n });
  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-needs-you-bell=""
        data-tip={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-6 shrink-0 self-start items-center gap-1 rounded-ctl px-1.5 text-xs font-medium tabular-nums text-warn-text hover:bg-attention-soft ${open ? "bg-attention-soft" : ""}`}
      >
        <Icon name="notification" />
        {n}
      </button>
      {open && <NeedsYouList anchor={trigger} side="above" onClose={() => setOpen(false)} />}
    </>
  );
}

export function NeedsYouList({ anchor, side, onClose, onUsed }: { anchor: RefObject<HTMLElement | null>; side: PanelSide; onClose(): void; onUsed?(): void }) {
  const { t } = useI18n();
  const { items, elsewhere, scope, identity } = useNeedsYouView();
  // 「就在这里」 follows the panes and Shelves.
  usePanes((s) => s.layout);
  useSide((s) => s.layout);
  const [requested, setRequested] = useState(0);
  const { page, pages, rows } = needsPage(items, requested);
  const listBox = useRef<HTMLDivElement>(null);
  // A new page starts at its top (the list scrolls only when a short window squeezes it).
  const setPage = (next: number) => {
    setRequested(next);
    if (listBox.current) listBox.current.scrollTop = 0;
  };
  const open = (item: NeedItem) => {
    activateAttention(item.chip, item.need, item.host);
    onClose();
    onUsed?.();
  };
  const dismiss = (item: NeedItem) => {
    if (item.workflow) {
      // A workflow run's hidden steps: the host dismisses per step session.
      for (const [agentId, keys] of dismissalsByAgent(item.workflow)) dismissNeeds(item.host, agentId, keys);
      return;
    }
    if (item.itemKeys) {
      // The host keeps it: these items go for the person; a failed reply waiting under 出错 is read (that exact one).
      // An assistant card from the host (r305): its items are the assistant agent's.
      dismissNeeds(item.host, item.assistant?.sessionId ?? item.chip.id, item.itemKeys);
      if (item.failedUnread) markReadOn(item.host, item.chip.id);
      return;
    }
    if (item.chip.signal === "needsYou") return dismissNeed(item.key, item.need);
    const fp = runtimeErrorFingerprint(item.row?.session.runtime);
    if (fp) dismissRuntimeError(item.key, fp);
    markSeenOn(item.host, item.chip.id);
  };
  const label = t("needsYou.label");
  const settings = (hostId: string | undefined, event?: string) => {
    // Loaded on use: the Settings navigation stays out of the status row's and tray's imports.
    void import("../lib/notifySettingsNav").then((m) => m.openNotifySettings({ ...(hostId ? { hostId } : {}), ...(event ? { event } : {}) }));
    onClose();
    onUsed?.();
  };

  return (
    <AnchoredPanel anchor={anchor} side={side} label={t("tray.needsYou", { n: items.length })} onClose={onClose} data-needs-list="">
      <FloatHead title={label} count={items.length > 0 && <CountBadge count={items.length} />} right={
        <button
          type="button"
          data-needs-settings=""
          onClick={() => settings(scope.focus)}
          aria-label={t("needsYou.settings")}
          data-tip={t("needsYou.settings")}
          className="flex size-6 items-center justify-center rounded-chip text-subtle hover:bg-hover hover:text-foreground"
        >
          <Icon name="settings" size="sm" />
        </button>
      } />
      <div
        ref={listBox}
        data-needs-rows=""
        className="min-h-0 overflow-y-auto px-1.5 pb-1.5"
        // Paged: every page is as high as a full one, so turning pages never moves the panel's edge or the pager.
        style={pages > 1 ? { flex: `0 1 ${NEEDS_PAGED_LIST_HEIGHT}` } : undefined}
      >
        {rows.length === 0 && <p className="px-1.5 py-3 text-meta text-muted">{t("tray.needsEmpty")}</p>}
        {rows.map((item) => (
          <Row key={item.key} item={item} scopeMarks={scope.showHostMarks ? scope.host(item.host) : null} onOpen={() => open(item)} onDismiss={() => dismiss(item)} onSettings={() => settings(item.host, rowEvent(item))} />
        ))}
      </div>
      {identity.map((r) => <IdentityNotice key={r.hostId} hostId={r.hostId} code={r.code} label={scope.host(r.hostId)?.view.label ?? r.hostId} onLeave={() => { onClose(); onUsed?.(); }} />)}
      {elsewhere > 0 && (
        <button
          type="button"
          onClick={() => {
            void setViewScope(ALL_HOSTS);
            onClose();
          }}
          data-tip={t("needsYou.otherHostsHint", { n: elsewhere })}
          className="mx-1.5 mb-1.5 flex h-7 shrink-0 items-center rounded-ctl px-2 text-meta text-warn-text hover:bg-attention-soft"
        >
          {t("needsYou.otherHosts", { n: elsewhere })}
        </button>
      )}
      {pages > 1 && (
        <div className="flex h-8 shrink-0 items-center justify-between border-t border-border px-1.5 text-meta text-muted">
          <button type="button" aria-label={t("tray.needsPrevious")} disabled={page === 0} onClick={() => setPage(page - 1)} className="flex size-6 items-center justify-center rounded-chip hover:bg-hover disabled:opacity-30 disabled:hover:bg-transparent">
            <Icon name="back" />
          </button>
          <span aria-live="polite" className="tabular-nums">{t("tray.needsPage", { page: page + 1, pages })}</span>
          <button type="button" aria-label={t("tray.needsNext")} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="flex size-6 items-center justify-center rounded-chip hover:bg-hover disabled:opacity-30 disabled:hover:bg-transparent">
            <Icon name="collapsed" />
          </button>
        </div>
      )}
    </AnchoredPanel>
  );
}

/**
 * A host that cannot tell whose read state this is (design 061; cutex user_layout attention_owner_bucket): its reads
 * and ×s stay on this device until that is settled, and the line says how (owner 2026-12-26: never a sentence without
 * an action). Several owner keys and no confirmed owner person: 「是我」 here where cutex allows it (this machine, or an
 * SSH host connected as owner), else that host's 主机信息. This device's key is not one of the host's: Settings › 你,
 * whose row for the host remembers it.
 */
function IdentityNotice({ hostId, code, label, onLeave }: { hostId: string; code: IdentityRefusal; label: string; onLeave(): void }) {
  const { t } = useI18n();
  const own = useHostOwnership(hostId);
  const [busy, setBusy] = useState(false);
  // The outcome stays in the line (the list may be the tray's, with no conversation to toast in): confirmed, the host
  // is read again and the line goes; refused, it says why.
  const [failed, setFailed] = useState<string | null>(null);
  // A failure belongs to the refusal it answered: a new one (e.g. now 不认识这台设备) starts clean.
  useEffect(() => setFailed(null), [code]);
  const unconfirmed = code === "attention_owner_identity_unconfirmed";
  const confirmHere = unconfirmed && own.canConfirmHere;
  const run = async () => {
    if (!confirmHere) {
      setSettingsHost(hostId);
      // Opened at the card and flashed (Settings › 你's 你在各主机上 is far down the page).
      const [tab, anchor] = unconfirmed ? (["access", "hostInfo"] as const) : (["me", "access"] as const);
      useApp.getState().openSettings(tab, { anchor });
      requestSettingsReveal(anchor);
      onLeave();
      return;
    }
    setBusy(true);
    setFailed(null);
    try {
      const r = await own.confirmMine();
      // Known refusals in the app's words; anything else generic words with the code (lib/unknownCode), never the host's English.
      if (!r.ok) setFailed(knownOr(t, "needsYou.identity.failed", r.error.code, "needsYou.identity.failed"));
    } finally {
      setBusy(false);
    }
  };
  const text = t(unconfirmed ? "needsYou.identity.unconfirmed" : "needsYou.identity.unknownDevice", { host: label });
  const action = confirmHere ? (busy ? t("host.own.confirming") : t("host.own.confirm")) : t(unconfirmed ? "needsYou.identity.openHost" : "needsYou.identity.openMe");
  return (
    <div data-needs-identity={code} className="mx-3 mb-1.5 flex shrink-0 items-center gap-2 text-caption text-muted">
      <span className={`min-w-0 flex-1 ${failed ? "text-danger-text" : ""}`} role={failed ? "alert" : undefined}>{failed ?? text}</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void run()}
        data-tip={t(confirmHere ? "needsYou.identity.confirmHint" : unconfirmed ? "needsYou.identity.openHostHint" : "needsYou.identity.openMeHint", { host: label })}
        className="shrink-0 rounded-chip px-1.5 py-0.5 font-medium text-accent hover:bg-hover disabled:opacity-50"
      >
        {action}
      </button>
    </div>
  );
}

/** The event a row waits on: its one reason (several or none: the page). */
function rowEvent(item: NeedItem): string | undefined {
  if (item.chip.signal !== "needsYou" || item.need?.reasons.length !== 1) return undefined;
  return reasonEvent(item.need.reasons[0]);
}

function Row({ item, scopeMarks, onOpen, onDismiss, onSettings }: { item: NeedItem; scopeMarks: Parameters<typeof HostMark>[0]["host"] | null | undefined; onOpen(): void; onDismiss(): void; onSettings(): void }) {
  const { t } = useI18n();
  const { chip, row } = item;
  const here = isOnScreen({ kind: "agent", hostId: item.host, key: chip.id });
  const reason = needReason(t, item);
  const approvalsOnly = chip.signal === "needsYou" && item.need?.reasons.length === 1 && item.need.reasons[0] === "approval";
  return (
    <div data-need={item.key} className="group relative flex h-11 items-center rounded-ctl hover:bg-hover has-[:focus-visible]:bg-hover">
      <button
        type="button"
        data-need-row=""
        data-panel-row=""
        onClick={onOpen}
        data-tip={approvalsOnly ? t("needsYou.openApprovals") : `${chip.name} · ${reason}`}
        className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-ctl pr-14 pl-1.5 text-left outline-none"
      >
        {row ? (
          <StatusAvatar hostId={item.host} name={row.name} initial={row.initial} color={row.color} avatar={row.session.avatar} seed={row.session.cutexSessionId} size={28} signal="idle" />
        ) : item.assistant ? (
          <AssistantFace hostId={item.host} name={item.chip.name} sessionId={item.assistant.sessionId} size={28} />
        ) : item.workflow ? (
          <span data-need-workflow="" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted">
            <Icon name="workflow" size="sm" />
          </span>
        ) : (
          <span className="size-7 shrink-0" />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium">{chip.name}</span>
            {scopeMarks && <HostMark host={scopeMarks} dotOnly />}
            {here && <Tag tone="accent">{t("tray.needsHere")}</Tag>}
          </span>
          <span className={`truncate text-meta ${chip.signal === "error" ? "text-danger" : "text-warn-text"}`}>{reason}</span>
        </span>
      </button>
      <button
        type="button"
        data-need-settings=""
        onClick={onSettings}
        aria-label={t("needsYou.rowSettings")}
        data-tip={t("needsYou.rowSettings")}
        className="absolute right-8 flex size-6 items-center justify-center rounded-chip text-subtle opacity-0 group-hover:opacity-100 hover:bg-surface-2 hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <Icon name="settings" size="xs" />
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t("needsYou.dismiss")}
        data-tip={t("needsYou.dismiss")}
        className="absolute right-1.5 flex size-6 items-center justify-center rounded-chip text-subtle opacity-0 group-hover:opacity-100 hover:bg-surface-2 hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
