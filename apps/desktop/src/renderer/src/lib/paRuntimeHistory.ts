import { paDirectorRuntimeHistory } from "./paDirectorRuntimeHistory";
import { paMemberRuntimeHistory } from "./paMemberRuntimeHistory";
import type { PaRuntimeResult, RuntimeItem } from "./paRuntimeResult";

export function paRuntimeHistory(item: RuntimeItem): PaRuntimeResult | null {
  return paMemberRuntimeHistory(item) ?? paDirectorRuntimeHistory(item);
}
