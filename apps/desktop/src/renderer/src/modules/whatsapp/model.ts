// WhatsApp (module `whatsapp`): main's watcher view and its status words.
import type { WhatsAppWatchView } from "../../../../shared/browser";
import type { MessageKey } from "../../i18n";
import { safeActionCode } from "../../lib/actionFailure";
import { keyringUnavailableKey } from "../../lib/credentialFailure";
import { withCode } from "../../lib/unknownCode";

export const WHATSAPP_SLUG = "whatsapp";
export const WHATSAPP_URL = "https://web.whatsapp.com/";
/** WhatsApp's own Shelf page (owner 2026-12-04): a side component of this module showing the bound owner tab. */
export const WHATSAPP_PAGE_KIND = "whatsapp.web";

/** main's WhatsApp watcher view (shared/browser.ts). */
export type WhatsAppWatch = WhatsAppWatchView;

export type WhatsAppState = WhatsAppWatch["status"] | "relink" | "keyring";

/** 待关联 vs 需重新关联: a tab that was linked before and shows the QR again needs re-linking. */
export function whatsAppState(w: WhatsAppWatch | null): WhatsAppState {
  if (!w || !w.enabled) return "disabled";
  if (w.status === "link") return w.linked ? "relink" : "link";
  if (w.status === "credential" && w.credentialProblem === "keyring_unavailable") return "keyring";
  return w.status;
}

const ERROR_KEYS = {
  whatsapp_module_off: "whatsapp.error.moduleOff",
  whatsapp_settings_busy: "whatsapp.error.settingsBusy",
  whatsapp_different_tab: "whatsapp.error.differentTab",
  whatsapp_tab_bound: "whatsapp.error.differentTab",
  whatsapp_local_host_required: "whatsapp.error.localHost",
  whatsapp_owner_tab_required: "whatsapp.error.ownerTab",
  whatsapp_page_changed: "whatsapp.error.pageChanged",
  whatsapp_tab_changed: "whatsapp.error.pageChanged",
  whatsapp_secure_storage_unavailable: "credential.keyringUnavailable",
  whatsapp_service_unavailable: "whatsapp.error.service",
  whatsapp_service_credential_unavailable: "whatsapp.error.credential",
} as const;

type KnownErrorKey = (typeof ERROR_KEYS)[keyof typeof ERROR_KEYS] | "whatsapp.bindTimeout";
export type WhatsAppError = { key: KnownErrorKey } | { key: "whatsapp.error.other"; code?: string };

function whatsAppCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) return safeActionCode(error.code);
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const body = message.trim().replace(/^(?:Error invoking remote method '[^']+':\s*)?(?:[A-Za-z]*Error:\s*)?(?:\d{3}\s+)?/, "");
  const code = safeActionCode(body.split(":", 1)[0]);
  // Older IPC/API errors carry a WhatsApp or shared snake_case code before the message separator.
  return code && (code.startsWith("whatsapp_") || /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(code)) ? code : null;
}

export function whatsAppError(error: unknown): WhatsAppError {
  const code = whatsAppCode(error);
  if (!code) return { key: "whatsapp.error.other" };
  if (Object.hasOwn(ERROR_KEYS, code)) return { key: ERROR_KEYS[code as keyof typeof ERROR_KEYS] };
  return { key: "whatsapp.error.other", code };
}

export function whatsAppErrorText(error: WhatsAppError, t: (key: MessageKey, vars?: Record<string, string | number>) => string, platform: string | undefined): string {
  if (error.key === "credential.keyringUnavailable") {
    return `${t(keyringUnavailableKey(platform))} ${t("whatsapp.detail.keyring")}`;
  }
  const words = t(error.key);
  return error.key === "whatsapp.error.other" && error.code ? withCode(t, words, error.code) : words;
}

export const WHATSAPP_TONE: Record<WhatsAppState, "ok" | "warn" | "muted" | "busy"> = {
  ready: "ok",
  link: "warn",
  relink: "warn",
  offline: "warn",
  unknown: "warn",
  credential: "warn",
  keyring: "warn",
  waiting: "busy",
  disabled: "muted",
};
