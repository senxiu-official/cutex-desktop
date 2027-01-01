// 项目看板 retired (owner 2026-12-21: 「完全没必要」, docs/slim-install.md 旧看板退役清单). Its separate window is gone and
// `project-board` is a retired module id (shared/modulePacks RETIRED_MODULE_IDS: no switch, no pack, no local module may
// take the id). 项目 → 全部项目 lists every project with its members online, 需要你 and latest activity, and each
// project's 概览 has the rest. A device that used the old window hears it once, in the window's toast with
// 打开全部项目:
// - the module switch was saved on (an optional module from 12-19): primeBoardRetired notes it at start, before
//   lib/retiredModules forgets the switch; or
// - main finds the window's prefs file (userData/board-window.json, written once the window was used; 0.2.12 and
//   earlier had no module switch). Main only checks that it exists; the file stays, so going back to an older
//   version keeps the old window's order, pins and place.
// A device that never used it (a new install too) is marked done without a note. No answer from main (an older
// preload, the browser preview without its flag) writes nothing: asked again at the next start.
import { bridge } from "../bridge";
import { translate } from "../i18n";
import { MODULES_PREFS_KEY } from "../modules/types";
import { showShelfNotice } from "./shelves";

export const BOARD_RETIRED_KEY = "cutex-desktop.boardRetiredNotice";
export const RETIRED_BOARD_MODULE = "project-board";
/** Like the GPU notice: it comes at startup, often before the owner looks. */
export const BOARD_RETIRED_NOTICE_MS = 20_000;

interface NoticeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const localStore: NoticeStorage = {
  getItem: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
  setItem: (key, value) => { try { localStorage.setItem(key, value); } catch { /* asked again next start */ } },
};

/**
 * Start-up, before the retired switches are forgotten (modules/app startAppModules): a device whose old module switch
 * was saved on is marked to hear the note.
 */
export function primeBoardRetired(storage: NoticeStorage = localStore): void {
  try {
    if (storage.getItem(BOARD_RETIRED_KEY) !== null) return;
    const prefs = JSON.parse(storage.getItem(MODULES_PREFS_KEY) ?? "null") as { v?: unknown; enabled?: Record<string, unknown> } | null;
    if (prefs?.v === 1 && prefs.enabled?.[RETIRED_BOARD_MODULE] === true) storage.setItem(BOARD_RETIRED_KEY, "show");
  } catch {
    /* unreadable prefs: main's answer decides */
  }
}

export interface BoardRetiredDeps {
  storage?: NoticeStorage;
  /** Main: the old window's prefs file exists. Undefined: no answer possible this run. */
  wasUsed?: () => Promise<boolean> | undefined;
  /** 打开全部项目. */
  openProjects: () => void;
  show?: typeof showShelfNotice;
}

let started = false;
/**
 * modules/projects activation (core; its page is where the note points). A focus-host switch restarts modules: asked
 * once per run.
 */
export function startBoardRetiredNotice(openProjects: () => void): void {
  if (started) return;
  started = true;
  void noticeBoardRetired({ wasUsed: () => bridge.shell?.boardWasUsed?.(), openProjects });
}

/** Once per device. Resolves when it has decided (or found nothing to decide with this run). */
export async function noticeBoardRetired({ storage = localStore, wasUsed, openProjects, show = showShelfNotice }: BoardRetiredDeps): Promise<void> {
  const state = storage.getItem(BOARD_RETIRED_KEY);
  if (state === "done") return;
  let used = state === "show";
  if (!used) {
    const pending = wasUsed?.();
    if (!pending) return;
    const answer = await pending.then((value) => value === true, () => null);
    if (answer === null) return;
    used = answer;
  }
  storage.setItem(BOARD_RETIRED_KEY, "done");
  if (used) show(translate("boardRetired.notice"), { label: translate("boardRetired.open"), run: openProjects }, { ms: BOARD_RETIRED_NOTICE_MS, wrap: true });
}
