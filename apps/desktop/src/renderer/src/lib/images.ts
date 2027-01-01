// Pasted / dropped images → data: URLs within the size cap (downscaled when too large). Browser-only.
import { MAX_IMAGE_BYTES, type DaemonApi, type PickedImage } from "../../../shared/ipc";
import { dataUrlBytes } from "../../../shared/input";
import { blobToDataUrl, fitImage } from "./imageFit";

const MAX_DIM = 2048;

type Picker = Pick<DaemonApi, "pickImages" | "readPickedImage" | "releasePickedImages">;

export function imageHostChanged(error: unknown): boolean {
  return error instanceof Error && /(?:^|: )host (?:switched|binding unavailable or changed)$/.test(error.message);
}

export async function pickImagesForDraft(api: Picker, maxBytes = MAX_IMAGE_BYTES, signal?: AbortSignal): Promise<PickedImage[]> {
  if (signal?.aborted) return [];
  const selection = await api.pickImages(maxBytes);
  const remaining = new Set(selection.flatMap(p => p.ticket ? [p.ticket] : []));
  const release = () => {
    if (!remaining.size) return;
    const tickets = [...remaining];
    remaining.clear();
    // A disconnected bridge also drops its handles in main, with idle expiry as a fallback.
    void api.releasePickedImages(tickets).catch(() => {});
  };
  signal?.addEventListener("abort", release, { once: true });
  try {
    return await readSelection(api, selection, remaining, maxBytes, signal);
  } finally {
    signal?.removeEventListener("abort", release);
    release();
  }
}

/** Fetch only files selected by main, one at a time. Raw bytes cross IPC in bounded
 * chunks. The original resolution remains available to edit/undo for path images. */
async function readSelection(api: Picker, selection: PickedImage[], remaining: Set<string>, maxBytes: number, signal?: AbortSignal): Promise<PickedImage[]> {
  const out: PickedImage[] = [];
  let unavailable: PickedImage | undefined;
  for (const { ticket, mime, ...picked } of selection) {
    if (signal?.aborted) return [];
    if (picked.error || !ticket) {
      out.push(picked);
      continue;
    }
    try {
      const parts: Uint8Array<ArrayBuffer>[] = [];
      let received = 0;
      while (received < picked.size) {
        const chunk = await api.readPickedImage(ticket);
        if (signal?.aborted) return [];
        if (!chunk.length || received + chunk.length > picked.size) throw Error("image_unavailable");
        parts.push(chunk);
        received += chunk.length;
      }
      remaining.delete(ticket); // main closed the file on the last chunk
      const source = new Blob(parts, { type: mime });
      const blob = picked.shrunk
        ? (await fitImage(source, { maxEdge: MAX_DIM, maxBytes: Math.min(MAX_IMAGE_BYTES, maxBytes), types: ["image/jpeg", "image/png"], keepOriginal: false })).blob
        : source;
      if (signal?.aborted) return [];
      out.push({ ...picked, size: blob.size, preview: await blobToDataUrl(blob) });
    } catch (error) {
      if (signal?.aborted) return [];
      if (imageHostChanged(error)) throw error;
      // A connection can clear every ticket before its reset reaches the UI.
      // Keep trying other files (a single one may simply have been truncated).
      const failure = { ...picked, preview: null, error: "unreadable" };
      if (error instanceof Error && /(?:^|: )image_unavailable$/.test(error.message)) {
        if (unavailable) { unavailable.name += ", " + picked.name; continue; }
        unavailable = failure;
      }
      out.push(failure);
    }
  }
  return signal?.aborted ? [] : out;
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

/** Shrunk by the shared fitter (lib/imageFit.ts): longest side ≤ MAX_DIM, transparency kept, quality then size down. */
async function downscale(file: Blob, maxBytes: number): Promise<string | null> {
  const fitted = await fitImage(file, { maxEdge: MAX_DIM, maxBytes, keepOriginal: false });
  return blobToDataUrl(fitted.blob);
}

const SENDABLE = /^data:image\/(png|jpeg|gif|webp|bmp);base64,/;

/** null = could not be made to fit / not an image. `maxBytes`: the agent's limit (Claude 5 MB). */
export async function imageFileToDataUrl(file: Blob, maxBytes = MAX_IMAGE_BYTES): Promise<string | null> {
  if (!file.type.startsWith("image/")) return null;
  const limit = Math.min(maxBytes, MAX_IMAGE_BYTES);
  if (file.size <= limit) {
    const url = await readAsDataUrl(file);
    if (SENDABLE.test(url) && dataUrlBytes(url) <= limit) return url;
  }
  try {
    return await downscale(file, limit);
  } catch {
    return null;
  }
}
