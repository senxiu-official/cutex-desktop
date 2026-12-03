// cutex owner-attachment-forward-v1 (phase 1, same host; v2 adds the source host): the owner's images carry stable
// references (`cutex:attachment/<uuid>`) a Director may forward to a project member with agent_delegate / agent_tell.
// What the desktop and the phone read, all pure:
// - the owner's message: the submit receipt / queued / submitted events carry `attachmentRefs` (ref, mime, size,
//   inputIndex); the native `userMessage` in history carries a text part `附件引用：<ref>` right after each image
//   (cutex project_owner_input), which is not message text: `ownerContentRefs` pairs each image with its ref and drops it;
// - a recipient's history: the external event body carries `images` (Native r73) or `attachments` (Claude adapter),
//   each `{attachmentRef, mime, size, origin}`; delegations also list `ownerImageRefs` in their view; a model that
//   cannot see images gets a line `附件：<ref>（此模型无法看图）` appended to the task text;
// - the sender's history: the tool call's `attachments` argument (art- artifact IDs may be mixed in).
// The ref is opaque and grants nothing by itself.

export const ATTACHMENT_FORWARD_FEATURE = "owner-attachment-forward-v1";

const REF = /^cutex:attachment\/[0-9A-Za-z-]{1,64}$/;
export const isAttachmentRef = (v: unknown): v is string => typeof v === "string" && REF.test(v);

/** One image reference of an owner message (receipt / events). */
export interface OwnerAttachmentRef {
  ref: string;
  mime: string;
  size: number;
  inputIndex: number;
}

/** `attachmentRefs` of a receipt or event, kept only when well formed. */
export function readAttachmentRefs(v: unknown): OwnerAttachmentRef[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((r): OwnerAttachmentRef[] => {
    const o = r as Record<string, unknown> | null;
    if (!o || !isAttachmentRef(o.ref) || typeof o.inputIndex !== "number" || !Number.isInteger(o.inputIndex) || o.inputIndex < 0) return [];
    return [{ ref: o.ref, mime: typeof o.mime === "string" ? o.mime : "", size: typeof o.size === "number" ? o.size : 0, inputIndex: o.inputIndex }];
  });
}

const IMAGE_PARTS = new Set(["image", "localImage", "imageNotLoaded", "cutexBlob"]);
const OWNER_REF_TEXT = /^附件引用：(cutex:attachment\/[0-9A-Za-z-]{1,64})$/;

/**
 * A native userMessage's content with the ref text parts paired to their images: `refs[i]` is the ref of the i-th
 * image part (null: none), and `content` drops the paired text parts. A text part that does not follow an image is
 * the owner's own text and stays.
 */
export function ownerContentRefs<T extends { type: string; text?: unknown }>(content: readonly T[]): { content: T[]; refs: (string | null)[] } {
  const out: T[] = [];
  const refs: (string | null)[] = [];
  for (let i = 0; i < content.length; i++) {
    const part = content[i]!;
    out.push(part);
    if (!IMAGE_PARTS.has(part.type)) continue;
    const next = content[i + 1];
    const m = next?.type === "text" && typeof next.text === "string" ? OWNER_REF_TEXT.exec(next.text.trim()) : null;
    refs.push(m ? m[1]! : null);
    if (m) i++;
  }
  return { content: out, refs };
}

/** Where a forwarded image came from: an owner message (in the forwarding Director's session, on `hostId`). */
export interface ForwardedImageOrigin {
  kind: string;
  sessionId: string | null;
  messageId: string | null;
  /** v2: the authenticated source instance; absent on same-host (phase 1) records. */
  hostId: string | null;
  hostLabel: string | null;
}

export interface ForwardedImage {
  ref: string;
  mime: string | null;
  size: number | null;
  origin: ForwardedImageOrigin | null;
  /** The recipient's model could not see it (the text fallback line). */
  unsupported: boolean;
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function origin(v: unknown): ForwardedImageOrigin | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return null;
  return { kind: str(o.kind) ?? "owner", sessionId: str(o.sessionId), messageId: str(o.messageId), hostId: str(o.hostId), hostLabel: str(o.hostLabel) };
}

const UNSUPPORTED_LINE = /^附件：(cutex:attachment\/[0-9A-Za-z-]{1,64})（([^）]*)）\s*$/;

/**
 * The images an external event forwards, and its text without the fallback lines. `body`: the parsed event body
 * (`images` / `attachments`); `viewRefs`: the view's `ownerImageRefs`; `text`: the message text as shown.
 */
export function forwardedImages(body: unknown, viewRefs: unknown, text: string): { images: ForwardedImage[]; text: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const list = Array.isArray(b.images) ? b.images : Array.isArray(b.attachments) ? b.attachments : [];
  const images: ForwardedImage[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const r = raw as Record<string, unknown> | null;
    if (!r || !isAttachmentRef(r.attachmentRef) || seen.has(r.attachmentRef)) continue;
    seen.add(r.attachmentRef);
    images.push({ ref: r.attachmentRef, mime: str(r.mime), size: typeof r.size === "number" ? r.size : null, origin: origin(r.origin), unsupported: false });
  }
  const unsupported = new Set<string>();
  const kept: string[] = [];
  for (const line of text.split("\n")) {
    const m = UNSUPPORTED_LINE.exec(line.trim());
    if (m) unsupported.add(m[1]!);
    else kept.push(line);
  }
  const add = (ref: string) => {
    if (seen.has(ref)) return;
    seen.add(ref);
    images.push({ ref, mime: null, size: null, origin: null, unsupported: false });
  };
  if (Array.isArray(viewRefs)) for (const ref of viewRefs) if (isAttachmentRef(ref)) add(ref);
  for (const ref of unsupported) add(ref);
  for (const img of images) if (unsupported.has(img.ref)) img.unsupported = true;
  return { images, text: unsupported.size ? kept.join("\n").replace(/\n+$/, "") : text };
}

/** The image references an agent_delegate / agent_tell call forwards (its `attachments` argument; art- IDs are not images). */
export function toolAttachmentRefs(args: unknown): string[] {
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  return Array.isArray(a.attachments) ? [...new Set(a.attachments.filter(isAttachmentRef))] : [];
}

/** cutex refuses a forward it does not allow (unknown / inaccessible ref, wrong recipient, another host). */
export const ATTACHMENT_FORWARD_DENIED = "attachmentForwardDenied";

/**
 * owner-attachment-history-read-v1: the history / bootstrap `userMessage` carries `attachmentRefs` itself. `refs[i]` is
 * the ref of the i-th image part: the structured field first (its `inputIndex` counts the submitted input, which is the
 * content without the 附件引用 text parts), else those text parts. `content` drops the paired text parts either way.
 */
export function ownerMessageRefs<T extends { type: string; text?: unknown }>(content: readonly T[], structured: unknown): { content: T[]; refs: (string | null)[] } {
  const parsed = ownerContentRefs(content);
  const list = readAttachmentRefs(structured);
  if (!list.length) return parsed;
  const ordinal = new Map<number, number>();
  parsed.content.forEach((part, index) => { if (IMAGE_PARTS.has(part.type)) ordinal.set(index, ordinal.size); });
  const refs: (string | null)[] = Array.from({ length: ordinal.size }, () => null);
  for (const entry of list) {
    const k = ordinal.get(entry.inputIndex);
    // An index that is not an image of this content: the field does not describe it; keep the text pairing.
    if (k === undefined || refs[k]) return parsed;
    refs[k] = entry.ref;
  }
  return { content: parsed.content, refs: refs.map((ref, k) => ref ?? parsed.refs[k] ?? null) };
}

/** The canonical lowercase UUID of a ref (the received-images read path), else null. */
export function attachmentUuid(ref: unknown): string | null {
  if (typeof ref !== "string") return null;
  const m = /^cutex:attachment\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(ref);
  return m ? m[1]! : null;
}

/** Capability: structured refs on the owner's historical message, and the recipient's received-images read. */
export const ATTACHMENT_HISTORY_READ_FEATURE = "owner-attachment-history-read-v1";
