// 开场 (timeline.intro, docs/desktop-modules.md §19.3): the session's opening above its first turn — the profile's
// greeting, text only (owner 2026-12-04). A custom greeting is per profile (lib/introAppearance, edited in 设置 →
// Profile → 外观); without one the provider's greeting pool (lib/providerGreetings) speaks.
import { createElement } from "react";
import { defineModule, type TimelineIntroProps } from "../slots";
import { Opening } from "./Opening";

/** The `intro.opening` render factory. Lives here (not in Opening.tsx) so the component file only
 *  exports components — the Fast Refresh rule; this file stays JSX-free via createElement. */
function openingRender(props: TimelineIntroProps) {
  return createElement(Opening, props);
}

export default defineModule({
  id: "intro",
  titleKey: "intro.moduleTitle",
  descriptionKey: "intro.moduleDescription",
  contributes: {
    "timeline.intro": [
      {
        id: "intro.opening",
        order: 100,
        render: openingRender,
      },
    ],
  },
});
