// Display names only. Never derive application identity, paths or wire identifiers from these.
export const APP_NAME = "TethysUNE";
export const CORE_NAME = "TethysUNE Core";
// A version, build label or unrelated capability does not prove that an alias
// is installed on the target host. Use cutex unless the host supplies the new command.
export const CORE_COMMAND = "tethys-une-core";

/** Only the target host's exact instruction for the locally validated arguments
 * establishes the new spelling for that command. No evidence carries across hosts. */
export function coreCommand(evidence?: { line: string | undefined; args: string }): "cutex" | typeof CORE_COMMAND {
  return evidence && evidence.line === `${CORE_COMMAND} ${evidence.args}` ? CORE_COMMAND : "cutex";
}

/** Fixed names have no case, article or plural variants. */
export function brandName(token: string): string | undefined {
  if (token === "app") return APP_NAME;
  if (token === "core") return CORE_NAME;
  return undefined;
}

/** Only for trusted message templates, before interpolating user or server data. */
export function expandBrand(template: string): string {
  if (!template.includes("{{")) return template;
  return template.replace(/\{\{([^{}]*)\}\}/g, (whole, token: string) => brandName(token) ?? whole);
}
