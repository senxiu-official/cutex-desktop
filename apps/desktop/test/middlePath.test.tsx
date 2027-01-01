// @vitest-environment jsdom
// Settings paths on one line, cut in the middle (owner 2026-12-06): the drive and the last folder stay, the full path on
// hover and in the copied text. lib/pathSplit, components/MiddlePath.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { splitLastSegment } from "../src/renderer/src/lib/pathSplit";
import { MiddlePath } from "../src/renderer/src/components/MiddlePath";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WIN = "C:\\Users\\sam\\.cutex-project-workspaces";

describe("splitLastSegment", () => {
  it("Windows, POSIX, roots and a bare name", () => {
    expect(splitLastSegment(WIN)).toEqual(["C:\\Users\\sam\\", ".cutex-project-workspaces"]);
    expect(splitLastSegment("/home/jy/.cutex-project-workspaces/")).toEqual(["/home/jy/", ".cutex-project-workspaces/"]);
    expect(splitLastSegment("C:\\")).toEqual(["", "C:\\"]);
    expect(splitLastSegment("/")).toEqual(["", "/"]);
    expect(splitLastSegment("workspaces")).toEqual(["", "workspaces"]);
  });
});

describe("MiddlePath", () => {
  it("one line, the last folder kept whole, the full path as tooltip and text", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(h(MiddlePath, { path: WIN })));
    const el = host.querySelector<HTMLElement>("[data-middle-path]")!;
    expect(el.title).toBe(WIN);
    expect(el.textContent).toBe(WIN);
    expect(el.className).toContain("whitespace-nowrap");
    const [head, tail] = [...el.children] as HTMLElement[];
    expect(head!.className).toContain("truncate");
    expect(tail!.textContent).toBe(".cutex-project-workspaces");
    expect(tail!.className).toContain("shrink-0");
    act(() => root.unmount());
    host.remove();
  });
});
