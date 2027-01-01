/** App-owned first-party metadata, independent of the signed pack index and module API. */
export interface ModuleMetadata {
  /** Starts off on new installs; presets skip it. */
  readonly optional?: true;
  /** An older, rarely used feature kept for those who want it (Settings › 模块 tag 旧功能; owner 2026-12-19, 项目看板). */
  readonly legacy?: true;
  /**
   * Turned on per project on the project's host, not per device (docs/desktop-modules.md §34): the module is loaded
   * wherever a host has `capability`; Settings › 模块 shows no device switch for it (presets and resets skip it) and its
   * surfaces show only where the host says the project has it on.
   */
  readonly hostSwitch?: { readonly scope: "project"; readonly capability: string };
  /**
   * Not listed anywhere (Settings › 模块, settings search) while no host offers `capability`: a module the owner cannot
   * use shows no entry and no switch (构筑, owner brief 2026-12-18). Listed again once a host offers it, on or off.
   */
  readonly listedWith?: string;
}

const FIRST_PARTY_MODULE_METADATA: Readonly<Partial<Record<string, ModuleMetadata>>> = {
  agenda: { optional: true, hostSwitch: { scope: "project", capability: "project-agendas-v1" } },
  "member-requests": { optional: true, hostSwitch: { scope: "project", capability: "project-member-requests" } },
  "work-modes": { listedWith: "work-modes-v1" },
  "baidu-pan": { optional: true },
  "chat-bubbles": { optional: true },
  nci: { optional: true },
  whatsapp: { optional: true },
};

export function moduleMetadata(id: string): ModuleMetadata | undefined {
  return Object.hasOwn(FIRST_PARTY_MODULE_METADATA, id) ? FIRST_PARTY_MODULE_METADATA[id] : undefined;
}

/** A module switched per project on its host (no device switch). */
export const hostSwitched = (id: string): boolean => !!moduleMetadata(id)?.hostSwitch;
