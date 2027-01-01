// Onboarding and 「新功能」 (owner 2026-10-19; TODO 开源前清单): a one-time introduction (what an agent and a
// project are, the first Profile, the wording preset) and, once per desktop version, that version's
// changelog summary. Per device (localStorage, like the changelog's seen version); Settings → 关于 turns the
// 新功能 dialog off / on and replays either one. components/OnboardingDialog renders what `pending` says.
import { useEffect, useSyncExternalStore } from "react";
import { compareVersions, parseVersion } from "../../../shared/binaryUpdate";
import { releaseVersion, type ChangelogRelease } from "../../../shared/changelog";

/**
 * Bump when the introduction changes enough that everyone should see it again. 3 = the merged 0.2.0 flow (owner
 * 2026-10-24: every user walks it once at 0.2.0, upgraders from 0.1.x included, their choices preselected).
 */
export const ONBOARDING_REVISION = 3;

const KEY = "cutex-desktop.onboarding";

export interface OnboardingState {
  /** The introduction revision last finished or skipped (0 = never). */
  doneRevision: number;
  /** Show a version's 新功能 once after updating to it. */
  whatsNew: boolean;
  /** The desktop version whose 新功能 was last shown (or skipped); null = none yet. */
  lastWhatsNew: string | null;
  /** Testing (development builds only, Settings → 关于): every new build shows the whole introduction, then the newest 新功能. */
  testEveryBuild: boolean;
  /** The build (`version@commit`) the testing switch last showed it for. */
  lastTestBuild: string | null;
}

/** `auto`: opened by itself at start (not a replay) — the first one on a device asks 「要看引导和提示吗？」 first (lib/guides). */
export type OnboardingView =
  | { kind: "intro"; /** Testing switch: record this build and show `whatsNew` (a version) afterwards. */ test?: { build: string; whatsNew: string | null }; auto?: boolean }
  | { kind: "whatsNew"; version: string; auto?: boolean };

const DEFAULTS: OnboardingState = { doneRevision: 0, whatsNew: true, lastWhatsNew: null, testEveryBuild: false, lastTestBuild: null };

function load(): OnboardingState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<OnboardingState> | null;
    if (!raw || typeof raw !== "object") return DEFAULTS;
    return {
      doneRevision: typeof raw.doneRevision === "number" ? raw.doneRevision : 0,
      whatsNew: typeof raw.whatsNew === "boolean" ? raw.whatsNew : true,
      lastWhatsNew: typeof raw.lastWhatsNew === "string" ? raw.lastWhatsNew : null,
      testEveryBuild: raw.testEveryBuild === true,
      lastTestBuild: typeof raw.lastTestBuild === "string" ? raw.lastTestBuild : null,
    };
  } catch {
    return DEFAULTS;
  }
}

let state = load();
/** What is open now (an explicit replay from 关于, or the automatic one). */
let open: OnboardingView | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function save(next: OnboardingState): void {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage unavailable: the dialog may show again next start
  }
  emit();
}

const EMPTY_RELEASES: readonly ChangelogRelease[] = [];
let releases: readonly ChangelogRelease[] | undefined;
let loadingReleases: Promise<readonly ChangelogRelease[]> | undefined;

export function provideReleases(list: readonly ChangelogRelease[]): void {
  releases = list;
  emit();
}

export function loadBundledReleases(): Promise<readonly ChangelogRelease[]> {
  if (releases) return Promise.resolve(releases);
  return (loadingReleases ??= import("../modules/about/changelog").then(({ BUNDLED_CHANGELOG }) => {
    if (!releases) provideReleases(BUNDLED_CHANGELOG.releases);
    return releases ?? EMPTY_RELEASES;
  }).finally(() => { loadingReleases = undefined; }));
}

export function useBundledReleases(): readonly ChangelogRelease[] {
  useEffect(() => { void loadBundledReleases().catch(() => {}); }, []);
  return useSyncExternalStore(subscribe, () => releases ?? EMPTY_RELEASES);
}

export function getOnboarding(): OnboardingState {
  return state;
}

/** Settings sync (lib/settingsSync): the introduction and 「新功能」 seen on another device count here too. */
export function setOnboardingSeen(seen: { doneRevision?: number; lastWhatsNew?: string | null }): void {
  save({ ...state, ...seen });
}

export function subscribeOnboarding(listener: () => void): () => void {
  return subscribe(listener);
}

export function useOnboarding(): OnboardingState {
  return useSyncExternalStore(subscribe, () => state);
}

export function useOnboardingView(): OnboardingView | null {
  return useSyncExternalStore(subscribe, () => open);
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * What to show by itself at start, for this desktop `version` (null = unknown, e.g. a dev build) and the
 * versions the bundled changelog lists: the introduction until it was finished once; else this version's
 * 新功能 when it is listed, newer than the last one shown, and the switch is on. A first run never also
 * shows 新功能 (the introduction marks the version as seen).
 */
export function automaticView(s: OnboardingState, build: string | null, listed: readonly string[]): OnboardingView | null {
  if (s.doneRevision < ONBOARDING_REVISION) return { kind: "intro" };
  // An internal build (0.2.13-r338) shows its public version's section (releaseVersion).
  const version = releaseVersion(build);
  const last = s.lastWhatsNew ? releaseVersion(s.lastWhatsNew) : null;
  if (!s.whatsNew || !version || !listed.some((v) => releaseVersion(v) === version) || last === version) return null;
  const now = parseVersion(version);
  const seen = last ? parseVersion(last) : null;
  if (now && seen && compareVersions(now, seen) <= 0) return null;
  return { kind: "whatsNew", version };
}

/**
 * The testing switch's view for this `build` (`version@commit`; null = unknown): the whole introduction once
 * per new build, followed by the newest listed release's 新功能. Null when the switch is off or the build was
 * shown already.
 */
export function testView(s: OnboardingState, build: string | null, listed: readonly string[]): OnboardingView | null {
  if (!s.testEveryBuild || !build || s.lastTestBuild === build) return null;
  return { kind: "intro", test: { build, whatsNew: listed[0] ?? null } };
}

/** Opens a view (关于 → 重新看一遍 / 这个版本的新功能, or the automatic start). */
export function openOnboarding(view: OnboardingView): void {
  open = view;
  emit();
}

/** Closes the dialog; `finished` records the introduction / the version's 新功能 as seen. */
export function closeOnboarding(version: string | null): void {
  const view = open;
  open = null;
  if (view?.kind === "intro" && view.test) {
    save({ ...state, doneRevision: ONBOARDING_REVISION, lastTestBuild: view.test.build });
    if (view.test.whatsNew) openOnboarding({ kind: "whatsNew", version: view.test.whatsNew });
  } else if (view?.kind === "intro") save({ ...state, doneRevision: ONBOARDING_REVISION, lastWhatsNew: releaseVersion(version) ?? state.lastWhatsNew });
  else if (view?.kind === "whatsNew") save({ ...state, lastWhatsNew: view.version });
  else emit();
}

/**
 * 跳过所有引导 (lib/guides): the introduction counts as finished and `version`'s 新功能 as seen, without opening
 * anything; closes what is open.
 */
export function finishOnboarding(version: string | null): void {
  open = null;
  save({ ...state, doneRevision: ONBOARDING_REVISION, lastWhatsNew: version ?? state.lastWhatsNew });
}

export function setWhatsNewEnabled(on: boolean): void {
  save({ ...state, whatsNew: on });
}

/** Testing switch (development builds): on = the next new build shows everything again. */
export function setTestEveryBuild(on: boolean): void {
  save({ ...state, testEveryBuild: on, lastTestBuild: on ? state.lastTestBuild : null });
}

/** Tests: start from a clean state. */
export function resetOnboardingForTest(): void {
  open = null;
  state = load();
  emit();
}
