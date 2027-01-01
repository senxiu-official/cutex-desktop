import { useEffect, useState } from "react";
import type { SessionResource } from "@cutex-desktop/protocol";
import { Icon } from "@cutex-desktop/ui-icons";
import { apiFor } from "../../../bridge";
import { Avatar } from "../../../components/Avatar";
import { useI18n, type MessageKey } from "../../../i18n";
import { statusWords } from "../../../lib/delegationStatusWords";
import { delegationStatus } from "../../../lib/delegations";
import { captureHostAction } from "../../../lib/hostSwitch";
import { firstSentence, taskId, type Assignment, type Communication, type Result } from "./model";
import type { DelegationHeader } from "../../../lib/delegationHeaders";
import { original, type Original } from "./original";

function FullText({ host, row }: { host: string; row: Assignment | Result }) {
  const { t } = useI18n();
  const [body, setBody] = useState<Original>();
  const [request, setRequest] = useState<Original>();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    const current = captureHostAction(host);
    const valid = () => mounted && current();
    void original(apiFor(host), row, valid, request).then(result => {
      if (!valid()) return;
      if (result) setBody(result);
      else setError("");
    }, err => { if (valid()) setError(String(err)); });
    return () => { mounted = false; };
  }, [host, row, request]);
  return <>
    <div>{body?.text}</div>
    {error !== null ? <span role="status" className="text-xs text-danger">{t("projects.comms.unavailable")} {error}</span>
      : request === body ? <span role="status" className="text-xs text-muted">{t("projects.comms.loading")}</span>
      : body?.next != null && <button className="text-xs text-accent hover:underline" onClick={() => setRequest(body)}>{t("delegation.loadMore")}</button>}
  </>;
}

const eventLabels = new Map<string, MessageKey>(
  (["create", "update", "setState", "refs", "undo", "setPinOrder", "choiceChanged"] as const)
    .map(k => [k, `projects.comms.event.${k}`] as const),
);

const kindLabels = {
  assignment: "projects.comms.assignment", result: "projects.comms.result",
  note: "projects.comms.note", wake: "projects.comms.wake",
} as const;

/** A delegation line's label (a revision, an attempt …: lib/delegationHeaders); an unknown one says so (its code shows beside). */
function delegationWords(t: ReturnType<typeof useI18n>["t"], header: DelegationHeader): string {
  switch (header.kind) {
    case "revision": return t("projects.comms.delegation.revision", { id: header.revision });
    case "attempt": return t("projects.comms.delegation.attempt", { n: header.attempt });
    case "continue": return t("projects.comms.delegation.continue", { n: header.attempt });
    case "reminder": return t("projects.comms.delegation.reminder");
    case "results": return t("projects.comms.delegation.results");
    default: return t("projects.comms.delegation.unknown");
  }
}

interface RowProps {
  row: Communication;
  host: string;
  members: ReadonlyMap<string, SessionResource>;
  openTasks: ReadonlySet<string>;
  assignments: ReadonlyMap<string, Assignment>;
  anchor: string;
  clock: Intl.DateTimeFormat;
  onMember(id: string): void;
  jump(assignment: Assignment): void;
}

export function CommunicationRow({ row, host, members, openTasks, assignments, anchor, clock, onMember, jump }: RowProps) {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const assignment = assignments.get(taskId(row) ?? "");
  const tip = assignment && t("projects.comms.jump", { title: assignment.text });
  const jumpLink = assignment && row.kind !== "assignment" && (
    <button className="shrink-0 rounded p-0.5 text-muted hover:bg-surface-2 hover:text-foreground" data-tip={tip} aria-label={tip} onClick={() => jump(assignment)}>
      <Icon name="up" size="xs" />
    </button>
  );
  const date = new Date(row.at);
  const time = <time className="shrink-0 text-xs tabular-nums text-muted" dateTime={date.toISOString()} data-tip={date.toLocaleString(locale)}>{clock.format(date)}</time>;
  if (row.kind === "agenda") {
    const { event } = row;
    const code = event.kind;
    const key = eventLabels.get(code);
    const actor = members.get(event.actor);
    return <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
      <Icon name="agenda" size="xs" />
      {actor && <button className="inline-flex max-w-24 shrink-0 items-center gap-1 rounded hover:underline"
        aria-label={t("projects.comms.focus", { name: actor.displayName })} onClick={() => onMember(event.actor)}>
        <Avatar name={actor.displayName} avatar={actor.avatar} seed={event.actor} size={16} />
        <span className="truncate">{actor.displayName}</span>
      </button>}
      <button className={expanded ? "min-w-0 wrap-anywhere text-left" : "min-w-0 truncate hover:underline"} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {[key ? t(key) : code, row.text, event.title].filter(Boolean).join(" · ")}
      </button>
      {time}
    </div>;
  }

  const own = row.from === anchor;
  // A note / wake that starts with a delegation line (a revision, an attempt, a reminder …) reads as that delegation's
  // row: its label, the delegation's title and the text after the line — never the raw line (owner 2026-12-30).
  const header = row.kind === "note" || row.kind === "wake" ? row.delegation : undefined;
  const variant = header ? delegationWords(t, header) : null;
  const type = variant ?? t(kindLabels[row.kind]);
  const sender = members.get(row.from)!;
  const recipient = members.get(row.to)!;
  function identity(agent: SessionResource, small: boolean) {
    const id = agent.cutexSessionId;
    const label = t("projects.comms.focus", { name: agent.displayName });
    const active = !small && openTasks.has(id);
    return <button className="inline-flex shrink-0 items-center rounded-md"
      onClick={() => onMember(id)} data-tip={active ? label + " · " + t("projects.comms.active") : label} aria-label={label}>
      <span className="relative">
        <Avatar name={agent.displayName} avatar={agent.avatar} seed={id} size={small ? 20 : 36} />
        {active && <span className="absolute right-0 -bottom-1 rounded-full bg-background p-0.5 text-accent"><Icon name="delegation" size="xs" /></span>}
      </span>
    </button>;
  }
  const summary = row.kind === "assignment" ? row.text
    : header ? [assignment?.text, firstSentence(header.text)].filter(Boolean).join(" · ") || type
    : firstSentence(row.text) || assignment?.text || type;
  const status = row.kind === "assignment" ? statusWords(t, delegationStatus(row.ask), recipient.displayName) : null;
  const failed = "state" in row && ["failed", "quarantined", "discarded"].includes(row.state);
  const icon = { assignment: "delegation", result: "delegation", note: "messageNote", wake: "message" } as const;
  const progress = row.kind === "assignment" ? row.ask.attempt?.progress?.at(-1)?.text : null;
  return <div className={`flex min-w-0 items-start gap-2.5 ${own ? "flex-row-reverse pl-[6%]" : "pr-[6%]"}`}>
    {identity(sender, false)}
    <div className={`flex min-w-0 flex-col gap-1 ${own ? "items-end" : "items-start"}`}>
      {/* A narrow column (a Shelf at ~230 px): the name, status and time wrap onto lines of their own rather than run past the edge. */}
      <div className={`flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted ${own ? "flex-row-reverse" : ""}`} data-comms-row-head="">
        <button className="max-w-full shrink-0 truncate font-medium hover:underline" data-tip={sender.displayName}
          onClick={() => onMember(row.from)}>{sender.displayName}</button>
        {status && <span data-tip={[status, progress].filter(Boolean).join("\n")}
          className="max-w-[min(7rem,100%)] shrink-0 truncate rounded-full bg-surface-2 px-1.5" data-comms-row-status="">{status}</span>}
        {variant && <span className="max-w-[min(12rem,100%)] shrink-0 truncate rounded-full bg-surface-2 px-1.5" data-tip={variant} data-comms-row-variant={header!.kind}>{variant}</span>}
        {header?.kind === "unknown" && <code className="max-w-[min(9rem,100%)] shrink-0 truncate font-mono" data-tip={header.code} data-comms-row-code="">{header.code}</code>}
        {failed && <span data-tip={row.state} className="shrink-0 text-danger">{t("agentMsg.state.failed")}</span>}
        {time}
      </div>
      <div className={`min-w-0 max-w-full rounded-2xl px-3 py-2 ${own ? "rounded-tr-sm bg-peer" : "rounded-tl-sm bg-surface-2"}`}>
        <div className="flex min-w-0 items-center gap-1.5">
          {identity(recipient, true)}
          <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="flex min-w-0 items-center gap-1.5 rounded text-left text-sm hover:underline">
            <span className={row.kind === "result" ? "shrink-0 text-accent" : "shrink-0 text-muted"} data-tip={type}><Icon name={header ? "delegation" : icon[row.kind]} size="xs" /></span>
            <span className="sr-only">{type}</span>
            <span className={status ? "truncate font-medium" : "truncate"}>{summary}</span>
          </button>
          {jumpLink}
        </div>
        {expanded && <div className="selectable mt-2 border-t border-border pt-2 text-sm whitespace-pre-wrap wrap-anywhere">
          {/* A delegation line's label already heads the row (the chip): not again here. */}
          <div className="mb-1 text-xs text-muted">{sender.displayName} → {recipient.displayName}{variant ? "" : ` · ${type}`}</div>
          {progress && <div className="mb-1 text-xs text-muted">{progress}</div>}
          {"ask" in row ? <FullText host={host} row={row} /> : header ? header.text : row.text}
        </div>}
      </div>
    </div>
  </div>;
}
