// Pasted / dropped images → data: URLs within the size cap (downscaled when too large). Browser-only.
import { MAX_IMAGE_BYTES } from "../../../shared/ipc";
import { dataUrlBytes } from "../../../shared/input";
import { blobToDataUrl, fitImage } from "./imageFit";

const MAX_DIM = 2048;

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
