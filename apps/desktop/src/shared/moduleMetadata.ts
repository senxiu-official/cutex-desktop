/** App-owned first-party metadata, independent of the signed pack index and module API. */
export interface ModuleMetadata {
  readonly optional: true;
  /**
   * Turned on per project on the project's host, not per device (docs/desktop-modules.md §34): the module is loaded
   * wherever a host has `capability`; Settings › 模块 shows no device switch for it (presets and resets skip it) and its
   * surfaces show only where the host says the project has it on.
   */
  readonly hostSwitch?: { readonly scope: "project"; readonly capability: string };
}

const FIRST_PARTY_MODULE_METADATA: Readonly<Partial<Record<string, ModuleMetadata>>> = {
  agenda: { optional: true, hostSwitch: { scope: "project", capability: "project-agendas-v1" } },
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
