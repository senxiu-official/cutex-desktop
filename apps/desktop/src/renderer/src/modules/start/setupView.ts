// 「你想用什么」 (开始使用 step 2, owner 2026-12-09): what one option needs on this host, from cutex's runtime-setup
// requirement (shared/runtimeSetup). One state per option, the most blocking first: cannot work here → needs a cutex
// update → the component list is not read yet → a component to install → an external program to install by hand →
// ready. Codes this app has no words for keep their code (memory feedback-show-unknown-codes).
import { isOperationRunning } from "../../../../shared/components";
import type { RuntimeSetup, SetupComponent, SetupDependency, SetupOperation, SetupRequirement, SetupVersion } from "../../../../shared/runtimeSetup";

export type OptionState =
  | { kind: "checking" }
  | { kind: "ready" }
  /** cutex cannot run this here (platform, profile kind): say why, offer another way. */
  | { kind: "unsupported"; code: string }
  /** The runtime comes with cutex itself and this cutex does not have it: 打开后端更新. */
  | { kind: "update"; component: string; code: string }
  /** The signed component list has not been read, or could not be. */
  | { kind: "index"; code: string }
  /** A signed component to install: version and size from the verified index. */
  | { kind: "install"; component: string; version: SetupVersion | null; running: SetupOperation | null; external: SetupDependency[] }
  /** Programs to install by hand (cutex downloads no third-party program): official page, then 重新检测. */
  | { kind: "external"; component: string; dependencies: SetupDependency[] }
  /** cutex was set up by hand: components cannot be installed from here. */
  | { kind: "unmanaged"; component: string | null }
  /** A status or issue this app has no words for. */
  | { kind: "unknown"; status: string; codes: string[] };

const UNSUPPORTED = new Set(["runtime_profile_unsupported", "runtime_platform_unsupported", "component_platform_not_offered"]);
const UPDATE = new Set(["component_requires_cutex_update", "component_not_offered"]);
const INDEX = new Set(["component_index_not_checked", "component_index_unavailable"]);
const INSTALL = new Set(["component_missing", "component_not_ready"]);
const EXTERNAL = new Set(["external_dependency_missing", "external_dependency_incompatible", "external_dependency_unchecked"]);
export const KNOWN_ISSUES = new Set([...UNSUPPORTED, ...UPDATE, ...INDEX, ...INSTALL, ...EXTERNAL, "unmanaged_install"]);

/** The version to offer: the recommended one when installable, else the first installable. */
export function offeredVersion(component: SetupComponent | undefined): SetupVersion | null {
  if (!component) return null;
  const ok = component.versions.filter((v) => v.installable);
  return ok.find((v) => v.version === component.recommendedVersion) ?? ok[0] ?? null;
}

/** The dependency rows the requirement names (all of the component's when it names none). */
function dependenciesOf(req: SetupRequirement, component: SetupComponent | undefined, detected: SetupOperation | undefined): SetupDependency[] {
  const rows = detected?.dependencies ?? component?.dependencies ?? [];
  const named = new Set(req.issues.filter((i) => EXTERNAL.has(i.code) && i.dependency).map((i) => i.dependency!));
  return named.size ? rows.filter((d) => named.has(d.id)).concat([...named].filter((id) => !rows.some((d) => d.id === id)).map((id) => ({ id, status: "unchecked", reasonCode: null, instructionsUrl: null }))) : rows.filter((d) => d.status !== "ready");
}

export function optionState(req: SetupRequirement | null | undefined, setup: RuntimeSetup | null | undefined, detected?: SetupOperation): OptionState {
  if (!req || !setup) return { kind: "checking" };
  const codes = req.issues.map((i) => i.code);
  const has = (set: Set<string>) => codes.find((c) => set.has(c));
  const name = req.component;
  const component = name ? setup.components.find((c) => c.name === name) : undefined;
  const running = setup.operation && setup.operation.name === name && setup.operation.action === "install" && isOperationRunning(setup.operation) ? setup.operation : null;
  if (req.status === "ready" && !codes.length) return { kind: "ready" };
  const unsupported = has(UNSUPPORTED);
  if (unsupported || req.status === "unsupported" && !codes.length) return { kind: "unsupported", code: unsupported ?? "unsupported" };
  const update = has(UPDATE);
  // A missing package with no public offer: only a cutex update brings it (the contract's two codes).
  if (update) return { kind: "update", component: name ?? "", code: update };
  if (running) return { kind: "install", component: name ?? "", version: offeredVersion(component), running, external: dependenciesOf(req, component, detected) };
  const index = has(INDEX);
  if (index) return { kind: "index", code: index };
  if (has(INSTALL)) return { kind: "install", component: name ?? "", version: offeredVersion(component), running: null, external: dependenciesOf(req, component, detected) };
  if (has(EXTERNAL)) return { kind: "external", component: name ?? "", dependencies: dependenciesOf(req, component, detected) };
  if (codes.includes("unmanaged_install")) return { kind: "unmanaged", component: name };
  if (req.status === "ready") return { kind: "ready" };
  return { kind: "unknown", status: req.status, codes: codes.filter((c) => !KNOWN_ISSUES.has(c)) };
}

/** The short status on the option's row. */
export type RowStatus = "checking" | "ready" | "install" | "installing" | "external" | "update" | "unsupported" | "attention";

export function rowStatus(state: OptionState): RowStatus {
  switch (state.kind) {
    case "checking":
    case "index":
      return "checking";
    case "ready":
      return "ready";
    case "install":
      return state.running ? "installing" : "install";
    case "external":
      return "external";
    case "update":
      return "update";
    case "unsupported":
      return "unsupported";
    default:
      return "attention";
  }
}

/** Bytes as 38 MB (decimal units, as download sizes are shown elsewhere). */
export function formatDownload(bytes: number | null, locale: string): string | null {
  if (bytes === null) return null;
  const units = ["B", "KB", "MB", "GB"];
  const i = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1000))) : 0;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: i >= 2 ? 1 : 0 }).format(bytes / 1000 ** i)} ${units[i]}`;
}

/** Install progress 0–1 when cutex reports both byte counts (else the step alone is shown). */
export function progressOf(op: SetupOperation | null): number | null {
  if (!op || op.downloadedBytes === null || !op.totalBytes) return null;
  return Math.max(0, Math.min(1, op.downloadedBytes / op.totalBytes));
}

/** Platform words for the host (`windows-x64` → Windows); unknown ones as sent. */
export function platformName(platform: string | null): string | null {
  if (!platform) return null;
  const p = platform.toLowerCase();
  return p.startsWith("windows") ? "Windows" : p.startsWith("macos") || p.startsWith("darwin") ? "macOS" : p.startsWith("linux") ? "Linux" : platform;
}
