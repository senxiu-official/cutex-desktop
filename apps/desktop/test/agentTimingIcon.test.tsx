// The corner badge of a settings timing marker (components/settings/AgentTimingIcon). 仅新建时 has a plus of its own:
// it used the restart arrow of 下次启动生效, so the two looked the same until hovered (Director 2026-12-31).
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ICONS } from "@cutex-desktop/ui-icons";
import { expect, it } from "vitest";
import { AgentTimingIcon } from "../src/renderer/src/components/settings/AgentTimingIcon";
import type { SettingsAgents } from "../src/renderer/src/lib/settingsNav";

/** The drawn paths of the marker's badge (its last svg). */
const badge = (timing: SettingsAgents) => renderToStaticMarkup(h(AgentTimingIcon, { timing })).split("<svg").at(-1)!.replace(/^[^>]*>/, "").split("</svg>")[0];
const glyph = (icon: (typeof ICONS)[keyof typeof ICONS]) => renderToStaticMarkup(h(icon, {})).replace(/^<svg[^>]*>/, "").split("</svg>")[0];

it("仅新建时 wears a plus; every timing that waits for a restart keeps the restart arrow", () => {
  expect(badge("newAgents")).toBe(glyph(ICONS.add));
  for (const timing of ["next", "offNowOnNext", "hostNowRuntimeNext", "hostRestart", "hostRestartRuntimeNext"] as const) expect(badge(timing), timing).toBe(glyph(ICONS.retry));
  expect(new Set(["newAgents", "next", "now", "access"].map((timing) => badge(timing as SettingsAgents))).size).toBe(4);
});
