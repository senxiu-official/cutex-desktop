export function errorDetail(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  // Some hosts already put the outer code in the message. Preserve distinct and unknown codes.
  return raw.replace(/^([a-z][a-z0-9_]*):\s*(?:\1:\s*)+/, "$1: ");
}

// Show the code unless the message includes it already or it is the generic "other".
export function codeAndMessage(error: { code: string; message?: string | null }): string {
  const message = errorDetail((error.message ?? "").trim());
  const code = error.code && error.code !== "other" && !message.includes(error.code) ? error.code : "";
  return [code, message].filter(Boolean).join(": ") || error.code;
}
