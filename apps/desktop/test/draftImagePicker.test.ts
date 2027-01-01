// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { api } from "../src/renderer/src/bridge";
import { pickHostImagesForDraft, useImageDraftSignal } from "../src/renderer/src/lib/draftImagePicker";
import { fireHostReset, fireHostSwitch } from "../src/renderer/src/lib/hostSwitch";

const mocks = vi.hoisted(() => ({
  read: vi.fn(), release: vi.fn(), host: vi.fn(), pick: vi.fn(),
}));
vi.mock("../src/renderer/src/bridge", () => ({
  api: { pickImages: mocks.pick, readPickedImage: mocks.read },
  apiFor: mocks.host,
}));
vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string) => key }));
const tickets = ["a", "b", "c"];
beforeEach(() => {
  vi.clearAllMocks();
  mocks.host.mockReturnValue({ releasePickedImages: mocks.release });
  mocks.pick.mockResolvedValue(tickets.map(ticket => ({ name: ticket, ticket, path: ticket, preview: null, size: 1 })));
});

it.each([
  ["Error invoking remote method 'daemon:invoke': Error: image_selection_too_many", "composer.image.selectionLimit"],
  ["Error invoking remote method 'daemon:invoke': Error: cannot open /private/file", "image.actionFailed"],
])("sanitizes the picker failure %s once for every draft", async (message, expected) => {
  mocks.pick.mockRejectedValueOnce(new Error(message));
  await expect(pickHostImagesForDraft("old", api, new AbortController().signal)).rejects.toEqual(new Error(expected));
});

it.each(["focus", "reset", "fence"])("stops the batch once on a %s change and releases only on the original host", async reason => {
  mocks.read.mockImplementation(async () => {
    if (reason === "focus") fireHostSwitch();
    if (reason === "reset") fireHostReset("old");
    throw Error(reason === "fence" ? "host switched" : "image_unavailable");
  });
  await expect(pickHostImagesForDraft("old", api, new AbortController().signal)).rejects.toThrow("hostAction.cancelled");
  expect(mocks.read).toHaveBeenCalledOnce();
  expect(mocks.host).toHaveBeenCalledWith("old");
  expect(mocks.release).toHaveBeenCalledExactlyOnceWith(tickets);
});

it("merges unavailable tickets while retaining a readable file and ignoring other hosts' resets", async () => {
  mocks.read.mockImplementation(async (ticket: string) => {
    fireHostReset("other");
    if (ticket === "b") return new Uint8Array([42]);
    throw Error("image_unavailable");
  });
  const result = await pickHostImagesForDraft("old", api, new AbortController().signal);
  expect(result).toMatchObject([{ name: "a, c", error: "unreadable" }, { name: "b", preview: expect.stringMatching(/^data:/) }]);
  expect(mocks.release).toHaveBeenCalledExactlyOnceWith(["a", "c"]);
});

it("drops the page's pending selection on target change and on unmount", async () => {
  const root = createRoot(document.createElement("div"));
  let signal!: () => AbortSignal;
  function Page({ host }: { host: string }) {
    signal = useImageDraftSignal(host);
    return null;
  }
  act(() => root.render(createElement(Page, { host: "old" })));
  const first = signal();
  const pending = pickHostImagesForDraft("old", api, first);
  act(() => root.render(createElement(Page, { host: "new" })));
  expect(first.aborted).toBe(true);
  expect(await pending).toEqual([]);
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.release).toHaveBeenCalledExactlyOnceWith(tickets);
  const second = signal();
  expect(second.aborted).toBe(false);
  act(() => root.unmount());
  expect(second.aborted).toBe(true);
});
