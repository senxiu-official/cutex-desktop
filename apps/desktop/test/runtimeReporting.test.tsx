import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ReportingStatus } from "../src/renderer/src/modules/runtimes/ReportingStatus";
import { adaptRuntimes } from "../src/shared/runtimes";

vi.mock("../src/renderer/src/i18n", async () => {
  const { zhCN } = await import("../src/renderer/src/modules/runtimes/i18n");
  return { useI18n: () => ({ t: (key: keyof typeof zhCN) => zhCN[key] }) };
});
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  InfoTip: ({ children }: { children: string }) => <small>{children}</small>,
}));

it("discloses reporting coverage independently of the vendor and the version label", () => {
  const policy = adaptRuntimes({ managedTelemetry: {
    native: "off", claude: "unknown", antigravity: "unknown", kimi: "unknown", dsh: "unknown",
  } })!.managedTelemetry!;
  const render = (id: keyof typeof policy) => renderToStaticMarkup(<ReportingStatus status={policy[id]} />);
  expect(render("native")).toContain("已关闭");
  expect(render("native")).toContain("模型请求仍会联网");
  for (const id of ["claude", "antigravity", "kimi", "dsh"] as const) {
    expect(render(id)).toContain("未能验证");
    expect(render(id)).toContain("可用的关闭选项");
  }
  expect(renderToStaticMarkup(<ReportingStatus status="checking" />)).toBe("正在检查…");
  const legacy = renderToStaticMarkup(<ReportingStatus status={undefined} />);
  expect(legacy).toContain("未能验证");
  expect(legacy).not.toContain("已关闭");
});
