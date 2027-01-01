// cutex r357 A (rush contract, 2026-12-28): `GET /v2/settings` → `externalCommandLimits: {perAgent, perHost,
// timeoutSeconds}`; `PATCH /v2/settings {externalCommandLimits: {perAgent: 3}}` (one or more of the three, integers in
// range), applied at once — commands already running keep running with their old deadline, new ones follow the new
// limits. No defaults field: the defaults are cutex's 2 / 8 / 3600. The limits are independent (perAgent 4 with perHost 2
// is valid; the host total still caps at 2). An older host has no field: the section is hidden. Pure (tested).
import type { ExternalCommandLimits, GlobalSettings } from "../../../shared/ipc";

export type ExternalCommandLimitKey = keyof ExternalCommandLimits;
export const EXTERNAL_COMMAND_LIMIT_KEYS: readonly ExternalCommandLimitKey[] = ["perAgent", "perHost", "timeoutSeconds"];
export const EXTERNAL_COMMAND_LIMIT_RANGE: Readonly<Record<ExternalCommandLimitKey, readonly [number, number]>> = {
  perAgent: [1, 64],
  perHost: [1, 256],
  timeoutSeconds: [1, 86_400],
};
export const EXTERNAL_COMMAND_LIMIT_DEFAULTS: Readonly<ExternalCommandLimits> = { perAgent: 2, perHost: 8, timeoutSeconds: 3600 };

const valid = (key: ExternalCommandLimitKey, v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= EXTERNAL_COMMAND_LIMIT_RANGE[key][0] && v <= EXTERNAL_COMMAND_LIMIT_RANGE[key][1];

/** The host's limits, or null when its settings carry none (an older host) or a value this desktop cannot show. */
export function readExternalCommandLimits(settings: Pick<GlobalSettings, "externalCommandLimits"> | null | undefined): ExternalCommandLimits | null {
  const raw = settings?.externalCommandLimits;
  if (!raw || typeof raw !== "object") return null;
  return EXTERNAL_COMMAND_LIMIT_KEYS.every((key) => valid(key, raw[key])) ? { perAgent: raw.perAgent!, perHost: raw.perHost!, timeoutSeconds: raw.timeoutSeconds! } : null;
}

/** A one-key PATCH body, or null when the value is not one cutex accepts (the field then shows the host's value again). */
export function externalCommandLimitPatch(key: ExternalCommandLimitKey, value: number | null): Pick<GlobalSettings, "externalCommandLimits"> | null {
  return valid(key, value) ? { externalCommandLimits: { [key]: value } } : null;
}
