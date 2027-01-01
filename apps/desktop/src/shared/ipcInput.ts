import type { UserInputSubmitResult, OwnerJoinDelegation } from "@cutex-desktop/protocol";

/** Electron retains only Error.message. Carry just the typed admission refusal and its delay,
 * never copy the daemon's human-readable text into this decision. */
export function ownerIngressWaitMessage(retryAfterMs: number | null, code: string): string {
  return code + ":ownerIngress:" + (Number.isSafeInteger(retryAfterMs) ? retryAfterMs : "");
}

export function isOwnerIngressWait(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /^(?:Error invoking remote method '[^']*': (?:Error: )?)?(?:user_input_in_progress|owner_input_backlog_pending):ownerIngress:\d*$/.test(message);
}

/** `imageInput.busyBehavior` of the host settings (image-input-steering). */
export type ImageBusyBehavior = "queue" | "steer";

/**
 * image-input-steering: how the native actually took a message's images (submit / queue-steer success,
 * `cutex/userInput/submitted`), only when it really accepted them: `pathText` = the image's file path on
 * the target host as text (Claude), `nativeImage` = the image itself. Not "the model saw the image".
 */
export type ImageDelivery = "pathText" | "nativeImage";

/** Extra cute-codex UserInput items the composer can attach (images, palette skills). */
export type ExtraInput =
  | { type: "image"; url: string }
  | { type: "localImage"; path: string }
  | { type: "skill"; name: string; path: string }
  | { type: "mention"; name: string; path: string }
  /**
   * A plain file of the draft (shared file transfer 1C): main's upload id, never sent as an input item — main turns the
   * message's files into `fileAttachments` (committed ids, in order). Name / size / type for the sending row only.
   */
  | { type: "cutexFileUpload"; id: string; name: string; size: number; mime: string };

export interface QueuePromoteResult {
  /** `imageDelivery`: the queue-steer receipt (image-input-steering), only when cutex sent one. */
  result: UserInputSubmitResult & { imageDelivery?: ImageDelivery };
  clientUserMessageId: string;
  /** Legacy remove/submit returns its input. Atomic steer uses the renderer's CAS-matched item. */
  input?: unknown[];
}

export interface SubmitOptions {
  joinDelegation?: OwnerJoinDelegation;
  extra?: ExtraInput[];
  clientUserMessageId?: string;
  /** interrupt-send-many-v1, strategy "interrupt": the unread owner inputs (by id + rev) that go along before the draft. */
  interruptSend?: import("@cutex-desktop/protocol").InputInterruptSendManyParams;
  /** mention-grants-v1: the grants this message carries (main checks them; absent = a legacy send). */
  mentionGrants?: import("@cutex-desktop/cutex-client/mentions").MentionGrantsSubmit;
}

export interface PickedImage {
  path: string;
  name: string;
  size: number;
  /** data: URL for the thumbnail only (the file itself is sent by path) — unless `shrunk`. */
  preview: string | null;
  /** Only present during selection. The renderer consumes the ticket before storing a draft. */
  ticket?: string;
  mime?: string;
  /** The selected file exceeds the send limit. Once fitted, send the preview inline. */
  shrunk?: boolean;
  /** Set when the file is rejected (too large / unreadable). */
  error?: string;
}
