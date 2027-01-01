// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useAppearanceSelection } from "../src/renderer/src/lib/useAppearanceSelection";

const ensureAppearance = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { shell: { ensureAppearance } } }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

it("commits only a verified current pick and never overwrites a later reset or closed picker", async () => {
  const root = createRoot(document.createElement("div"));
  let selection: ReturnType<typeof useAppearanceSelection>;
  function Picker() {
    selection = useAppearanceSelection();
    return null;
  }
  const previous = vi.fn();
  const selected = vi.fn();
  act(() => root.render(createElement(Picker)));
  expect(ensureAppearance).not.toHaveBeenCalled();
  ensureAppearance.mockRejectedValueOnce(Error("offline"));
  await act(async () => selection.choose("ink", selected));
  expect(selection!.status).toBe("appearance.assetFailed");
  expect(selected).not.toHaveBeenCalled();
  let finish!: () => void;
  ensureAppearance.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  act(() => selection.choose("ink", selected));
  expect(selection!.status).toBe("appearance.assetLoading");
  act(() => selection.choose(null, previous));
  await act(async () => finish());
  expect(previous).toHaveBeenCalledOnce();
  expect(selected).not.toHaveBeenCalled();
  act(() => selection.choose("robotoserif", selected));
  await act(async () => finish());
  expect(selected).toHaveBeenCalledOnce();
  expect(selection!.status).toBeNull();
  act(() => selection.choose("ink", selected));
  act(() => root.unmount());
  await act(async () => finish());
  expect(selected).toHaveBeenCalledOnce();
});
