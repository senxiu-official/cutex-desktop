// The chat's model / effort for the ACP runtimes (DSH, Kimi). DSH's model list and efforts are in cutex-client
// models/runtimeModels. Pure (no React, no store) so it is unit-tested.
import { isAcpRuntime } from "./acpRuntimes";

/**
 * The chat's live model / effort, else (ACP runtimes: DSH, Kimi) the session's defaults (cutex `runtimeDefaults`, where a change on
 * the chat lands too) — never the creation value of its launch binding. A DSH runtime started after the chat was
 * opened (a fork's first message) sends no settings event, so without this the footer kept 「…」 (r265 D6).
 */
export function chatModelAndEffort(
  live: { model?: string | null; effort?: string | null } | null | undefined,
  runtime: string | null | undefined,
  defaults: { model?: unknown; reasoningEffort?: unknown } | null | undefined,
): { model: string | null; effort: string | null } {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const acp = isAcpRuntime(runtime);
  return {
    model: text(live?.model) ?? (acp ? text(defaults?.model) : null),
    effort: text(live?.effort) ?? (acp ? text(defaults?.reasoningEffort) : null),
  };
}
