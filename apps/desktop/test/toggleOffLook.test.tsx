// @vitest-environment jsdom
// Director 2026-12-23: a switch that is off reads on a dark card even when disabled / carrying a reason (its outline is
// the subtle text colour, full strength while disabled so it survives the half opacity), and both sizes draw the same
// muted knob while off (docs/ui/popover-style.md: no white dot).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

import { Toggle } from "../src/renderer/src/components/settings/Form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(props: Parameters<typeof Toggle>[0]) {
  const div = document.createElement("div");
  document.body.append(div);
  const root = createRoot(div);
  act(() => root.render(h(Toggle, props)));
  const button = div.querySelector<HTMLButtonElement>("[role=switch]")!;
  const knob = button.querySelector("span")!;
  return { button, knob, done: () => { act(() => root.unmount()); div.remove(); } };
}

describe("Toggle while off", () => {
  it("the outline is the subtle colour, stronger while disabled or with a reason", () => {
    for (const extra of [{}, { disabled: true }, { reason: "先选择项目" }]) {
      const { button, done } = render({ checked: false, onChange: () => {}, ...extra });
      expect(button.className).toContain("ring-subtle/50");
      expect(button.className).toContain("disabled:ring-subtle");
      expect(button.className).toContain("aria-disabled:ring-subtle");
      expect(button.className).not.toContain("ring-border");
      done();
    }
  });

  it("both sizes draw the same muted knob; on keeps the accent", () => {
    const knobs = (["md", "sm"] as const).map((size) => {
      const { knob, done } = render({ checked: false, onChange: () => {}, size });
      const cls = knob.className;
      done();
      return cls;
    });
    for (const cls of knobs) {
      expect(cls).toContain("bg-subtle");
      expect(cls).not.toContain("bg-white");
    }
    const on = render({ checked: true, onChange: () => {} });
    expect(on.button.className).toContain("bg-accent");
    expect(on.knob.className).toContain("bg-on-accent");
    on.done();
  });
});
