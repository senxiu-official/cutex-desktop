// Thread launch options (cutex `launch` object on POST /v2/human/{agents,sessions}) and new-thread
// defaults (`/v2/settings` newThreadDefaults). Shared by main (validation before forwarding) and the
// renderer (forms). Pure, unit-tested. See docs/launch-options.md.

export const SANDBOX_MODES = ["read-only", "workspace-write", "danger-full-access"] as const;
export type SandboxMode = (typeof SANDBOX_MODES)[number];

/** cutex accepts only these two (`untrusted` cannot be launched; granular is not plumbed). */
export const APPROVAL_POLICIES = ["on-request", "never"] as const;
export type ApprovalPolicy = (typeof APPROVAL_POLICIES)[number];

export type ThreadKind = "agent" | "quickChat";
export const THREAD_KINDS: readonly ThreadKind[] = ["agent", "quickChat"];

/** Native approvals reviewer cutex launches with (cutex launch-approvals-reviewer). */
export const APPROVALS_REVIEWERS = ["user", "auto_review"] as const;
export type LaunchApprovalsReviewer = (typeof APPROVALS_REVIEWERS)[number];

/** Effective permissions of one thread kind (`newThreadDefaults.<kind>`). */
export interface LaunchPermissions {
  sandbox: SandboxMode;
  approvalPolicy: ApprovalPolicy;
  /** Absent on a cutex without launch-approvals-reviewer (the profile's reviewer, native `user`). */
  approvalsReviewer?: LaunchApprovalsReviewer | null;
  networkAccess: boolean;
  writableRoots: string[];
}

/** Fields Settings → 新建 edits one by one (the reviewer follows the composer mode instead). */
export type LaunchField = "sandbox" | "approvalPolicy" | "networkAccess" | "writableRoots";
export const LAUNCH_FIELDS: readonly LaunchField[] = ["sandbox", "approvalPolicy", "networkAccess", "writableRoots"];

export interface NewThreadDefaults {
  agent: LaunchPermissions;
  quickChat: LaunchPermissions;
}

/**
 * cutex built-ins of hosts that do not report newThreadDefaults (older cutex: agents full access). A
 * current cutex reports its own (`newThreadDefaultsBuiltin`; since 2026-10-15 fresh installs give
 * agents workspace-write + on-request + network, existing homes keep full access stored explicitly).
 */
export const BUILTIN_THREAD_DEFAULTS: NewThreadDefaults = {
  agent: { sandbox: "danger-full-access", approvalPolicy: "never", networkAccess: false, writableRoots: [] },
  quickChat: { sandbox: "workspace-write", approvalPolicy: "on-request", networkAccess: false, writableRoots: [] },
};

/** Per-create overrides; absent fields keep the kind default (model / effort: the profile default). */
export interface LaunchOverrides {
  sandbox?: SandboxMode;
  approvalPolicy?: ApprovalPolicy;
  /** cutex launch-approvals-reviewer only (an older cutex refuses the field). */
  approvalsReviewer?: LaunchApprovalsReviewer;
  networkAccess?: boolean;
  writableRoots?: string[];
  model?: string;
  reasoningEffort?: string;
  /** Claude profiles, cutex `claude-launch-permission-mode`: the Claude Code mode the new agent starts in. */
  claudePermissionMode?: ClaudeLaunchMode;
}

/** Claude Code permission modes a Claude agent can be created in (cutex `launch.claudePermissionMode`). */
export const CLAUDE_LAUNCH_MODES = ["default", "acceptEdits", "plan", "auto", "bypassPermissions"] as const;
export type ClaudeLaunchMode = (typeof CLAUDE_LAUNCH_MODES)[number];

/** PATCH /v2/settings `newThreadDefaults`: absent = unchanged, field null = built-in, kind null = reset kind. */
export type NewThreadDefaultsPatch = Partial<Record<ThreadKind, { [K in LaunchField]?: LaunchPermissions[K] | null } | null>>;

/** Absolute path on Windows (drive / UNC) or POSIX. */
export function isAbsolutePath(path: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(path) || /^\\\\[^\\]/.test(path) || path.startsWith("/");
}

const visible = (value: string) => value.length > 0 && value.trim() === value && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);

/**
 * Keep only well-formed launch fields (main validates whatever the renderer sends before it reaches
 * cutex). Returns null when nothing valid is left, so callers can omit `launch` entirely.
 */
export function sanitizeLaunch(raw: unknown): LaunchOverrides | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const x = raw as Record<string, unknown>;
  const out: LaunchOverrides = {};
  if (typeof x.sandbox === "string" && (SANDBOX_MODES as readonly string[]).includes(x.sandbox)) out.sandbox = x.sandbox as SandboxMode;
  if (typeof x.approvalPolicy === "string" && (APPROVAL_POLICIES as readonly string[]).includes(x.approvalPolicy)) out.approvalPolicy = x.approvalPolicy as ApprovalPolicy;
  if (typeof x.approvalsReviewer === "string" && (APPROVALS_REVIEWERS as readonly string[]).includes(x.approvalsReviewer)) out.approvalsReviewer = x.approvalsReviewer as LaunchApprovalsReviewer;
  if (typeof x.networkAccess === "boolean") out.networkAccess = x.networkAccess;
  if (Array.isArray(x.writableRoots)) {
    out.writableRoots = [...new Set(x.writableRoots.filter((p): p is string => typeof p === "string" && visible(p) && isAbsolutePath(p)))].slice(0, 32);
  }
  if (typeof x.model === "string" && visible(x.model)) out.model = x.model;
  if (typeof x.reasoningEffort === "string" && visible(x.reasoningEffort) && /^[A-Za-z0-9_-]+$/.test(x.reasoningEffort)) out.reasoningEffort = x.reasoningEffort;
  if (typeof x.claudePermissionMode === "string" && (CLAUDE_LAUNCH_MODES as readonly string[]).includes(x.claudePermissionMode)) out.claudePermissionMode = x.claudePermissionMode as ClaudeLaunchMode;
  return Object.keys(out).length ? out : null;
}

/** Same value (writable roots compared as ordered lists). */
export function sameLaunchValue<K extends LaunchField>(a: LaunchPermissions[K], b: LaunchPermissions[K]): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => v === b[i]);
  return a === b;
}

/** Fields of `current` that differ from the built-in defaults (Settings shows a reset for these). */
export function changedFields(current: LaunchPermissions, builtin: LaunchPermissions): LaunchField[] {
  return LAUNCH_FIELDS.filter((f) => !sameLaunchValue(current[f], builtin[f]));
}

/** New Agent "Advanced" form state. `model` / `reasoningEffort` empty = profile default. */
export interface LaunchForm extends LaunchPermissions {
  model: string;
  reasoningEffort: string;
}

/** The form fields the owner changed (a mode pick changes the fields that mode sets). */
export type LaunchEdits = ReadonlySet<keyof LaunchForm>;
/** The permission fields of a form (the rest are model / effort). */
export const LAUNCH_PERMISSION_KEYS: readonly (keyof LaunchForm)[] = ["sandbox", "approvalPolicy", "approvalsReviewer", "networkAccess", "writableRoots"];

/**
 * `launch` for a create request: only the fields the owner changed (`edited`); everything else is left to the
 * host's kind defaults (public-release defaults audit 2026-12-20: changing only the model never sends a whole
 * permission set, whatever the form showed while the host's defaults were loading or failed to load).
 * `true` = every field (an older draft that only knew "touched"); `false` / empty = nothing (undefined).
 */
export function launchFromForm(form: LaunchForm, edited: boolean | LaunchEdits): LaunchOverrides | undefined {
  if (edited === false) return undefined;
  const has = (k: keyof LaunchForm) => edited === true || edited.has(k);
  const launch: LaunchOverrides = {};
  if (has("sandbox")) launch.sandbox = form.sandbox;
  if (has("approvalPolicy")) launch.approvalPolicy = form.approvalPolicy;
  if (has("approvalsReviewer") && form.approvalsReviewer) launch.approvalsReviewer = form.approvalsReviewer;
  if (has("networkAccess")) launch.networkAccess = form.networkAccess;
  if (has("writableRoots")) launch.writableRoots = [...form.writableRoots];
  if (has("model") && form.model.trim()) launch.model = form.model.trim();
  if (has("reasoningEffort") && form.reasoningEffort) launch.reasoningEffort = form.reasoningEffort;
  return Object.keys(launch).length ? launch : undefined;
}

/**
 * Where a form's defaults come from: an older host without newThreadDefaults (`legacy`: its built-ins are known,
 * BUILTIN_THREAD_DEFAULTS), the host's own being read (`loading`), not readable (`failed`), or read (`loaded`).
 * Only `legacy` and `loaded` say what an unchanged field will be.
 */
export type HostDefaultsStatus = "legacy" | "loading" | "failed" | "loaded";
export const hostDefaultsKnown = (status: HostDefaultsStatus): boolean => status === "legacy" || status === "loaded";

/** The form for new defaults: the owner's changed fields kept, every other field the new default's. */
export function formWithDefaults(form: LaunchForm, defaults: LaunchPermissions, edited: LaunchEdits): LaunchForm {
  const next: LaunchForm = { ...defaults, writableRoots: [...defaults.writableRoots], model: "", reasoningEffort: "" };
  for (const k of edited) (next as unknown as Record<string, unknown>)[k] = form[k];
  return next;
}

/** Append a writable root (absolute, deduplicated); returns the same array when nothing changes. */
export function addWritableRoot(roots: readonly string[], path: string): string[] {
  const p = path.trim();
  if (!p || !isAbsolutePath(p) || roots.includes(p)) return roots as string[];
  return [...roots, p];
}

/** Read `newThreadDefaults` / `newThreadDefaultsBuiltin` off a settings response; null on older cutex. */
export function readNewThreadDefaults(settings: { newThreadDefaults?: unknown; newThreadDefaultsBuiltin?: unknown } | null | undefined): { current: NewThreadDefaults; builtin: NewThreadDefaults } | null {
  const current = settings?.newThreadDefaults as NewThreadDefaults | undefined;
  const builtin = settings?.newThreadDefaultsBuiltin as NewThreadDefaults | undefined;
  if (!current?.agent || !current.quickChat || !builtin?.agent || !builtin.quickChat) return null;
  return { current, builtin };
}
