// @vitest-environment jsdom
// The file view on a path that is not there (owner report 2026-11-10): plain words, not the host's
// `path_not_found: the path does not exist`. Directory and permission refusals are separate.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const shell = vi.hoisted(() => ({ filePathInfo: vi.fn(async () => ({ canOpen: true })), filePath: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: () => () => {}, shell }, api: {}, onEvent: () => () => {} }));
const { FileView } = await import("../src/renderer/src/modules/workspace/FileView");
const { useApp } = await import("../src/renderer/src/store");
const { I18nProvider } = await import("../src/renderer/src/i18n");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let failure = new Error("path_not_found: the path does not exist");
const api = { hostFile: async () => { throw failure; }, fsFile: async () => { throw failure; } } as never;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  useApp.setState({ hosts: null, features: new Set() });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const render = (props: Record<string, unknown>) => act(async () => root.render(h(I18nProvider, null, h(FileView, { api, hostId: "local", scope: null, path: "C:/Users/me/.cutex/tool-results/a.png", host: true, ...props } as never))));

describe("FileView window navigation", () => {
  it.each([false, true])("uses byte offsets in UTF-8 and holds one revision (host %s)", async (outside) => {
    useApp.setState({ features: new Set(["fs-file-window"]) });
    const positions: number[] = [];
    let revision = "one";
    const windowAt = async (offset: number) => {
      positions.push(offset);
      return { path: "file.txt", offset, revision, size: 8, modifiedAt: "now", mime: "text/plain", encoding: "utf8", content: offset === 0 ? "甲乙" : "OK", truncated: offset === 0 };
    };
    const hostFile = vi.fn((_path, _max, offset) => windowAt(offset));
    const fsFile = vi.fn((_scope, _path, _max, offset) => windowAt(offset));
    await render({ api: { hostFile, fsFile }, host: outside, scope: outside ? null : { kind: "session", id: "s" }, path: outside ? "/other/file.txt" : "file.txt" });
    const flip = () => act(async () => host.querySelector<HTMLButtonElement>("[data-file-window] button")!.click());
    expect(positions).toEqual([0]);
    expect(host.textContent).toContain("甲乙");
    await flip();
    expect(host.textContent).toContain("OK");
    expect(host.textContent).not.toContain("甲乙");
    await flip();
    expect(host.textContent).toContain("甲乙");
    revision = "two";
    await flip();
    expect(host.querySelector("[data-file-error]")).not.toBeNull();
    expect(host.textContent).not.toContain("OK");
    expect(positions).toEqual([0, 6, 0, 6]);
    expect(outside ? fsFile : hostFile).not.toHaveBeenCalled();
    await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
    expect(host.textContent).toContain("甲乙");
  });

  it("opens a local binary with its system app only on explicit selection", async () => {
    useApp.setState({ hosts: { active: "local", hosts: [{ id: "local", kind: "local" }] } } as never);
    const path = "C:/output/dump.bin";
    const hostFile = async () => ({ path, size: 2, mime: "application/octet-stream", encoding: "base64", content: "AAE=", truncated: false });
    await render({ api: { hostFile }, path });
    expect(shell.filePathInfo).toHaveBeenCalledWith("local", path);
    expect(shell.filePath).not.toHaveBeenCalled();
    await act(async () => host.querySelector<HTMLButtonElement>("[data-file-system-open]")!.click());
    expect(shell.filePath).toHaveBeenCalledWith("local", path, "open");
    await render({ api: { hostFile }, hostId: "remote", path: "/remote/dump.bin" });
    expect(host.querySelector("[data-file-system-open]")).toBeNull();
    expect(host.querySelector("[data-file-reveal]")).toBeNull();
  });

  it("does not keep requesting the first chunk on a legacy host", async () => {
    const hostFile = vi.fn(async () => ({ path: "/old.txt", size: 999, modifiedAt: "", mime: "text/plain", encoding: "utf8", content: "start", truncated: true }));
    await render({ api: { hostFile }, path: "/old.txt" });
    expect(host.textContent).toContain("start");
    expect(host.querySelector("[data-file-window]")).toBeNull();
    expect(hostFile.mock.calls).toEqual([["/old.txt", undefined]]);
  });
});

describe("FileView: a file that is not there", () => {
  it("says so in plain words, for a host path and a workspace path", async () => {
    failure = new Error("path_not_found: the path does not exist");
    await render({});
    await act(async () => {});
    const shown = host.querySelector("[data-file-error]");
    expect(shown?.getAttribute("data-file-error")).toBe("missing");
    expect(shown?.textContent).not.toMatch(/path_not_found/);
    expect(shown?.textContent?.length).toBeGreaterThan(0);

    await render({ host: false, scope: { kind: "agent", id: "a" }, path: "src/gone.ts" });
    await act(async () => {});
    expect(host.querySelector("[data-file-error]")?.getAttribute("data-file-error")).toBe("missing");
  });

  it("distinguishes a directory from a missing file without browsing a host folder", async () => {
    failure = new Error("not_a_file: path is not a regular file");
    const onFolder = vi.fn();
    await render({ path: "/outside/folder", onFolder });
    expect(host.textContent).toMatch(/directory|目录/);
    expect(onFolder).not.toHaveBeenCalled();
  });

  it("explains a permission refusal without the raw backend text", async () => {
    failure = new Error("permission_denied: no access");
    await render({ path: "C:/Users/me/secret.txt" });
    await act(async () => {});
    expect(host.textContent).toMatch(/permission|权限/);
    expect(host.textContent).not.toContain("permission_denied: no access");
    expect(host.querySelector('[data-file-error="missing"]')).toBeNull();
  });
});
