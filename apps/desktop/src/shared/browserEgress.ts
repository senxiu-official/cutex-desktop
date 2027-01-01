/** Desktop-local browser settings; the renderer never receives proxy credentials. */
export interface BrowserEgressExitView {
  id: string;
  name: string;
  endpoint: string;
  hasCredentials: boolean;
}

export type BrowserEgressReason = "exit_missing" | "credentials_unavailable" | "upstream_unavailable" | "external_disabled" | "storage_damaged";
export interface BrowserIdentityEgressSelection {
  exitId: string | null;
  status: "inherit" | "idle" | "switching" | "ready" | "paused";
  reason?: BrowserEgressReason;
  publicDns?: "desktop" | "proxy" | "unknown";
}

export interface BrowserIdentityEgressState {
  sequence: number;
  storageDamaged?: boolean;
  exits: BrowserEgressExitView[];
  identities: Record<string, BrowserIdentityEgressSelection>;
}

export interface BrowserIdentityEgressBridge {
  state(): Promise<BrowserIdentityEgressState>;
  saveExit(input: { id?: string; name: string; endpoint: string }): Promise<BrowserIdentityEgressState>;
  removeExit(id: string): Promise<BrowserIdentityEgressState>;
  setExit(identityId: string, exitId: string | null): Promise<BrowserIdentityEgressState>;
  retry(identityId: string): Promise<BrowserIdentityEgressState>;
  importCredentials(id: string): Promise<BrowserIdentityEgressState>;
  clearCredentials(id: string): Promise<BrowserIdentityEgressState>;
  resetStorage?(): Promise<BrowserIdentityEgressState>;
}

export type BrowserIdentityEgressRequest =
  | { op: "egressState" | "egressResetStorage" }
  | { op: "egressSaveExit"; id?: string; name: string; endpoint: string }
  | { op: "egressRemoveExit" | "egressImportCredentials" | "egressClearCredentials"; id: string }
  | { op: "egressSetExit"; identityId: string; exitId: string | null }
  | { op: "egressRetry"; identityId: string };

const EXIT_ID = /^exit-[a-f0-9]{32}$/;
export const isBrowserEgressExitId = (id: unknown): id is string => typeof id === "string" && EXIT_ID.test(id);

export const BROWSER_EGRESS_EXIT_NAME_MAX = 40;

/** Recognise pasted credentials in either form while allowing ordinary names containing @. */
export function hasBrowserEgressCredentialText(text: string): boolean {
  const normalized = text.replace(/%3a/gi, ":").replace(/%40/gi, "@").replace(/:(?:%2f){2}/gi, "://");
  return /(?:^|[^a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s/?#@]*@/i.test(normalized)
    || /(?:^|[\s/:@])[^\s/:@]+:[^\s/:@]+@/.test(normalized);
}

export function browserEgressExitFields(name: unknown, endpoint: unknown): { name: string; endpoint: string } {
  if (typeof name !== "string" || typeof endpoint !== "string" || name.length > BROWSER_EGRESS_EXIT_NAME_MAX
    || endpoint.length > 512 || !name.trim() || /[\x00-\x1f\x7f]/.test(name)) throw new Error("invalid_request");
  if (hasBrowserEgressCredentialText(name) || hasBrowserEgressCredentialText(endpoint)) throw new Error("credentials_in_field");
  return { name: name.trim(), endpoint };
}
