// The call's captions from one source, the host's transcript events: a delta extends the open line of its role (or
// opens one), done replaces that line with the final text. A user line opening while the assistant's is open ends
// the assistant's (the owner talked over it: 打断). Only the latest lines are kept; nothing is written anywhere.
import type { VoiceCaption } from "../../shared/voice";

export const CAPTION_LINES = 6;

export function mergeCaption(lines: readonly VoiceCaption[], next: { role: "user" | "assistant"; delta?: string; done?: string }, nextId: () => number): VoiceCaption[] {
  const out = lines.slice();
  const open = out.findLastIndex((line) => line.role === next.role && !line.final);
  if (next.role === "user" && open < 0) {
    const talking = out.findLastIndex((line) => line.role === "assistant" && !line.final);
    if (talking >= 0) out[talking] = { ...out[talking]!, final: true };
  }
  if (next.done !== undefined) {
    if (open >= 0) out[open] = { ...out[open]!, text: next.done, final: true };
    else if (next.done.trim()) out.push({ id: nextId(), role: next.role, text: next.done, final: true });
  } else if (next.delta) {
    if (open >= 0) out[open] = { ...out[open]!, text: out[open]!.text + next.delta };
    else out.push({ id: nextId(), role: next.role, text: next.delta, final: false });
  }
  return out.slice(-CAPTION_LINES);
}
