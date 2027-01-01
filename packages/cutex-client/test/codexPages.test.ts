import { describe, expect, it } from "vitest";
import {
  cleanCodexPageTitle, codexPageIds, codexPageLinkTitles, codexPageOfLine, codexPageTitlesFromToolResult, codexPageUrl,
  isCodexPagesTool, officialCodexPageUrl, splitCodexPages, withoutPartialCodexPage,
} from "../src/codexPages";

const ID = "page_6a1f0c2e9b";
const LINE = `::page-preview{page_id="${ID}"}`;

describe("Codex page marker lines", () => {
  it("only an exact marker line is a page", () => {
    expect(codexPageOfLine(LINE)).toBe(ID);
    expect(codexPageOfLine(`  ${LINE}\t`)).toBe(ID);
    expect(codexPageOfLine(`see ${LINE}`)).toBeNull();
    expect(codexPageOfLine(`${LINE} more`)).toBeNull();
    expect(codexPageOfLine(`::page-preview{page_id='${ID}'}`)).toBeNull();
    expect(codexPageOfLine(`::page-preview{page_id="${ID}" title="x"}`)).toBeNull();
    expect(codexPageOfLine(`::page-preview{page_id="doc_1"}`)).toBeNull();
    expect(codexPageOfLine(`::page-preview{page_id="page_a/../b"}`)).toBeNull();
    expect(codexPageOfLine(`::site-preview{site_id="site_1"}`)).toBeNull();
  });

  it("splits a reply at marker lines outside code fences and joins back to the same text", () => {
    const text = `Done.\n\n${LINE}\n\n\`\`\`md\n${LINE}\n\`\`\`\n~~~\n${LINE}\n~~~\n::site-preview{site_id="s"}\n${LINE.replace(ID, "page_two")}`;
    const parts = splitCodexPages(text);
    expect(parts.filter((p) => p.kind === "page").map((p) => (p as { pageId: string }).pageId)).toEqual([ID, "page_two"]);
    expect(parts.map((p) => (p.kind === "page" ? p.raw : p.text)).join("")).toBe(text);
    expect(codexPageIds(`${LINE}\n${LINE}`)).toEqual([ID]);
  });

  it("a fence closer must match the opener", () => {
    const text = "````\n```\n" + LINE + "\n````\n" + LINE;
    expect(codexPageIds(text)).toEqual([ID]);
    expect(splitCodexPages(text).filter((p) => p.kind === "page")).toHaveLength(1);
  });

  it("hides a half-written marker at the end of a streaming reply, nothing else", () => {
    expect(withoutPartialCodexPage("Done.\n::page-pre")).toBe("Done.\n");
    expect(withoutPartialCodexPage(`Done.\n::page-preview{page_id="page_ab`)).toBe("Done.\n");
    expect(withoutPartialCodexPage(`Done.\n::page-preview{page_id="page_ab"`)).toBe("Done.\n");
    expect(withoutPartialCodexPage(`Done.\n${LINE}`)).toBe(`Done.\n${LINE}`);
    expect(withoutPartialCodexPage("Done.\n::site-pre")).toBe("Done.\n::site-pre");
    expect(withoutPartialCodexPage("Done.\n:")).toBe("Done.\n:");
    expect(withoutPartialCodexPage("a ::page")).toBe("a ::page");
  });
});

describe("Codex page addresses", () => {
  it("is always the official chatgpt.com address", () => {
    expect(codexPageUrl(ID)).toBe(`https://chatgpt.com/space/${ID}`);
    for (const ok of [`https://chatgpt.com/space/${ID}`, `https://ChatGPT.com/space/${ID}/`, `https://chatgpt.com/space/${ID}?ref=codex#top`])
      expect(officialCodexPageUrl(ok, ID)).toBe(`https://chatgpt.com/space/${ID}`);
    for (const bad of [
      `http://chatgpt.com/space/${ID}`, `https://chatgpt.com.evil.test/space/${ID}`, `https://evil.test/space/${ID}`,
      `https://chatgpt.com@evil.test/space/${ID}`, `https://user:pw@chatgpt.com/space/${ID}`, `https://chatgpt.com:8443/space/${ID}`,
      `https://chat.openai.com/space/${ID}`, `https://chatgpt.com/space/page_other`, `https://chatgpt.com/s/${ID}`, `https://xn--chtgpt-9ua.com/space/${ID}`, "not a url",
    ]) expect(officialCodexPageUrl(bad, ID)).toBeNull();
  });
});

describe("Codex page titles", () => {
  it("takes titles from the reply's own official links only", () => {
    const text = [
      `I wrote [**Trip plan** 2027](https://chatgpt.com/space/${ID}).`,
      `[Fake](https://chatgpt.com.evil.test/space/page_fake) [Other host](https://evil.test/space/page_x)`,
      `[Second](<https://chatgpt.com/space/page_two> "t") [Later title](https://chatgpt.com/space/${ID})`,
    ].join("\n");
    const titles = codexPageLinkTitles(text);
    expect([...titles]).toEqual([[ID, "Trip plan 2027"], ["page_two", "Second"]]);
  });

  it("cleans a title to one plain line of at most 200 characters", () => {
    expect(cleanCodexPageTitle("  A\n\tB‮ C ")).toBe("A B C");
    expect(cleanCodexPageTitle("   ")).toBeNull();
    expect(cleanCodexPageTitle(42)).toBeNull();
    const long = cleanCodexPageTitle("长".repeat(300))!;
    expect([...long]).toHaveLength(200);
    expect(long.endsWith("…")).toBe(true);
  });

  it("reads titles (only) from a chatgpt_space tool result, structured or JSON text", () => {
    const structured = { structuredContent: { metadata: { page_id: ID, title: "Trip plan", preview: "secret summary", url: `https://chatgpt.com/space/${ID}` }, content: { blocks: [{ markdown: "body" }] } }, content: [], _meta: null };
    expect([...codexPageTitlesFromToolResult(structured)]).toEqual([[ID, "Trip plan"]]);
    const text = { structuredContent: null, content: [{ type: "text", text: JSON.stringify({ pages: [{ page_id: "page_a", title: "A" }, { page_id: "bad id", title: "B" }, { page_id: "page_c" }] }) }, { type: "text", text: "not json" }], _meta: null };
    expect([...codexPageTitlesFromToolResult(text)]).toEqual([["page_a", "A"]]);
    expect(codexPageTitlesFromToolResult(null).size).toBe(0);
  });

  it("recognises the Pages tools however server and tool are split", () => {
    expect(isCodexPagesTool("codex_apps", "chatgpt_space.read_page")).toBe(true);
    expect(isCodexPagesTool("codex_apps", "chatgpt_space_create_page")).toBe(true);
    expect(isCodexPagesTool("codex_apps.chatgpt_space", "read_page")).toBe(true);
    expect(isCodexPagesTool("cutex", "send_message")).toBe(false);
    expect(isCodexPagesTool("codex_apps", "my_chatgpt_spaces")).toBe(false);
  });
});
