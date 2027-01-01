import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { helloGuard } from "../src/main/browser/passwords/guards";
import { helloUnwrap, Win32Error } from "../src/main/browser/passwords/win32";

vi.mock("../src/main/browser/passwords/win32", async importOriginal => ({
  ...await importOriginal<typeof import("../src/main/browser/passwords/win32")>(),
  helloKeyExists: vi.fn(async () => true),
  helloKeyPublic: vi.fn(async () => Buffer.from("fake-public-key")),
  helloUnwrap: vi.fn(),
}));

it("records a rejected parent-window property and preserves the failing Hello operation and native status", async () => {
  vi.mocked(helloUnwrap).mockImplementationOnce(async (_name, _wrapped, _hwnd, _message, onFailure) => {
    onFailure?.(new Win32Error("NCryptSetProperty.HWND", 0x80090026 | 0));
    throw new Win32Error("NCryptDecrypt", 0x80090027 | 0);
  });
  const onFailure = vi.fn();
  const guard = helloGuard(() => "en", null, onFailure);
  const guardId = createHash("sha256").update("fake-public-key").digest("hex").slice(0, 32);
  await expect(guard.unwrap(Buffer.from("fake-wrapped-key"), guardId, "fill", null)).rejects.toMatchObject({
    code: "auth_unavailable",
    message: "auth_unavailable [NCryptDecrypt: 0x80090027]",
  });
  expect(onFailure.mock.calls).toEqual([
    ["NCryptSetProperty.HWND", "0x80090026"], ["NCryptDecrypt", "0x80090027"],
  ]);
});
