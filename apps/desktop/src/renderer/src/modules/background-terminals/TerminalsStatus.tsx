// The 后台终端 status category: the agent's background terminals (CPU / memory, terminate). Capsule
// section and status-row chip share the rows. `/ps` (and the tool row's background chip) opens the
// list where the category lives; with no terminal it hands over to the sub-agents (`ps` "agents").
// With the agent disconnected a row reads 结果未确认: 终止 is greyed (with why) and 结束跟进 hides it here (S12).
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { BackgroundTerminal } from "../../../../shared/ipc";
import { StatusChip } from "../../components/StatusChip";
import { useI18n } from "../../i18n";
import { ARMED_BUTTON, ARMED_FRAME, useArmed } from "../../lib/armedConfirm";
import { LocalEndFollowUp } from "../../components/LocalEndFollowUp";
import { endLocalFollowUp } from "../../lib/localFollowUp";
import { useUiSignal } from "../../lib/uiSignal";
import { convApi, convNotify, convSignal, useConvScope } from "../../lib/conversationScope";
import { CAPSULE_ROW, CAPSULE_ROW_ACTION, CAPSULE_ROW_ICON, CAPSULE_ROW_META, capsuleRowActions } from "../../lib/capsuleRows";
import type { StatusBarProps } from "../slots";
import { useTerminals, type TerminalsData } from "./useTerminalsStatus";

function formatRss(kb: number | null): string {
  if (kb === null) return "";
  return kb > 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)} GB` : `${Math.round(kb / 1024)} MB`;
}

/** One background terminal (lib/capsuleRows): command · CPU / memory; terminate (and the disabled
 *  输出) take the meta's place on hover / focus. Terminate is click-twice (lib/armedConfirm). */
function TerminalRow({ term, onTerminate, claude, startedAt, onEndFollowUp }: { term: BackgroundTerminal; onTerminate(): Promise<void>; claude?: boolean; startedAt?: number; onEndFollowUp?(): void }) {
  const { t } = useI18n();
  const [armed, setArmed] = useArmed();
  const usage = [term.cpuPercent !== null && `${term.cpuPercent.toFixed(0)}%`, formatRss(term.rssKb)].filter(Boolean).join(" · ");
  const where = [term.cwd, term.osPid !== null && `pid ${term.osPid}`].filter(Boolean).join(" · ");
  if (onEndFollowUp) return <UnconfirmedTerminalRow term={term} where={where} onEndFollowUp={onEndFollowUp} />;
  return (
    <div data-capsule-row="" data-tip={`${term.command}\n${where}`} className={`${CAPSULE_ROW} border transition-colors ${armed ? ARMED_FRAME : "border-transparent hover:bg-hover"}`}>
      <span className={CAPSULE_ROW_ICON}>
        <Icon name="toolCommand" className={armed ? "text-danger" : ""} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-mono text-meta/[inherit] text-foreground">{term.command}</span>
        {claude && <span className="block text-caption text-subtle">{t("background-terminals.running")} · {startedAt ? t("background-terminals.started", { time: new Date(startedAt).toLocaleString() }) : t("background-terminals.startedUnknown")}</span>}
      </span>
      {armed ? <span className="shrink-0 text-caption/[inherit] text-danger">{t("background-terminals.terminateAgain")}</span> : usage && <span className={CAPSULE_ROW_META}>{usage}</span>}
      <span className={capsuleRowActions(armed)}>
        {!armed && !claude && (
          <button data-tip={t("background-terminals.output")} disabled className={CAPSULE_ROW_ACTION}>
            {t("background-terminals.output")}
          </button>
        )}
        <button
          onClick={() => {
            if (!armed) return setArmed(true);
            setArmed(false);
            void onTerminate();
          }}
          data-tip={t("background-terminals.terminate")}
          aria-label={t("background-terminals.terminate")}
          className={armed ? `${ARMED_BUTTON} shrink-0` : `${CAPSULE_ROW_ACTION} hover:text-danger`}
        >
          {armed ? t("background-terminals.terminate") : <Icon name="stop" size="xs" />}
        </button>
      </span>
    </div>
  );
}

/** A terminal of a disconnected agent: 结果未确认; 终止 greyed with why; 结束跟进 (click twice). */
function UnconfirmedTerminalRow({ term, where, onEndFollowUp }: { term: BackgroundTerminal; where: string; onEndFollowUp(): void }) {
  const { t } = useI18n();
  return (
    <div data-capsule-row="" data-terminal-unconfirmed="" data-tip={`${t("background-terminals.unconfirmedHint")}\n${term.command}\n${where}`} className={CAPSULE_ROW}>
      <span className={CAPSULE_ROW_ICON}>
        <Icon name="toolCommand" className="text-warn" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-mono text-meta/[inherit] text-foreground">{term.command}</span>
      </span>
      <span className={`${CAPSULE_ROW_META} text-warn-text`}>{t("background-terminals.unconfirmed")}</span>
      <span className={capsuleRowActions(false)}>
        <span data-tip={t("background-terminals.terminateOffline")}>
          <button disabled aria-label={t("background-terminals.terminate")} className={CAPSULE_ROW_ACTION}>
            <Icon name="stop" size="xs" />
          </button>
        </span>
        <LocalEndFollowUp onEnd={onEndFollowUp} words={{ label: "background-terminals.stopTracking", tip: "background-terminals.stopTrackingTip", done: "background-terminals.stoppedTracking" }} />
      </span>
    </div>
  );
}

function TerminalRows({ sessionId, data }: { sessionId: string; data: TerminalsData }) {
  const { t } = useI18n();
  const { threadId, terminals, refresh } = data;
  const conv = useConvScope();
  const terminate = async (processId: string) => {
    if (!threadId) return;
    try {
      await convApi(conv, sessionId).terminateBackgroundTerminal(sessionId, threadId, processId);
    } catch (e) {
      convNotify(conv, e instanceof Error ? e.message : String(e), "error");
    }
    refresh();
  };
  return (
    <div>
      {terminals.map((term) => (
        <TerminalRow
          key={term.processId}
          term={term}
          claude={data.claude}
          startedAt={data.startedAt?.[term.processId]}
          onTerminate={() => terminate(term.processId)}
          onEndFollowUp={data.unconfirmed && data.followUpKey ? () => endLocalFollowUp([data.followUpKey!(term.processId)]) : undefined}
        />
      ))}
      {data.claude && terminals.length > 0 && <p className="px-2 py-2 text-xs text-subtle">{t("background-terminals.agentOutputOnly")}</p>}
    </div>
  );
}

export function TerminalsMeta({ data }: { sessionId: string; data: TerminalsData }) {
  return <span>{data.terminals.length}</span>;
}

export function TerminalsBody({ sessionId, data }: { sessionId: string; data: TerminalsData }) {
  return <TerminalRows sessionId={sessionId} data={data} />;
}

/** Status-row chip「N 后台终端」+ the `/ps` requests. */
export function TerminalsStatusBar({ sessionId, inline, reveal }: StatusBarProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const data = useTerminals(sessionId);
  const n = data.terminals.length;
  const conv = useConvScope();
  useUiSignal("ps", (arg) => {
    if (arg === "agents") return;
    // Passed on to this conversation's sub-agent list (not whichever conversation has the focus).
    if (n === 0) return convSignal(conv, "ps", "agents");
    reveal("view", () => setOpen(true));
  });
  if (n === 0 || (!inline && !open)) return null;
  return (
    <StatusChip
      open={open}
      onOpenChange={setOpen}
      panelClassName="right-6 w-[28rem]"
      label={
        <>
          <Icon name="toolCommand" />
          {t("background-terminals.count", { n })}
        </>
      }
    >
      <TerminalRows sessionId={sessionId} data={data} />
    </StatusChip>
  );
}
