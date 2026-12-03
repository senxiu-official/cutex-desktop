// The 默认助理 as the shell's menus see it (a 个人助理 row's 设为默认助理, lib/menus): the personal-assistants module
// registers its reader and writer here when it loads (modules/personal-assistants/index.ts), so core code reaches it
// without importing the module. Writes go the module's way: cutex's owner settings where the settings host keeps them
// (`personal-assistants-owner-settings-v1`), else this device.
export interface PaDefaultAccess {
  /** The assistant the title-bar button opens now (the stored default, else the first one). */
  isDefault(hostId: string, assistantId: string): boolean;
  setDefault(hostId: string, assistantId: string): void;
}

let access: PaDefaultAccess | null = null;

export function setPaDefaultAccess(next: PaDefaultAccess | null): void {
  access = next;
}

/** Null while the module is not loaded (no row is offered then). */
export function paDefaultAccess(): PaDefaultAccess | null {
  return access;
}
