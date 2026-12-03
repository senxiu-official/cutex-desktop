// r308 Google Antigravity (Gemini): what the sign-in status means for the owner — the tag tone and the next step on the
// host (a short guide; `agy acp --login` only where a terminal sign-in helps). Pure, unit-tested.
import type { AntigravityState } from "../../../shared/antigravity";
import type { MessageKey } from "../i18n";

/** The terminal command of the sign-in / verification guide (contract: on the host, as the OS account running cutex). */
export const ANTIGRAVITY_LOGIN_COMMAND = "agy acp --login";

/** The tag tone of a state. */
export function antigravityTone(state: AntigravityState): "ok" | "attention" | "danger" | "neutral" {
  switch (state) {
    case "ready":
      return "ok";
    case "signedOut":
    case "verificationRequired":
    case "cliMissing":
    case "componentMissing":
      return "attention";
    case "unavailable":
      return "danger";
    default:
      return "neutral";
  }
}

/** What to do next on the host: the guide line and whether it shows the `agy acp --login` command; null when ready. */
export function antigravityGuide(state: AntigravityState): { text: MessageKey; command: boolean } | null {
  switch (state) {
    case "ready":
      return null;
    case "signedOut":
      return { text: "antigravity.guide.signIn", command: true };
    case "verificationRequired":
      return { text: "antigravity.guide.verify", command: true };
    case "cliMissing":
      return { text: "antigravity.guide.cliMissing", command: false };
    case "componentMissing":
      return { text: "antigravity.guide.componentMissing", command: false };
    case "unknown":
      return { text: "antigravity.guide.unknown", command: false };
    default:
      return { text: "antigravity.guide.unavailable", command: false };
  }
}
