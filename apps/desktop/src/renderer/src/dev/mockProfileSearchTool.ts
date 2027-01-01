// cutex profile-search-tool in the preview mock (dev/mockBridge): the per-profile `searchTool` switch, owner-set,
// default off, Codex API-key profiles only — as cutex's profile read and PATCH treat it. Its own file so a test can
// check the rule without loading the whole preview bridge.

/** What the rule reads of a mock profile. */
export interface SearchToolProfile {
  cliKind?: string;
  authKind?: string;
  searchTool?: boolean;
}

/** The switch is offered (editable) on Codex API-key profiles only. */
export const searchToolOffered = (p: SearchToolProfile): boolean => p.cliKind !== "claude" && p.authKind === "apiKey";

/** The profile's effective value: on only where it is offered and the owner turned it on. */
export const searchToolValue = (p: SearchToolProfile): boolean => searchToolOffered(p) && !!p.searchTool;

/** PATCH `searchTool`: turning it on elsewhere is refused with cutex's message; off is always accepted. */
export function patchSearchTool(p: SearchToolProfile, value: boolean): void {
  if (value && !searchToolOffered(p)) throw new Error("invalid_request: searchTool applies to Codex API-key profiles only");
  p.searchTool = value;
}
