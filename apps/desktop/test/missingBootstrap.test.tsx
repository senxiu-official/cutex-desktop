// @vitest-environment jsdom
// P2-3: bootstrap downloads leave the desktop. Simulate the browser's GET on loopback only.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BootstrapEntry } from "../src/renderer/src/modules/backend-upgrade/BootstrapEntry";
import { missingAssetServer } from "./missingAssetServer";

const ui = vi.hoisted(() => ({ release: null as string | null, openExternal: vi.fn() }));
vi.mock("../src/shared/hostUpgrade", async original => ({
  ...await original<typeof import("../src/shared/hostUpgrade")>(),
  get BOOTSTRAP_RELEASE() { return ui.release; },
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: ui.openExternal } }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/settingsNav", () => ({ settingsAnchorId: (id: string) => id }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostData: () => null }));
vi.mock("../src/renderer/src/modules/backend-upgrade/RunView", () => ({ CommandLine: ({ text }: { text: string }) => h("code", null, text) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({ Button: "button", Section: "section" }));

const releases = "https://github.com/senxiu-official/tethys-une-core/releases";
let net: Awaited<ReturnType<typeof missingAssetServer>>;
let host: HTMLElement;
let root: Root;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  net = await missingAssetServer();
  ui.release = null;
  ui.openExternal.mockReset().mockImplementation(async (url: string) => {
    const response = await net.transport(url, { headers: {}, signal: AbortSignal.timeout(5000) });
    response.cancel();
    // Only the browser sees the HTTP status. The bridge reports that the URL was opened.
  });
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  await net?.close();
});

async function clickMissing(selector: string, url: string) {
  const button = host.querySelector<HTMLButtonElement>(selector)!;
  const before = host.textContent;
  act(() => button.click());
  await ui.openExternal.mock.results.at(-1)!.value;
  expect(net.statuses.get(url)).toBe(404);
  expect(host.textContent).toBe(before);
}

it("opens only the Core releases page until a launcher release is pinned", async () => {
  act(() => root.render(h(BootstrapEntry, { hostId: "remote", kind: "unmanaged" })));
  expect(host.querySelector("[data-bootstrap-signature]")).toBeNull();
  expect(host.textContent).toContain("backend-upgrade.host.bootstrap.pendingRelease");
  await clickMissing('[data-bootstrap-download="linux"]', releases);
  expect(net.calls).toEqual([releases]);
});

it.each(["windows", "linux"])("keeps the pinned %s launcher and signature URLs on Core even after a browser 404", async platform => {
  ui.release = "0.3.0"; // synthetic signed-manifest release, not a production release pin
  act(() => root.render(h(BootstrapEntry, { hostId: "remote", kind: "unmanaged" })));
  const name = platform === "windows" ? "cutex-bootstrap-windows-x64.exe" : "cutex-bootstrap-linux-x64";
  const asset = `${releases}/download/cutex-0.3.0/${name}`;
  await clickMissing(`[data-bootstrap-download="${platform}"]`, asset);
  await clickMissing(`[data-bootstrap-signature="${platform}"]`, asset + ".minisig");
  expect(net.calls).toEqual([asset, asset + ".minisig"]);
  if (platform === "linux") expect(host.textContent).toContain(`curl -fLO ${asset} && curl -fLO ${asset}.minisig && minisign -V`);
});
