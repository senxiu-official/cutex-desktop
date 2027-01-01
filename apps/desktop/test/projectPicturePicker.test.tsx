// @vitest-environment jsdom
import { noteHostAccess } from "../src/renderer/src/lib/hostAccess";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectIconChoice } from "../src/renderer/src/lib/projectIcons";
import { canWriteProjectPicture, OWNER_ACCESS } from "../src/shared/users";

const fx = vi.hoisted(() => ({
  put: vi.fn(async () => {}),
  read: vi.fn(async (): Promise<{ dataUrl: string } | null> => null),
}));
vi.mock("../src/renderer/src/store", async () => ({
  useApp: (await import("zustand")).create(() => ({})),
  hostApi: () => ({ putProjectIconPicture: fx.put }),
}));
vi.mock("../src/renderer/src/lib/prefs", () => ({
  getUiPrefs: () => ({ projectIcons: {} }), useUiPrefs: () => ({ projectIcons: {} }), setProjectIcon: vi.fn(),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/components/ProjectColorPicker", () => ({ ProjectColorPicker: () => null }));
vi.mock("../src/renderer/src/components/IconGroupGrid", () => ({ IconGroupGrid: () => null }));
vi.mock("../src/renderer/src/components/ProjectBadge", () => ({ ProjectBadge: () => null }));
vi.mock("../src/renderer/src/lib/openOverlays", () => ({ useTrackOverlay: () => {} }));
vi.mock("../src/renderer/src/components/settings/Form", () => {
  const Wrapper = ({ children }: { children: ReactNode }) => <>{children}</>;
  return { Section: Wrapper, SettingsGroup: Wrapper };
});
const { IconPackSection } = await import("../src/renderer/src/components/settings/IconPackSection");
const { ProjectIconPicker } = await import("../src/renderer/src/components/ProjectIconPicker");
const { PackBitmap } = await import("../src/renderer/src/components/PackBitmap");
const { useApp } = await import("../src/renderer/src/store");
const { useProjectIcons, setProjectIconOn, useProjectIconDraft, resetProjectIconSyncForTests } = await import("../src/renderer/src/lib/projectIconSync");
const { acceptCatalog, bindIcon, iconBindings, projectBinding } = await import("../src/renderer/src/lib/iconPacks");
const { hostKey } = await import("../src/renderer/src/lib/hostKeys");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement, root: Root;
const url = "data:image/png;base64,QUFB";
const basic = { badge: "P", color: "cyan", colorHex: true, onColor: vi.fn(), hostId: "local" };
const projectId = "p";
function state(epoch: string, picture = false, supported = true) {
  const daemon = { kind: "connected", instanceId: "same" };
  const icon_picture = picture ? { version: "a".repeat(64), mode: "original" } : undefined;
  useApp.setState({
    hosts: { active: "local", hosts: [{ id: "local", conn: { epoch, daemon } }] }, daemon, byHost: {},
    features: new Set(["project-icon", ...(supported ? ["project-icon-pictures"] : [])]),
    sidebar: { projects: { projects: [{ project_id: projectId, authority_epoch: 1, presentation: { icon_picture, revision: 1, icon: { kind: "icon", value: "folder" } } }] } },
    refreshHostSidebar: async () => {}, notify: vi.fn(),
  } as never);
}
beforeEach(() => {
  noteHostAccess("local", { user: { isOwner: true, scope: "full" } });
  fx.read.mockReset(); fx.put.mockClear();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  resetProjectIconSyncForTests();
  state("first");
  acceptCatalog({ packs: [{ id: "pack", name: "pack", entries: ["x", "y"].map(id => ({
    id, name: id, images: { image: id }, tags: [], mode: "original" as const,
  })) }] });
  Object.defineProperty(window, "cutex", { configurable: true, value: {
    iconPacks: { list: async () => null, image: async () => url }, apiFor: () => ({ projectIconPicture: fx.read }),
  } });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  bindIcon(projectBinding("same", projectId), null);
  Reflect.deleteProperty(window, "cutex");
});
const button = (text: string) => Array.from(document.querySelectorAll("button")).find(b => b.textContent === text)!;
const click = async (selector: string) => act(async () => document.querySelector<HTMLButtonElement>(selector)!.click());
const open = () => click("button[data-project-icon-picker]");

it("retains local scope on upgrade, reopening and replacement until an explicit project pick", async () => {
  state("first", false, false);
  await setProjectIconOn("local", projectId, { kind: "icon", value: "", picture: { key: "pack/x" } });
  state("second");
  await act(async () => root.render(<ProjectIconPicker {...basic} projectId={projectId} canSyncPicture />));
  for (const key of ["x", "y"]) {
    await open();
    expect(button("iconPacks.local").getAttribute("aria-pressed")).toBe("true");
    await click(`[data-private-icon="pack/${key}"]`);
    expect(fx.put).not.toHaveBeenCalled();
  }
  await open();
  await act(async () => button("iconPacks.sync").click());
  await click('[data-private-icon="pack/y"]');
  expect(fx.put).toHaveBeenCalledTimes(1);
});

it.each([false, true])("requires an explicit upload even if the project already has a host image (reconnect: %s)", async reconnect => {
  state("A", !reconnect);
  await act(async () => root.render(<ProjectIconPicker {...basic} projectId={projectId} canSyncPicture />));
  await open();
  if (reconnect) {
    expect(button("iconPacks.local").getAttribute("aria-pressed")).toBe("true");
    await act(async () => state("B", true));
  }
  const local = button("iconPacks.local").getAttribute("aria-pressed");
  await click('[data-private-icon="pack/x"]');
  expect(fx.put).not.toHaveBeenCalled();
  expect(local).toBe("true");
  expect(iconBindings()[projectBinding("same", projectId)]).toBe("pack/x");
  await open();
  await act(async () => button("iconPacks.sync").click());
  await click('[data-private-icon="pack/y"]');
  expect(fx.put).toHaveBeenCalledTimes(1);
  expect(iconBindings()[projectBinding("same", projectId)]).toBeUndefined();
});

it("does not carry an open picker's upload choice to another project on the same connection", async () => {
  state("A", true);
  await act(async () => root.render(<ProjectIconPicker {...basic} projectId="other" canSyncPicture />));
  await open();
  await act(async () => button("projects.icon.tabIcons").click());
  await act(async () => button("iconPacks.sync").click());
  expect(button("iconPacks.sync").getAttribute("aria-pressed")).toBe("true");
  await act(async () => root.render(<ProjectIconPicker {...basic} projectId={projectId} canSyncPicture />));
  expect(button("iconPacks.local").getAttribute("aria-pressed")).toBe("true");
  await click('[data-private-icon="pack/x"]');
  expect(fx.put).not.toHaveBeenCalled();
});

it.each([false, true])("preserves a newer device-only pick when an earlier upload finishes (same local icon: %s)", async reselect => {
  state("A", true);
  const target = projectBinding("same", projectId);
  if (reselect) bindIcon(target, "pack/y");
  let finish!: () => void;
  fx.put.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  await act(async () => root.render(<ProjectIconPicker {...basic} projectId={projectId} canSyncPicture />));
  await open();
  await act(async () => button("iconPacks.sync").click());
  await click('[data-private-icon="pack/x"]');
  expect(fx.put).toHaveBeenCalledTimes(1);
  await open();
  await act(async () => button("iconPacks.local").click());
  await click('[data-private-icon="pack/y"]');
  expect(iconBindings()[target]).toBe("pack/y");
  await act(async () => finish());
  expect(iconBindings()[target]).toBe("pack/y");
  expect(fx.put).toHaveBeenCalledTimes(1);
});

it("keeps the chosen scope on a controlled draft, discards it on a new connection and refuses the stale submit", async () => {
  let draft: ProjectIconChoice | null = null;
  function Form() {
    const [value, onIcon] = useProjectIconDraft("local");
    draft = value;
    return <ProjectIconPicker {...basic} value={value} onIcon={onIcon} canSyncPicture />;
  }
  await act(async () => root.render(<Form />));
  await open();
  await act(async () => button("projects.icon.tabIcons").click());
  expect(button("iconPacks.local").getAttribute("aria-pressed")).toBe("true");
  await click('[data-private-icon="pack/x"]');
  await open();
  expect(button("iconPacks.local").getAttribute("aria-pressed")).toBe("true");
  await act(async () => button("iconPacks.sync").click());
  await click('[data-private-icon="pack/x"]');
  await open();
  expect(button("iconPacks.sync").getAttribute("aria-pressed")).toBe("true");
  const stale = draft;
  await act(async () => state("different"));
  expect(draft).toBeNull();
  const failed = vi.fn();
  await setProjectIconOn("local", projectId, stale, failed);
  expect(failed).toHaveBeenCalledOnce();
  expect(fx.put).not.toHaveBeenCalled();
});

function Face() {
  const picture = useProjectIcons()[hostKey("local", projectId)]?.picture;
  return picture ? <PackBitmap picture={picture} size={16}>fallback</PackBitmap> : "fallback";
}
it("refetches the same instance/project/version after replacing credentials, including mounted and pending pictures", async () => {
  state("A", true);
  fx.read.mockResolvedValueOnce({ dataUrl: url }).mockResolvedValueOnce(null);
  await act(async () => root.render(<Face />));
  expect(container.querySelector("img")?.src).toBe(url);
  await act(async () => state("B", true));
  expect(fx.read).toHaveBeenCalledTimes(2);
  expect(container.textContent).toBe("fallback");
  let resolve!: (value: { dataUrl: string }) => void;
  fx.read.mockImplementationOnce(() => new Promise(r => { resolve = r; })).mockResolvedValueOnce(null);
  await act(async () => state("C", true));
  await act(async () => state("D", true));
  await act(async () => resolve({ dataUrl: url }));
  expect(fx.read).toHaveBeenCalledTimes(4);
  expect(container.textContent).toBe("fallback");
  await act(async () => root.render(null));
  fx.read.mockResolvedValueOnce(null);
  state("E", true);
  await act(async () => root.render(<Face />));
  expect(fx.read).toHaveBeenCalledTimes(5);
  expect(container.textContent).toBe("fallback");
});

it("keeps management actions focusable with an explanation while awaiting import confirmation", async () => {
  const choose = vi.fn(async () => ({ preview: { token: "review", name: "new", added: 2, updated: 0, removed: 0, skipped: 0 } }));
  Object.assign(window.cutex!.iconPacks!, { choose });
  await act(async () => root.render(<IconPackSection />));
  await click('[data-private-icon="pack/x"]');
  const input = container.querySelector<HTMLInputElement>("[data-icon-pack] input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "New group");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => button("iconPacks.zip").click());
  for (const label of ["iconPacks.replace", "iconPacks.remove", "iconPacks.removeIcon", "settings.save"]) {
    const control = button(label);
    expect(control.disabled).toBe(false);
    expect(control.getAttribute("aria-disabled")).toBe("true");
    expect(control.getAttribute("data-tip")).toBe("iconPacks.pending");
    await act(async () => control.click());
  }
  expect(container.querySelector("[data-icon-review]")).not.toBeNull();
  expect(choose).toHaveBeenCalledOnce();
});

it("only offers publishing to full owner devices", () => {
  expect(canWriteProjectPicture({ ...OWNER_ACCESS, scope: "full" })).toBe(true);
  expect(canWriteProjectPicture({ ...OWNER_ACCESS, scope: "read" })).toBe(false);
  expect(canWriteProjectPicture({ ...OWNER_ACCESS, scope: "chat" })).toBe(false);
  expect(canWriteProjectPicture({ ...OWNER_ACCESS, isOwner: false, scope: "full" })).toBe(false);
});
