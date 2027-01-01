// 语音对话 in the agent composer: the button beside 发送, and the call bar above the input while a call on this agent
// runs or just ended. main/voice holds the call; this only shows its view and sends the owner's choices. Captions are
// the call's own here (the runtime may still record the transcript's end in the thread).
import { useEffect, useState } from "react";
import { ICONS } from "@cutex-desktop/ui-icons";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import type { VoiceHostFeature, VoicePhase, VoiceStatusView } from "../../../shared/voice";
import { useI18n, type MessageKey } from "../i18n";
import type { AgentRuntime } from "../lib/agentFeatures";
import { useVoiceStatus, useVoiceView, voiceBlock, voiceBridge, type VoiceBlock } from "../lib/voice";
import { knownOr } from "../lib/unknownCode";
import { sidebarOf, useApp } from "../store";
import { btn, SEND_ROW_BUTTON } from "./Button";
import { ReasonButton } from "./ReasonButton";
import { Tag } from "./Tag";
import { Select, Toggle } from "./settings/Form";

const DEFAULT_DEVICE = "default";

/** The current name of the agent a call is with (the sidebar's display name); null when the sidebar does not list it
 *  (another host scope): callers fall back to the name the call started with (VoiceView.agentName), never to the id. */
function useVoiceAgentName(hostId: string | null, sessionId: string | null): string | null {
  return useApp((s) => {
    if (!hostId || !sessionId) return null;
    const bar = sidebarOf(s, hostId);
    return [...(bar?.active ?? []), ...(bar?.retired ?? [])].find((r) => r.cutexSessionId === sessionId)?.displayName || null;
  });
}

const BLOCK_TIP: Record<VoiceBlock, MessageKey> = {
  runtime: "voice.blocked.runtime", remote: "voice.blocked.remote", host: "voice.blocked.host", outdated: "voice.blocked.outdated", pin: "voice.blocked.pin",
  offline: "voice.blocked.offline", other: "voice.blocked.other", checking: "voice.blocked.checking", elsewhere: "voice.blocked.elsewhere",
};
const PHASE: Record<Exclude<VoicePhase, "idle">, MessageKey> = {
  preparing: "voice.phase.preparing", requesting: "voice.phase.requesting", connecting: "voice.phase.connecting",
  connected: "voice.phase.connected", ending: "voice.phase.ending",
};
/**
 * Why a call ended or was refused: main passes the host's code through (shared/voice voiceErrorCode), so each refusal
 * (paused, workspace moving, …) has its own words; a code without words shows as 「通话出错（code）」.
 */
const voiceErrorText = (t: ReturnType<typeof useI18n>["t"], code: string): string => knownOr(t, "voice.error", code, "voice.error.other");

export function VoiceButton({ hostId, sessionId, agentName, runtime, feature, online, runtimeGeneration }: { hostId: string; sessionId: string; /** Shown in the title bar's chip during the call. */ agentName: string; runtime: AgentRuntime | null; feature: VoiceHostFeature; online: boolean; runtimeGeneration: number }) {
  const { t } = useI18n();
  const view = useVoiceView();
  const [status, setStatus] = useState<VoiceStatusView | null>(null);
  const [starting, setStarting] = useState(false);
  const askable = runtime === "codex" && hostId === LOCAL_HOST_ID && feature === "yes";
  useVoiceStatus(hostId, sessionId, askable, `${online}:${runtimeGeneration}`, setStatus);
  const here = view.phase !== "idle" && view.sessionId === sessionId;
  const block = here ? null : voiceBlock({ runtime, hostId, feature, sessionId, view, status });
  const label = here ? t("voice.end") : t("voice.start");
  const callee = useVoiceAgentName(view.hostId, view.sessionId) ?? view.agentName ?? t("voice.agent");
  // A refusal the host named (paused, workspace moving, …) says so; "other" or none keeps the general words.
  const reason = block === "other" && status?.reason && status.reason !== "other" ? status.reason : null;
  const tip = !block ? label : reason ? knownOr(t, "voice.error", reason, "voice.blocked.other") : t(BLOCK_TIP[block], block === "elsewhere" ? { name: callee } : undefined);
  const act = () => {
    const voice = voiceBridge();
    if (!voice || block || starting) return;
    if (here) return void voice.stop();
    setStarting(true);
    void voice.start(hostId, sessionId, agentName).catch(() => undefined).finally(() => setStarting(false));
  };
  // 发送区 A (owner 2026-12-24): one of the 28 px circles in the input box's bottom row — a ghost button (a face only on
  // hover), red while this agent's call runs. Blocked: ReasonButton, its reason on hover and keyboard focus.
  return (
    <ReasonButton
      onClick={act}
      reason={block ? tip : null}
      title={label}
      aria-pressed={here}
      aria-label={label}
      data-voice-button={block ?? (here ? "call" : "ready")}
      className={`${SEND_ROW_BUTTON} ${here ? "bg-danger-solid text-white hover:brightness-110" : block ? "cursor-default text-subtle opacity-40" : "text-muted hover:bg-hover hover:text-foreground"}`}
    >
      {here ? <ICONS.voiceEnd size={14} aria-hidden /> : <ICONS.voiceCall size={16} aria-hidden />}
    </ReasonButton>
  );
}

function elapsed(since: number, now: number): string {
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function VoiceBar({ sessionId }: { sessionId: string }) {
  const { t } = useI18n();
  const view = useVoiceView();
  const [now, setNow] = useState(() => Date.now());
  const mine = view.sessionId === sessionId;
  const live = mine && view.phase !== "idle";
  useEffect(() => {
    if (!live || view.phase !== "connected") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live, view.phase]);
  if (!mine || (!live && !view.error)) return null;
  const voice = voiceBridge();
  if (!live && view.error) {
    return (
      <div role="status" data-voice-bar="error" className="mb-2 flex items-center gap-2 rounded-inner border border-danger/40 bg-danger/5 px-3 py-1.5 text-sm">
        <ICONS.voiceCall size={14} aria-hidden className="shrink-0 text-danger-text" />
        <span className="min-w-0 flex-1 truncate">{t("voice.error.title", { reason: voiceErrorText(t, view.error) })}</span>
        <button type="button" onClick={() => void voice?.dismiss()} data-tip={t("voice.dismiss")} aria-label={t("voice.dismiss")} className={btn({ variant: "ghost", size: "sm", icon: true })}>
          <ICONS.close size={14} aria-hidden />
        </button>
      </div>
    );
  }
  const connected = view.phase === "connected";
  const deviceOptions = [
    { value: DEFAULT_DEVICE, label: t("voice.device.default") },
    ...view.devices.filter((d) => d.id !== DEFAULT_DEVICE).map((d, i) => ({ value: d.id, label: d.label || t("voice.device.unnamed", { n: i + 1 }) })),
  ];
  return (
    <div data-voice-bar={view.phase} className="mb-2 rounded-inner border border-border bg-surface px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className={`relative flex size-2 shrink-0 rounded-full ${connected ? "bg-ok" : "bg-attention"}`} aria-hidden>
            {connected && !view.muted && <span className="absolute inset-0 animate-ping rounded-full bg-ok/60" />}
          </span>
          <span className="truncate font-medium" role="status">{t(PHASE[view.phase as Exclude<VoicePhase, "idle">])}</span>
          {connected && view.connectedAt !== null && <span className="text-subtle tabular-nums" data-voice-elapsed="">{elapsed(view.connectedAt, now)}</span>}
          {view.route && (
            <Tag tone={view.route === "proxy" ? "accent" : "neutral"} data-voice-route={view.route} data-tip={t(view.route === "proxy" ? "voice.route.proxyTip" : "voice.route.directTip")}>
              {t(view.route === "proxy" ? "voice.route.proxy" : "voice.route.direct")}
            </Tag>
          )}
        </span>
        <span className="ml-auto flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-muted">
            <span>{t("voice.mute")}</span>
            <Toggle size="sm" checked={view.muted} onChange={(muted) => void voice?.setMuted(muted)} label={t("voice.mute")} disabled={view.phase === "ending"} />
          </span>
          <Select
            size="sm"
            width="w-40"
            label={t("voice.device")}
            value={view.deviceId ?? DEFAULT_DEVICE}
            options={deviceOptions}
            disabled={view.phase === "ending"}
            onChange={(id) => void voice?.setDevice(id === DEFAULT_DEVICE ? null : id)}
          />
          <button type="button" onClick={() => { if (view.phase !== "ending") void voice?.stop(); }} aria-disabled={view.phase === "ending" ? true : undefined} data-tip={view.phase === "ending" ? t("voice.phase.ending") : undefined} data-voice-end="" className={`${btn({ size: "sm", danger: true })} ${view.phase === "ending" ? "cursor-default opacity-50" : ""}`}>
            <ICONS.voiceEnd size={12} aria-hidden />
            {t("voice.end")}
          </button>
        </span>
      </div>
      {view.captions.length > 0 && (
        <ol aria-label={t("voice.captions")} data-tip={t("voice.captions.note")} data-voice-captions="" className="mt-2 flex max-h-28 flex-col gap-1 overflow-y-auto border-t border-border pt-2 text-xs leading-relaxed">
          {view.captions.map((c) => (
            <li key={c.id} data-role={c.role} className={c.final ? "" : "text-subtle"}>
              <span className={`mr-1.5 font-medium ${c.role === "user" ? "text-muted" : "text-accent"}`}>{t(c.role === "user" ? "voice.you" : "voice.agent")}</span>
              {c.text}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * The call wherever the owner is (title bar): the state and the agent's name, which open that agent, and 结束通话.
 * Switching agents does not end a call (Director 12-23), so this is where it stays in reach. It gives way as the bar
 * narrows: the name and the state truncate down to the dot (all of it stays in the tooltip); the dot and the end
 * button always show.
 */
export function VoiceCallChip() {
  const { t } = useI18n();
  const view = useVoiceView();
  const name = useVoiceAgentName(view.hostId, view.sessionId) ?? view.agentName ?? t("voice.agent");
  const openAgent = useApp((s) => s.openAgent);
  if (view.phase === "idle" || !view.sessionId || !view.hostId) return null;
  const { hostId, sessionId } = view;
  const connected = view.phase === "connected";
  const ending = view.phase === "ending";
  const word = t(connected ? "voice.chip.connected" : ending ? "voice.chip.ending" : "voice.chip.connecting");
  return (
    <div data-voice-chip={view.phase} role="status" className="titlebar-capsule flex h-8 min-w-0 shrink items-center gap-1 self-center overflow-hidden pr-1 pl-1 [app-region:no-drag]">
      <button
        type="button"
        // openAgent, not the scoped open: the owner's own call is found even outside the current host scope (it widens it).
        onClick={() => void openAgent(sessionId, hostId)}
        data-tip={t("voice.chip.open", { state: word, name })}
        aria-label={t("voice.chip.open", { state: word, name })}
        data-voice-chip-open=""
        className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className={`relative flex size-2 shrink-0 rounded-full ${connected ? "bg-ok" : "bg-attention"}`} aria-hidden>
          {connected && !view.muted && <span className="absolute inset-0 animate-ping rounded-full bg-ok/60" />}
        </span>
        <span className="min-w-0 truncate" aria-hidden>
          <span className="text-muted">{word}</span>
          <span className="px-1 text-subtle">·</span>
          <span className="font-medium">{name}</span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => { if (!ending) void voiceBridge()?.stop(); }}
        // aria-disabled while hanging up, so the tooltip still says why nothing happens.
        aria-disabled={ending ? true : undefined}
        data-tip={t(ending ? "voice.phase.ending" : "voice.end")}
        aria-label={t(ending ? "voice.phase.ending" : "voice.end")}
        data-voice-chip-end=""
        className={`press-solid flex size-6 shrink-0 items-center justify-center rounded-full bg-danger-solid text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${ending ? "cursor-default opacity-50" : "hover:brightness-110"}`}
      >
        <ICONS.voiceEnd size={12} aria-hidden />
      </button>
    </div>
  );
}
