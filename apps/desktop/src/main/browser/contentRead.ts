import { createHash, randomUUID } from "node:crypto";
import type { ContentSource } from "@cutex-desktop/browser-cdp";
import { MAX_CONTENT_CHARS, ProtocolError, type BrowserContentQuery } from "@cutex-desktop/browser-protocol";
import { modelSnapshot, MODEL_SNAPSHOT_BYTES } from "./modelOutput";

type Position = { cursor: string; digest: string; offset: number; units: number };
const stale = () => new ProtocolError("stale_ref", "Read the current content from the beginning");
const hash = (data: string) => createHash("sha256").update(data).digest("hex");

// A Cutex service ticket can span inline elements or page boundaries. Ordinary
// localhost examples in documentation are inert text and must round-trip unchanged.
function checkAddress(text: string): void {
  let normalized = text.replace(/\\\//g, "/");
  for (let pass = 0; pass < 2; pass++)
    normalized = normalized.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  if (/__cutex|cutex_ticket|\.svc\.localhost/i.test(normalized))
    throw new ProtocolError("permission_denied", "Private service address in the selected content");
}

/** One instance per main-owned lease. No retained page data or query strings. */
export function createContentReader() {
  const positions = new Map<string, Position>();
  return async (guestId: string, generation: number, url: string, query: BrowserContentQuery,
    observe: () => Promise<ContentSource>, coverage: boolean) => {
    const { format, within, scope, heading, maxChars = MAX_CONTENT_CHARS, cursor } = query;
    const key = hash(JSON.stringify([guestId, generation, url, format, within, scope, heading, query.maxChars]));
    const prior = positions.get(key);
    if (cursor && prior?.cursor !== cursor) throw stale();
    // Claim the slot before yielding. Restore it only for a transient provider
    // failure, and only if a restart or eviction has not replaced the claim.
    const claim = cursor && prior ? { ...prior, cursor: "" } : undefined;
    if (claim) positions.set(key, claim);
    else positions.delete(key);
    let source: ContentSource;
    try { source = await observe(); }
    catch (error) {
      if (claim && prior && positions.get(key) === claim) {
        const code = (error as { code?: unknown })?.code;
        if (code === "busy" || code === "deadline_exceeded") positions.set(key, prior);
        else positions.delete(key);
      }
      throw error;
    }
    if (claim) {
      if (positions.get(key) !== claim) throw stale();
      positions.delete(key);
    }
    // DOM text can mutate without a document or scope change. Re-read and hash
    // every page until we have a mutation signal that covers style and layout too.
    const digest = createHash("sha256").update(JSON.stringify([source.pageGeneration, source.scopeId, source.embeddedFrames]))
      .update(source.text).digest("hex");
    if (cursor && prior?.digest !== digest) throw stale();
    checkAddress(source.text);
    const offset = cursor ? prior!.offset : 0, units = cursor ? prior!.units : 0;
    // Only split a bounded prefix into code points. In particular, never split a surrogate pair.
    const chars = Array.from(source.text.slice(units, units + maxChars * 2)).slice(0, maxChars);
    const nextCursor = randomUUID();
    const page = (length: number) => {
      const text = chars.slice(0, length).join("");
      const truncated = units + text.length < source.text.length;
      return { kind: "tab.snapshot" as const, pageGeneration: source.pageGeneration, snapshotId: source.snapshotId,
        url, nodes: [], truncated, content: { format, text, offset, ...(truncated && { nextCursor }) },
        ...(coverage && source.embeddedFrames && { coverage: { status: "partial", reason: "embedded_frames" } as const }) };
    };
    // The escaped MCP text wrapper has its own byte budget. Move the offset only by what actually fits.
    let length = chars.length, output = page(length);
    const fits = (value: typeof output) => Buffer.byteLength(JSON.stringify(JSON.stringify(value))) <= MODEL_SNAPSHOT_BYTES;
    if (!fits(output)) {
      let low = 0, high = length;
      while (low + 1 < high) {
        const mid = Math.floor((low + high) / 2);
        if (fits(page(mid))) low = mid;
        else high = mid;
      }
      if (!low) throw new ProtocolError("message_too_large", "No content fits the observation budget");
      length = low;
      output = page(length);
    }
    const result = modelSnapshot(output, url);
    if (result.truncated) {
      if (positions.size >= 8) positions.delete(positions.keys().next().value!);
      positions.set(key, { cursor: nextCursor, digest, offset: offset + length, units: units + output.content.text.length });
    }
    return result;
  };
}
