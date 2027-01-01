import { createHash } from "node:crypto";

/** Bind downloads to their exact source without writing URLs or query strings into paths or metadata. */
export function feedCacheKey(url: string): string {
  return createHash("sha256").update(url).digest("hex");
}
