import type { BrowserNativeDesk, BrowserNativeRect } from "../../../shared/browserNativeTabs";

type ReadRegion = () => BrowserNativeRect | null;
const documents = new WeakMap<Document, { desk: BrowserNativeDesk; cards: Set<ReadRegion> }>();

export const NATIVE_LAYER_PENDING = "data-native-layer-pending";

/** The browser module supplies geometry. The shell only asks whether a proposed overlay crosses a live page. */
export function registerNativeOverlayRegions(doc: Document, desk: BrowserNativeDesk, cards: Set<ReadRegion>): () => void {
  const state = { desk, cards };
  documents.set(doc, state);
  return () => { if (documents.get(doc) === state) documents.delete(doc); };
}

export function nativePageIntersects(doc: Document, bounds: BrowserNativeRect): boolean {
  const state = documents.get(doc);
  if (!state || bounds.width <= 0 || bounds.height <= 0) return false;
  for (const card of state.cards) {
    const clip = card();
    if (clip && clip.x < bounds.x + bounds.width && bounds.x < clip.x + clip.width
      && clip.y < bounds.y + bounds.height && bounds.y < clip.y + clip.height) return true;
  }
  return false;
}

export function nativeOverlayDesk(doc: Document): BrowserNativeDesk {
  return documents.get(doc)?.desk ?? null;
}
