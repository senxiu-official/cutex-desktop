// @vitest-environment jsdom
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { cutex } from "../src/renderer/src/dev/timelineGallery/types";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import { ArtifactManagementToolRow } from "../src/renderer/src/modules/artifacts/ManagementToolRow";
import { TimelineViewContext, type TimelineView } from "../src/renderer/src/modules/timelineItemsView";

const fixture = vi.hoisted(() => ({ locale: "zh-CN" as "zh-CN" | "en" }));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (text: string) => text,
}));
vi.mock("../src/renderer/src/i18n", async (original) => {
  const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
  const { en } = await import("../src/renderer/src/i18n/en");
  return {
    ...(await original<object>()),
    useI18n: () => ({
      locale: fixture.locale,
      t: (key: keyof typeof zhCN, vars?: Record<string, string | number>) =>
        (fixture.locale === "en" ? en : zhCN)[key].replace(/\{(\w+)\}/g, (match, name: string) => String(vars?.[name] ?? match)),
    }),
  };
});

const view: TimelineView = { sessionId: "fixture-agent", hostId: "fixture", agent: CODEX_FEATURES, tools: [], received: [] };

it.each([
  ["zh-CN", "操作未完成", "操作未完成（archive.policy:v3）", "需要审批", "结果未知"],
  ["en", "Operation did not complete", "Operation did not complete (archive.policy:v3)", "Needs your approval", "Outcome unknown"],
] as const)("renders safe artifact failure summaries and statuses in %s", (locale, generic, withCode, approval, unknown) => {
  fixture.locale = locale;
  function render(code: string) {
    const item = cutex("fixture-call", "artifact_archive", { archived: true }, {
      ok: false, code, message: "private mock message", detail: "private mock detail",
    });
    return renderToStaticMarkup(h(TimelineViewContext.Provider, { value: view }, h(ArtifactManagementToolRow, { item })));
  }
  const valid = render("archive.policy:v3");
  expect(valid).toContain(withCode);
  const invalid = render("private/mock-code");
  expect(invalid).toContain(generic);
  expect(invalid).not.toContain("private/mock-code");
  const pending = render("approval_required");
  expect(pending).toContain(approval);
  expect(pending).not.toContain("approval_required");
  const uncertain = render("outcome_unknown");
  expect(uncertain).toContain(unknown);
  expect(uncertain).not.toContain("outcome_unknown");
  for (const markup of [valid, invalid, pending, uncertain]) {
    expect(markup).not.toMatch(/private mock (?:message|detail)|<button/);
  }
});
