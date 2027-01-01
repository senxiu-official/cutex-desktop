// cutex owner-attachment-forward-v1 (phase 1, same host; v2 adds the source host): the owner's images carry stable
// references (`cutex:attachment/<uuid>`) a Director may forward to a project member with agent_delegate / agent_tell.
// What the desktop and the phone read, all pure:
// - the owner's message: the submit receipt / queued / submitted events carry `attachmentRefs` (ref, mime, size,
//   inputIndex); the native `userMessage` in history carries a text part `附件引用：<ref>` right after each image
//   (cutex project_owner_input), or — where the runtime adapter joins the text parts — a line `附件引用：<ref>` in the
//   message text; neither is message text: `ownerContentRefs` pairs each image with its ref and drops it;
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
// Agent-language contract batch 2 (2026-12-14): the English `[image_reference] Attachment: <ref>` reads like 附件引用.
const OWNER_REF_TEXT = /^(?:附件引用：|\[image_reference\] Attachment: )(cutex:attachment\/[0-9A-Za-z-]{1,64})$/;
/**
 * cutex's path-text image (management/v2/user_input/image_steering.rs claude_path_text): a Claude agent steered mid-turn
 * gets each image as this one line, not an image part (the desktop shows it as the image, lib/pathTextImages).
 */
const PATH_IMAGE_LINE = "[Image supplied as a file path on this agent's host; use your image-reading tool to inspect it. Path is a JSON string: ";
const hasPathImage = (content: readonly { type: string; text?: unknown }[]) =>
  content.some((part) => part.type === "text" && typeof part.text === "string" && part.text.split("\n").some((line) => line.startsWith(PATH_IMAGE_LINE) && line.endsWith("]")));

/**
 * A native userMessage's content with the ref text parts paired to their images: `refs[i]` is the ref of the i-th
 * image part (null: none), and `content` drops the ref text. Two history shapes (owner 2026-12-04: the lines showed in
 * the owner's bubble):
 * - Native Codex keeps the input parts: `[text?, image, "附件引用：A", image, "附件引用：B"]`, a ref part right after its image;
 * - the Claude, Kimi / Gemini and DSH adapters join all text parts with "\n" and put the images after:
 *   `[text "你的话\n附件引用：A\n附件引用：B", image, image]` — whole 附件引用 lines inside a text, paired by order.
 * - a Claude steer (owner 2026-12-05: 「附件引用」 showed under a mid-turn image): each image is cutex's path-text line in the
 *   text, `[Image supplied as a file path …]` then `附件引用：A` — whole lines, no image parts (`refs` stays empty).
 * Lines are stripped only in a message with images — image parts or path-text image lines — (or `known` refs: the
 * structured field's, then only those refs), so the owner's own literal text in a message without images stays. A text
 * part left empty goes.
 */
export function ownerContentRefs<T extends { type: string; text?: unknown }>(content: readonly T[], known?: ReadonlySet<string>): { content: T[]; refs: (string | null)[] } {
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
  if (!refs.length && !known?.size && !hasPathImage(out)) return { content: out, refs };
  // Joined shape: whole ref lines anywhere in a text part, in input order.
  const lines: string[] = [];
  const kept = out.flatMap((part): T[] => {
    if (part.type !== "text" || typeof part.text !== "string" || !(part.text.includes("附件引用：") || part.text.includes("[image_reference] Attachment: "))) return [part];
    let hit = false;
    const rest = part.text.split("\n").filter((line) => {
      const m = OWNER_REF_TEXT.exec(line.trim());
      if (!m || (known?.size && !known.has(m[1]!))) return true;
      lines.push(m[1]!);
      hit = true;
      return false;
    });
    if (!hit) return [part];
    const text = rest.join("\n").replace(/^(?:[ \t]*\n)+/, "").replace(/(?:\n[ \t]*)+$/, "");
    return text.trim() ? [{ ...part, text }] : [];
  });
  if (!lines.length) return { content: out, refs };
  // The unpaired images take the lines in order (a line already paired by adjacency is not counted twice).
  const taken = new Set(refs.filter((r): r is string => !!r));
  const queue = lines.filter((r) => !taken.has(r));
  return { content: kept, refs: refs.map((r) => r ?? queue.shift() ?? null) };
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

// The English `[image_unavailable reason=<code>] Attachment: <ref>` (contract batch 2) as well as the Chinese line.
const UNSUPPORTED_LINE = /^(?:附件：(cutex:attachment\/[0-9A-Za-z-]{1,64})（([^）]*)）|\[image_unavailable reason=([a-z_-]+)\] Attachment: (cutex:attachment\/[0-9A-Za-z-]{1,64}))\s*$/;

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
    if (m) unsupported.add((m[1] ?? m[4])!);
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
  const list = readAttachmentRefs(structured);
  const parsed = ownerContentRefs(content, list.length ? new Set(list.map((r) => r.ref)) : undefined);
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
