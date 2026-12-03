// ⚡ Fast / ⚡⚡ Ultrafast after an agent's name (sidebar rows, conversation header); nothing at standard speed.
// The tip names the tier and, when the catalog says so, its usage multiplier (lib/agentSpeed).
import { Zap } from "lucide-react";
import { useI18n } from "../i18n";
import type { AgentSpeed } from "../lib/agentSpeed";
import { speedTipLines } from "../lib/speedText";

export function SpeedMark({ speed, size = 11 }: { speed: AgentSpeed | null; size?: number }) {
  const { t } = useI18n();
  if (!speed) return null;
  const tip = speedTipLines(t, speed.kind, speed.tier).join("\n");
  const label = t(`speed.${speed.kind}`);
  return (
    <span className="flex shrink-0 items-center text-warn" data-tip={tip} data-speed-mark={speed.kind} aria-label={label} role="img">
      <Zap size={size} className="fill-current" aria-hidden />
      {speed.kind === "ultrafast" && <Zap size={size} className="-ml-1 fill-current" aria-hidden />}
    </span>
  );
}
