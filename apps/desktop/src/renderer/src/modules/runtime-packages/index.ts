// 升级 agent: runtime package upgrades (cutex runtime-package-upgrade); the controls are in the runtime cards.
import { RUNTIME_PACKAGES_FEATURE } from "../../lib/runtimePackages";
import { defineModule } from "../slots";


export default defineModule({
  id: "runtime-packages",
  titleKey: "runtime-packages.title",
  descriptionKey: "runtime-packages.description",
  requires: { capabilities: [RUNTIME_PACKAGES_FEATURE] },
  contributes: {
    // Its upgrade and 撤销 live in the Codex / Claude runtime cards (modules/runtimes, owner 2026-12-10); no section of its own.
  },
});
