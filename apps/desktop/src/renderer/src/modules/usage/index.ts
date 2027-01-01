// 用量：额度、Token 账本（曲线 / 堆叠）和价目表（DESIGN §4.9）。
import { defineModule } from "../slots";
import { ICONS } from "@cutex-desktop/ui-icons";
import { lazyPage } from "../../lib/lazyPage";

// Loaded on first open (lib/lazyPage).
const UsagePage = lazyPage(() => import("./UsagePage").then((m) => m.UsagePage));

export default defineModule({
  id: "usage",
  titleKey: "usage.title",
  descriptionKey: "usage.description",
  contributes: {
    "settings.page": [{ id: "usage.settings", page: "usage", group: "data", order: 100, icon: ICONS.usage, titleKey: "usage.page", hintKey: "settings.pageHint.usage", source: "host", allHosts: { capability: "usage-ledger" }, Page: UsagePage, keywords: ["usage.quotas", "usage.ledger", "usage.prices", "usage.apiValue", "usage.cacheRate", "usage.map.title", "usage.map.add", "usage.sources.title", "usage.sources.hint"] }],
  },
});
