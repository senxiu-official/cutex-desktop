// cutex runtime setup (`runtime-setup-v1`, onboarding extension `runtime-setup-onboarding-v1`; contract: cutex
// docs/contracts/runtime-setup-v1.md). One read says, per way of signing in (ChatGPT, Claude, Google, Kimi, each API-key
// preset), what the host still needs: a signed component to install (version, size), an external program to install by
// hand (detected again on request), or nothing; or why it cannot work here. Install / refresh / detect answer 202
// {operation}; `cutex/components/updated` and `…/indexUpdated` say when to read again.
//
// Read tolerantly: unknown statuses, issue codes, dependency states and steps stay as sent (shown with their code).
import { readComponentOperation, type ComponentOperation } from "./components";

export const RUNTIME_SETUP_FEATURE = "runtime-setup-v1";
export const RUNTIME_SETUP_ONBOARDING_FEATURE = "runtime-setup-onboarding-v1";
export const RUNTIME_SETUP_PATH = "/v2/components/runtime-setup";

export type SetupRuntime = "codex" | "claude" | "dsh" | "kimi" | "antigravity";
export type SetupStatus = "ready" | "setupRequired" | "unsupported";
export type DependencyStatus = "ready" | "missing" | "incompatible" | "unchecked";

export interface SetupDependency {
  id: string;
  status: DependencyStatus | (string & {});
  reasonCode: string | null;
  /** The program's official setup page (https only; anything else dropped). */
  instructionsUrl: string | null;
}

export interface SetupVersion {
  version: string;
  sizeBytes: number | null;
  installed: boolean;
  /** `indexVerified`: size and digest from the verified index (the archive signature is checked when installing). */
  signatureStatus: string | null;
  installable: boolean;
}

export interface SetupComponent {
  name: string;
  supported: boolean;
  installed: boolean;
  selectedVersion: string | null;
  recommendedVersion: string | null;
  installable: boolean;
  reasonCode: string | null;
  profileKinds: string[];
  dependencies: SetupDependency[];
  versions: SetupVersion[];
}

export interface SetupIssue {
  code: string;
  dependency: string | null;
}

export interface SetupRequirement {
  profileKind: string;
  provider: string | null;
  runtime: string | null;
  component: string | null;
  status: SetupStatus | (string & {});
  issues: SetupIssue[];
  /** Onboarding extension: the API-key preset (null for an account sign-in). */
  presetId: string | null;
  recommendedRuntime: string | null;
  /** A `setupRequired` Profile can still be created (the component is added before it runs). */
  canCreateProfile: boolean;
}

/** An install / refresh / detect operation (the component lifecycle), with the onboarding extension's byte counts. */
export interface SetupOperation extends ComponentOperation {
  errorCode: string | null;
  downloadedBytes: number | null;
  totalBytes: number | null;
  /** Detect's terminal dependency rows. */
  dependencies: SetupDependency[] | null;
}

export interface RuntimeSetup {
  contractVersion: number;
  platform: string | null;
  managed: boolean;
  index: { status: string; channel: string | null; sequence: number | null };
  indexOperation: SetupOperation | null;
  operation: SetupOperation | null;
  components: SetupComponent[];
  requirement: SetupRequirement | null;
  /** Onboarding extension; null on a host without it (then the desktop asks per option). */
  requirements: SetupRequirement[] | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Only an https page opens outside (an instructions link from the host is still data, not a command). */
export function safeHttpsUrl(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

export function readDependencies(v: unknown): SetupDependency[] {
  return list(v).flatMap((d): SetupDependency[] => {
    const x = obj(d);
    const id = str(x?.id);
    return x && id ? [{ id, status: str(x.status) ?? "unchecked", reasonCode: str(x.reasonCode), instructionsUrl: safeHttpsUrl(x.instructionsUrl) }] : [];
  });
}

function readComponent(v: unknown): SetupComponent | null {
  const x = obj(v);
  const name = str(x?.name);
  if (!x || !name) return null;
  return {
    name,
    supported: x.supported !== false,
    installed: x.installed === true,
    selectedVersion: str(x.selectedVersion),
    recommendedVersion: str(x.recommendedVersion),
    installable: x.installable === true,
    reasonCode: str(x.reasonCode),
    profileKinds: list(x.profileKinds).flatMap((k) => (typeof k === "string" ? [k] : [])),
    dependencies: readDependencies(x.dependencies),
    versions: list(x.versions).flatMap((r): SetupVersion[] => {
      const y = obj(r);
      const version = str(y?.version);
      return y && version ? [{ version, sizeBytes: num(y.sizeBytes), installed: y.installed === true, signatureStatus: str(y.signatureStatus), installable: y.installable === true }] : [];
    }),
  };
}

export function readRequirement(v: unknown): SetupRequirement | null {
  const x = obj(v);
  const profileKind = str(x?.profileKind);
  if (!x || !profileKind) return null;
  const status = str(x.status) ?? "unsupported";
  return {
    profileKind,
    provider: str(x.provider),
    runtime: str(x.runtime),
    component: str(x.component),
    status,
    issues: list(x.issues).flatMap((i): SetupIssue[] => {
      const y = obj(i);
      const code = str(y?.code);
      return y && code ? [{ code, dependency: str(y.dependency) }] : [];
    }),
    presetId: str(x.presetId),
    recommendedRuntime: str(x.recommendedRuntime) ?? str(x.runtime),
    // Absent (runtime-setup-v1 alone): an unsupported one cannot, anything else can (the contract's rule).
    canCreateProfile: typeof x.canCreateProfile === "boolean" ? x.canCreateProfile : status !== "unsupported",
  };
}

export function readSetupOperation(v: unknown): SetupOperation | null {
  const op = readComponentOperation(v);
  const x = obj(v);
  if (!op || !x) return null;
  const result = obj(x.result);
  return {
    ...op,
    errorCode: str(x.errorCode),
    downloadedBytes: num(x.downloadedBytes),
    totalBytes: num(x.totalBytes),
    dependencies: result && Array.isArray(result.dependencies) ? readDependencies(result.dependencies) : null,
  };
}

/** `GET /v2/components/runtime-setup` as sent, checked field by field. */
export function readRuntimeSetup(v: unknown): RuntimeSetup {
  const x = obj(v) ?? {};
  const index = obj(x.index);
  return {
    contractVersion: num(x.contractVersion) ?? 1,
    platform: str(x.platform),
    managed: x.managed === true,
    index: { status: str(index?.status) ?? "notChecked", channel: str(index?.channel), sequence: num(index?.sequence) },
    indexOperation: readSetupOperation(x.indexOperation),
    operation: readSetupOperation(x.operation),
    components: list(x.components).flatMap((c) => readComponent(c) ?? []),
    requirement: readRequirement(x.requirement),
    requirements: Array.isArray(x.requirements) ? x.requirements.flatMap((r) => readRequirement(r) ?? []) : null,
  };
}

/** The optional query of one requirement (contract: profileKind, provider, runtime). */
export interface SetupQuery {
  profileKind: string;
  provider?: string;
  runtime?: SetupRuntime;
}

const QUERY_VALUE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const RUNTIMES: readonly string[] = ["codex", "claude", "dsh", "kimi", "antigravity"];

/** The GET path for a query; null for a malformed one (main never forwards free text into the URL). */
export function setupPath(query?: SetupQuery | null): string | null {
  if (!query) return RUNTIME_SETUP_PATH;
  if (!QUERY_VALUE.test(query.profileKind) || (query.provider !== undefined && !QUERY_VALUE.test(query.provider)) || (query.runtime !== undefined && !RUNTIMES.includes(query.runtime))) return null;
  const q = new URLSearchParams({ profileKind: query.profileKind, ...(query.provider ? { provider: query.provider } : {}), ...(query.runtime ? { runtime: query.runtime } : {}) });
  return `${RUNTIME_SETUP_PATH}?${q.toString()}`;
}

/** Components whose external programs `detect` checks (contract). */
export const DETECTABLE = ["antigravity-runtime", "kimi-runtime", "dsh-runtime"] as const;
export const COMPONENT_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/;

// ---------------------------------------------------------------------------------------------------------------------
// 开始使用 → 「你想用什么」 (owner 2026-12-09): the options and what each asks cutex. Changing the list is one place:
// add / remove a row here; ONBOARDING_PATHS turns Gemini off on its own and adds DSH.

export type SetupChoiceId = "chatgpt" | "claude" | "google" | "kimiAccount" | "apiKey" | "custom" | "other" | "dsh";

export interface SetupChoice {
  id: SetupChoiceId;
  /** The Profile creation kind cutex knows (`requirements[].profileKind`); null: nothing to create (「不在上面」). */
  profileKind: string | null;
  /** The runtime this choice uses when cutex names none. */
  runtime: SetupRuntime | null;
  /** The component it needs (for hosts without `requirements[]`). */
  component: string | null;
  /** Part of Gemini (turned off together). */
  gemini?: boolean;
}

/**
 * Which optional paths new users see (one place to change; owner 2026-12-09): Gemini (Google account + Gemini API-key
 * presets) can be turned off on its own — its runtime is still changing; DSH stays out until the owner has tested it.
 */
export const ONBOARDING_PATHS: { readonly gemini: boolean; readonly dsh: boolean } = { gemini: true, dsh: false };
const CHOICES: readonly SetupChoice[] = [
  { id: "chatgpt", profileKind: "chatgpt", runtime: "codex", component: "native" },
  { id: "claude", profileKind: "claude", runtime: "claude", component: "claude-runtime" },
  { id: "google", profileKind: "antigravity", runtime: "antigravity", component: "antigravity-runtime", gemini: true },
  { id: "kimiAccount", profileKind: "kimi", runtime: "kimi", component: "kimi-runtime" },
  { id: "dsh", profileKind: "dsh", runtime: "dsh", component: "dsh-runtime" },
  { id: "apiKey", profileKind: "apiKey", runtime: "codex", component: "native" },
  { id: "custom", profileKind: "apiKey", runtime: "codex", component: "native" },
  { id: "other", profileKind: null, runtime: null, component: null },
];

/** The options shown, in order (ONBOARDING_PATHS decides Gemini and DSH). */
export function setupChoices(paths: { gemini: boolean; dsh: boolean } = ONBOARDING_PATHS): SetupChoice[] {
  return CHOICES.filter((c) => (c.id !== "dsh" || paths.dsh) && !(c.gemini && !paths.gemini));
}
/** Gemini presets stay out of the API-key list when Gemini is switched off. */
export const isGeminiPreset = (presetId: string | null | undefined) => !!presetId && /^gemini/i.test(presetId);

/**
 * The requirement for a choice: an account choice matches its profile kind with no preset; API key / custom have one
 * per preset (the API-key list shows them), so the choice's own row is the best of them.
 */
export function requirementFor(choice: SetupChoice, requirements: readonly SetupRequirement[]): SetupRequirement | null {
  if (!choice.profileKind) return null;
  const rows = requirements.filter((r) => r.profileKind === choice.profileKind && (choice.id === "apiKey" || choice.id === "custom" ? true : !r.presetId));
  if (!rows.length) return null;
  const rank = (r: SetupRequirement) => (r.status === "ready" ? 0 : r.status === "setupRequired" ? 1 : 2);
  return [...rows].sort((a, b) => rank(a) - rank(b))[0]!;
}
