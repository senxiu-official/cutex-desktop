import { expect, it, vi } from "vitest";
import { showFolderResult } from "../src/renderer/src/lib/openFolder";
import { showShelfToast } from "../src/renderer/src/lib/shelves";

vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string) => key }));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ notify }) } }));

it("shows a single window notice without a Composer and never mirrors it into chat", async () => {
  showFolderResult(undefined);
  showFolderResult(Promise.resolve());
  await Promise.resolve();
  expect(showShelfToast).not.toHaveBeenCalled();
  showFolderResult(Promise.reject(new Error("failed to open /private/path")));
  await Promise.resolve();
  expect(showShelfToast).toHaveBeenCalledExactlyOnceWith("folder.openFailed");
  expect(notify).not.toHaveBeenCalled();
});
