// 已安装的运行时 (cutex runtimes-view): native cute-codex releases and Claude runtimes on the
// connected host with the agents pinned to each, in Settings → 运行时. A cutex without the
// capability gets 「需要升级 cutex」 instead.
import { defineModule } from "../slots";
import { lazyPage } from "../../lib/lazyPage";

// Loaded on first open (lib/lazyPage).
const RuntimesSection = lazyPage(() => import("./RuntimesSection").then((m) => m.RuntimesSection));

export default defineModule({
  id: "runtimes",
  titleKey: "runtimes.title",
  descriptionKey: "runtimes.description",
  // Required (owner 2026-12-09: 「这个居然是可选的吗？」): the only place that shows which runtimes a host has and which
  // agents use each; turning it off left no way to see them.
  required: true,
  contributes: {
    "settings.section": [{ id: "runtimes.installed", page: "runtime", order: 200, titleKey: "runtimes.installed", keywords: ["runtimes.native", "runtimes.claude", "runtimes.card.telemetry"], Section: RuntimesSection }],
  },
});
