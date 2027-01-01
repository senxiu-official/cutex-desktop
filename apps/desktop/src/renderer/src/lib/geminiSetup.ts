import { isOperationRunning, type ComponentsList } from "../../../shared/components";
import { ANTIGRAVITY_PATH_KEYS, VERSION_RE, type SetupOperation } from "../../../shared/runtimeSetup";
import { ANTIGRAVITY_RUNTIME_COMPONENT as name } from "./componentCard";
import type { HostComponents } from "./componentStore";
import type { HostSetup } from "./runtimeSetupStore";

/** Preserve source builds and hosts explicitly using a private component kit. */
export function publicGeminiSetup(list: ComponentsList | null | undefined) {
  return !list || (list.installFrom === "release" && list.components.find((c) => c.name === name)?.index?.source !== "privateKit");
}

function failure(operation?: SetupOperation | null) {
  if (operation?.state !== "failed") return null;
  return [operation.errorCode, operation.error].filter(Boolean).join(" · ");
}

/** Stage and selection are independent. A candidate can need work while another version is in use. */
export function geminiSetup(entry: HostSetup, components?: HostComponents) {
  const { setup, refusal, signIn } = entry;
  const c = setup?.components.find((row) => row.name === name);
  const op = setup?.operation?.name === name ? setup.operation : null;
  const req = setup?.requirements?.find((r) => r.profileKind === "antigravity" && !r.presetId) ?? entry.byChoice.google;
  const selected = c?.selectedVersion;
  const active = !!(selected || c?.installed);
  // The last operation persists across changes to the host. Only legacy replies
  // without current rows need its detection snapshot.
  const fallback = !c?.setupStage && !c?.dependencies.length && op?.action === "detect"
    && !isOperationRunning(op) && op.state !== "failed" ? op.dependencies : null;
  const deps = fallback ?? c?.dependencies ?? [];
  const problems = deps.filter((d) => d.status !== "ready");
  const dependencyIssue = problems.length > 0 || !!req?.issues.some((i) => i.dependency || i.code.startsWith("external_dependency_"));
  const checked = !dependencyIssue && ANTIGRAVITY_PATH_KEYS.every((id) => c?.dependencies.some((d) => d.id === id && d.status === "ready"));
  const needsUser = op?.result?.outcome === "needsUser" && (dependencyIssue || !deps.length);
  const steps = needsUser ? op.preparationSteps : [];
  // Older hosts put the receipt on the version, even if the component itself still says missing.
  const receipt = c?.downloadedVersion ?? (!c?.setupStage && (
    c?.versions.find((v) => v.installed && v.version === c.recommendedVersion)?.version ??
    c?.versions.find((v) => v.installed && v.version !== selected)?.version
  ) || null);
  const candidate = !!(receipt && receipt !== selected);
  const target = receipt ?? c?.recommendedVersion;
  const version = c?.versions.find((v) => v.version === target);
  const regular = components?.refusal;
  const rejection = refusal && (refusal.name === name || refusal.action === "refresh") ? refusal.error : null;
  const prior = !active && !receipt && regular?.name === name ? regular.error : null;
  const manifestMissing = [prior?.code, rejection?.code, op?.errorCode, c?.reasonCode].includes("component_not_in_release");
  const source = version?.signatureStatus === "manifestVerified" ? "releaseManifest"
    : version?.signatureStatus === "indexVerified" && setup?.index.status === "ready" ? "componentIndex" : null;
  const sourceIssue = c?.reasonCode === "component_signature_invalid" ? "signature"
    : c?.reasonCode === "component_yanked" || c?.reasonCode === "component_version_yanked" ? "withdrawn" : null;
  // offerSource qualifies the recommendation. A different receipt carries its own proof.
  const matchesOffer = target !== c?.recommendedVersion || !c?.offerSource || source === c.offerSource;
  const verified = !sourceIssue && !(manifestMissing && source === "releaseManifest") && source && matchesOffer && version && VERSION_RE.test(version.version);
  const unsupported = c?.supported === false || req?.status === "unsupported";
  const legacyStage = active && !candidate && !problems.length ? "selected"
    : !receipt && !active && !needsUser ? "missing"
    : problems.length || needsUser || !deps.length ? "dependencies" : "downloaded";
  const reported = c?.setupStage ?? legacyStage;
  // setupStage describes the active deployment. The host can also have
  // verified new paths for that same version, awaiting explicit application.
  const stage = (active || receipt) && dependencyIssue ? "dependencies" : reported;
  const needsApply = c?.needsApply === true && !dependencyIssue;
  const configuring = needsApply || stage === "dependencies" || stage === "downloaded";
  const incompatible = problems.some((d) => d.status === "incompatible");
  const login = c?.loginStatus ?? (!c?.setupStage ? signIn?.status : null) ?? (stage === "ready" ? "ready" : stage === "login" ? "signedOut" : "unknown");
  const signed = login === "ready" && req?.status !== "setupRequired" && (!c?.setupStage || stage === "ready") ? "ready" : login === "verificationRequired" ? "verify" : login === "signedOut" ? "login" : "selected";
  const selectedStage = active && !needsApply && ["selected", "login", "ready"].includes(stage);
  const allowed = !!(setup?.managed && c && !unsupported && !entry.error);
  const missing = !needsApply && stage === "missing" && !receipt && !active;
  // Detection validates the candidate paths. The installed CLI may still be
  // missing until the owner explicitly reapplies the downloaded deployment.
  const applyPaths = (needsApply || stage === "dependencies") && checked && !!receipt;
  const select = applyPaths || (!needsApply && stage === "downloaded" && !!receipt && !dependencyIssue);
  const installVersion = allowed && verified && version?.installable
    && ((missing && c?.installable) || select) ? version.version : null;
  const needsSource = !!setup && setup.managed && !unsupported && (!c || (needsApply && !receipt)
    || ((missing || configuring) && (!version?.installable || !verified || (missing && !c.installable))));
  const state = !setup ? entry.error ? "unavailable" : "checking" : unsupported ? "unsupported" : setup && !setup.managed && !selectedStage ? "unmanaged"
    : needsApply ? "needsApply" : selectedStage ? signed
    : configuring ? incompatible ? "incompatible" : select ? "downloaded" : "dependencies"
    : missing && !needsSource ? "missing" : "unavailable";
  const diagnostics = new Set([
    entry.error, signIn?.error, op?.action === "detect" && checked && op.errorCode?.startsWith("external_dependency_") ? null : failure(op), failure(setup?.indexOperation),
    ...[prior, rejection].map((e) => e && [e.status ? "HTTP " + e.status : null, e.code, e.message].filter(Boolean).join(" · ")),
    // An installed and selected adapter keeps working when the checked channel does not carry it (EVA 2026-12-26):
    // shown as a plain note, not a failure.
    active && c?.reasonCode === "component_not_offered" ? null : c?.reasonCode,
    ...(version?.signatureStatus && !source && !["indexVerified", "manifestVerified"].includes(version.signatureStatus) ? [version.signatureStatus] : []),
    ...req?.issues.filter((i) => i.code !== "component_missing" && !(configuring && deps.some((d) => d.reasonCode === i.code))).map((i) => i.code) ?? [],
    ...steps,
    ...(!selectedStage && !configuring && !missing && c?.setupStage ? [c.setupStage] : []),
    ...(active && !["unknown", "ready", "verificationRequired", "signedOut"].includes(login) ? [login] : []),
  ].filter((s): s is string => !!s));
  const showCreateHint = state !== "ready" && state !== "needsApply";
  const notOffered = c?.reasonCode === "component_not_offered";
  return { state, showCreateHint, notOffered, manifestMissing, sourceIssue, op, active, selected, candidate, receipt, version, source: verified ? source : null, login, selectedStage, signed, allowed,
    configuring, applyPaths, problems, deps, installVersion, needsSource, diagnostics: [...diagnostics] } as const;
}
