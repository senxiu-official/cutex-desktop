// Opening the 个人助理 surface from core code (owner 2026-11-29: the former 个人助理 page and the 今日 Shelf are one
// surface, on the right or in the main area). The personal-assistants module registers its openers here when it loads
// (modules/personal-assistants/index.ts), so the shell reaches it without importing the module. The ask is the former
// page's params (`host` + `id`, `tab`, `view=requests`, `scope=all`, `template` + `review` + `reviewRevision`); without the
// module the page itself opens with them, as before.
import { services } from "../modules/app";

export type PaOpenParams = Record<string, string>;

export interface PaOpeners {
  /** On the right: the focused conversation's Shelf. */
  shelf(params: PaOpenParams): void;
  /** In the main area (over the conversation column). */
  main(params: PaOpenParams): void;
}

let openers: PaOpeners | null = null;

export function setPaOpeners(next: PaOpeners | null): void {
  openers = next;
}

export function openPaSurface(where: keyof PaOpeners, params: PaOpenParams = {}): void {
  if (openers) openers[where](params);
  else services.ui.openPage("personal-assistants.page", params);
}
