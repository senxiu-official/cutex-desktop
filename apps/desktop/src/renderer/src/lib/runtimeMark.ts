// The conversation header's runtime mark (owner 2026-12-05): one coloured logo for the runtime the agent runs on, its
// tooltip only the runtime's name. Started by ba-local-kimi — Codex (Native) with a Kimi model, which the owner could
// not tell from a Kimi agent — so the answer is cutex's session runtime (lib/agentList runtimeOf: the fixed
// launchBinding, the ACP adapter's protocol / backend, Claude's), never the model. A runtime the desktop does not know
// (a newer ACP adapter) gets a neutral mark and its raw name. Pure: unit-tested.
import type { SessionResource } from "@cutex-desktop/protocol";
import { runtimeOf } from "./agentList";
import { isAcpRuntime } from "./acpRuntimes";
import type { AgentRuntime } from "./agentFeatures";
import { PROVIDER_SVG, type Provider } from "./provider";

export interface RuntimeMark {
  /** The known runtime, or null (unknown: the neutral mark). */
  runtime: AgentRuntime | null;
  /** The tooltip / accessible name: the runtime's name only. */
  name: string;
  /** The bundled LobeHub logo (assets/providers/NOTICE.md), null for an unknown runtime. */
  svg: string | null;
}

/** Each runtime's logo: its maker's (DSH runs DeepSeek models, Antigravity is Google's Gemini). */
const LOGO: Record<AgentRuntime, Provider> = { codex: "codex", claude: "claude", kimi: "kimi", dsh: "deepseek", antigravity: "gemini" };

/** The runtime's name as the owner says it (owner 2026-12-05: 「Codex」「Claude Code」「Kimi」「DeepSeek（DSH）」「Gemini」). */
export function runtimeName(runtime: AgentRuntime, locale: string): string {
  switch (runtime) {
    case "codex":
      return "Codex";
    case "claude":
      return "Claude Code";
    case "kimi":
      return "Kimi";
    case "dsh":
      return locale.startsWith("zh") ? "DeepSeek（DSH）" : "DeepSeek (DSH)";
    case "antigravity":
      return "Gemini";
  }
}

const KNOWN = new Set<string>(["codex", "claude"]);
const ACP_PROTOCOL = /^([a-z0-9][a-z0-9_-]{0,39})-acp-subset$/;

/** A runtime cutex names that the desktop does not know: its raw name, else null. */
function unknownRuntime(s: Pick<SessionResource, "launchBinding" | "native">): string | null {
  const bound = s.launchBinding?.runtime as unknown;
  if (typeof bound === "string" && bound && !KNOWN.has(bound) && !isAcpRuntime(bound)) return bound;
  const protocol = s.native?.schema?.protocol as unknown;
  const m = typeof protocol === "string" ? ACP_PROTOCOL.exec(protocol) : null;
  return m && !isAcpRuntime(m[1]) ? m[1]! : null;
}

export function runtimeMarkOf(s: SessionResource, locale: string): RuntimeMark {
  const raw = unknownRuntime(s);
  if (raw) return { runtime: null, name: raw, svg: null };
  const runtime = runtimeOf(s);
  // Without the logo's own <title> (a second, native tooltip with the maker's name: 「DeepSeek」 for DSH).
  const svg = PROVIDER_SVG[LOGO[runtime]].replace(/<title>[^<]*<\/title>/, "");
  // Kimi's K is white (drawn for a dark tile): in the text colour, so it reads on the light theme too.
  return { runtime, name: runtimeName(runtime, locale), svg: runtime === "kimi" ? svg.replace(/fill="#fff"/g, 'fill="currentColor"') : svg };
}
