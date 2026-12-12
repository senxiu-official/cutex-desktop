// An error the host gave as a code and a message, shown together (R2): the raw code unless it is the generic "other" or
// the message already says it, then the message. Nothing translated: the caller's generic words go around it.
export function codeAndMessage(error: { code: string; message?: string | null }): string {
  const message = (error.message ?? "").trim();
  const code = error.code && error.code !== "other" && !message.includes(error.code) ? error.code : "";
  return [code, message].filter(Boolean).join(": ") || error.code;
}
