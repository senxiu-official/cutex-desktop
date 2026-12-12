// One-line previews read references as names / words (owner 2026-12-05: 「接下来」 showed
// `我同步启动了 [@sample-vice](cutex:agent/cutex.12345678-…` raw). What is sent is unchanged; these are display only.
import { describe, expect, it } from "vitest";
import { previewRefs, previewRefsIn } from "../src/renderer/src/lib/previewRefs";
import { rowText } from "../src/renderer/src/lib/queueRow";
import { noteFirstLine } from "../src/renderer/src/lib/ownerNotify";
import { nextPreview } from "../src/renderer/src/lib/activity";

const ID = "cutex.12345678-1234-7234-8234-123456789abc";
const words = { word: (k: string) => ({ attachment: "附件", artifact: "成果" } as Record<string, string>)[k] };

describe("previewRefs", () => {
  it("an agent mention reads @name: the shown name when known, else the one written", () => {
    const text = `我同步启动了 [@sample-vice](cutex:agent/${ID})，等它回复。`;
    expect(previewRefs(text)).toBe("我同步启动了 @sample-vice，等它回复。");
    expect(previewRefs(text, { shown: (id) => (id === ID ? "BA Vice" : null) })).toBe("我同步启动了 @BA Vice，等它回复。");
    expect(previewRefs(`[@kai@remote](cutex:agent/${ID}@remote) 看一下`)).toBe("@kai@remote 看一下");
  });

  it("a link cut off by a shortened preview keeps its label", () => {
    expect(previewRefs(`我同步启动了 [@sample-vice](cutex:agent/cutex.12345678-e767-7633-8e91-66a258`)).toBe("我同步启动了 @sample-vice…");
  });

  it("profile and project references read as their names", () => {
    expect(previewRefs(`用 [profile: "sol", name: "Sol 高"] 跑`)).toBe("用 @Sol 高 跑");
    expect(previewRefs(`用 [profile: "sol"] 跑`)).toBe("用 @sol 跑");
    expect(previewRefs(`交给 [project: "desktop", name: "cutex-desktop", director: "Eva"]`)).toBe("交给 cutex-desktop");
  });

  it("cutex: links read as their label; bare references as a compact word", () => {
    expect(previewRefs("见 [regression.md v4](cutex:artifact/af-12ab@4) 第二节", words)).toBe("见 regression.md v4 第二节");
    expect(previewRefs("![](cutex:artifact/af-12ab@4)", words)).toBe("[成果]");
    expect(previewRefs("附件：cutex:attachment/0bdb794d-7582-4b7a-ad0b-cab077148829（此模型无法看图）", words)).toBe("附件：[附件]（此模型无法看图）");
    expect(previewRefs("cutex:service/web-ui 起来了")).toBe("[service] 起来了");
  });

  it("leaves other text and ordinary links as written", () => {
    expect(previewRefs("看 [文档](https://example.com) 和 a[1]")).toBe("看 [文档](https://example.com) 和 a[1]");
    expect(previewRefs("plain text")).toBe("plain text");
    expect(previewRefs("\\[@x](cutex:agent/abc)")).not.toContain("cutex:agent");
  });

  it("previewRefsIn takes the app's words", () => {
    expect(previewRefsIn("cutex:attachment/abc", (kind) => `<${kind}>`)).toBe("[<attachment>]");
  });

  it("a row never cuts through markup: the reference is plain before the row collapses it", () => {
    expect(rowText(previewRefs(`↵ 我同步启动了\n[@sample-vice](cutex:agent/${ID})`))).toBe("我同步启动了 @sample-vice");
  });
});

describe("other one-line previews", () => {
  it("a notice's first line", () => {
    expect(noteFirstLine(`请看 [@kai](cutex:agent/${ID}) 的 [profile: "sol"] 结果`)).toBe("请看 @kai 的 @sol 结果");
  });

  it("the sidebar's last message: the owner's message with a mention", () => {
    const envelope = { cutexSessionId: "a", receivedAt: "2026-12-05T00:00:00Z", native: { kind: "notification", message: { method: "item/started", params: { item: { type: "userMessage", id: "u1", content: [{ type: "text", text: `交给 [@kai](cutex:agent/${ID}) 处理` }] } } } } } as never;
    expect(nextPreview(undefined, envelope)?.text).toBe("交给 @kai 处理");
  });
});
