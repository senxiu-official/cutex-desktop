import { electron, ContentsMock, ownerReceipt, cleanup, nextOwnerContentsId, fixture } from "./ownerFixture";
import { basename, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BROWSER_PAUSE_MEDIA_SCRIPT, browserAppZoom, navigationFailure } from "../../src/main/browser/install";
import { BrowserLeases } from "../../src/main/browser/leases";
import { InAppProvider } from "../../src/main/browser/provider";

export function registerOwnerPermissions(): void {
  describe("installed controlled tabs, downloads and site permissions (0.1.3)", () => {
    it("an owner press in a tab's page is reported (`pressed`: its pane counts it as a press, design 017); other input is not", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      guest.emit("before-mouse-event", {}, { type: "mouseMove" });
      guest.emit("before-input-event", {}, { type: "keyDown" });
      expect(f.events.filter(event => event.kind === "pressed")).toHaveLength(0);
      guest.emit("before-mouse-event", {}, { type: "mouseDown" });
      expect(f.events.filter(event => event.kind === "pressed")).toEqual([expect.objectContaining({ hostId: "local", tabKey: "side-one", epoch: "epoch-a" })]);
      await f.ipc({ op: "setEnabled", enabled: false });
      guest.emit("before-mouse-event", {}, { type: "mouseDown" });
      expect(f.events.filter(event => event.kind === "pressed")).toHaveLength(1);
    });
    it("an owner-clicked POST popup becomes an owner tab that replays the exact URL and body once", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      ownerReceipt(guest, "http://localhost:26180/submit?token=secret", "popup");
      expect(guest.popup("http://localhost:26180/submit?token=secret", { postBody: { contentType: "application/x-www-form-urlencoded", data: [{ type: "rawData", bytes: Buffer.from("q=1") }] } }))
        .toEqual({ action: "deny" });
      const event = f.events.findLast(item => item.kind === "new-tab")!;
      expect(event).toMatchObject({ pool: "owner", newTabUrl: "http://localhost:26180/submit" });
      expect(event.newTabKey).toMatch(/^[0-9a-f-]{36}$/); expect(JSON.stringify(event)).not.toContain("secret");
      const load = vi.spyOn(ContentsMock.prototype, "loadURL");
      try {
        const next = await f.mount(event.newTabKey!, event.newTabUrl!);
        expect(next.reserved.partition).toBe("persist:browser-local");
        expect(load).toHaveBeenLastCalledWith("http://localhost:26180/submit?token=secret",
          { postData: [{ type: "rawData", bytes: Buffer.from("q=1") }], extraHeaders: "Content-Type: application/x-www-form-urlencoded\n" });
        // Redeemed once: the same key opening again only gets what the renderer asks for.
        await f.ipc({ op: "close", tabKey: event.newTabKey! });
        await f.mount(event.newTabKey!, event.newTabUrl!);
        expect(load).toHaveBeenLastCalledWith("http://localhost:26180/submit", undefined);
      } finally { load.mockRestore(); }
    });
    it("downloads: the owner's click opens the save dialog, a page's own download is cancelled with one notice", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      const download = (contents: unknown, name = "report.csv") => {
        const event = { preventDefault: vi.fn() }, item = { cancel: vi.fn(), getFilename: () => name, getMimeType: () => "text/csv", getURL: () => "http://localhost:26180/report.csv", setSaveDialogOptions: vi.fn() };
        f.session.emit("will-download", event, item, contents);
        return { cancelled: event.preventDefault.mock.calls.length > 0 && item.cancel.mock.calls.length > 0, options: item.setSaveDialogOptions.mock.calls[0]?.[0] };
      };
      // The owner's own navigation (the mount) counts as a gesture for 10 s; move past it.
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11_000);
      cleanup.push(() => clock.mockRestore());
      expect(download(guest).cancelled).toBe(true);
      expect(f.events.at(-1)).toMatchObject({ kind: "blocked", blocked: "download" });
      const notices = f.events.filter(item => item.kind === "blocked").length;
      expect(download(guest).cancelled).toBe(true);
      expect(f.events.filter(item => item.kind === "blocked")).toHaveLength(notices); // one notice per 10 s
      // B10: the cancelled download waits in the tab (display URL + suggested name); 「下载…」 re-requests it as the owner.
      const kept = f.events.findLast(item => item.ownerNotices?.length)!.ownerNotices!;
      expect(kept).toEqual([expect.objectContaining({ kind: "download", url: "http://localhost:26180/report.csv", detail: "report.csv" })]);
      await f.ipc({ op: "openOwnerNotice", tabKey: "side-one", id: kept[0]!.id });
      expect(guest.downloadURL).toHaveBeenCalledWith("http://localhost:26180/report.csv");
      expect(f.events.at(-1)!.ownerNotices).toBeNull();
      const redeemed = download(guest);
      expect(redeemed.cancelled).toBe(false); expect(redeemed.options.defaultPath).toMatch(/report.csv$/);
      await expect(f.ipc({ op: "openOwnerNotice", tabKey: "side-one", id: kept[0]!.id })).rejects.toThrow();
      clock.mockReturnValue(Date.now() + 30_000);
      expect(download(new ContentsMock(nextOwnerContentsId(), f.session)).cancelled).toBe(true);
      guest.emit("before-mouse-event", {}, { type: "mouseDown" });
      const allowed = download(guest, "../..\\evil:name?.exe");
      expect(allowed.cancelled).toBe(false);
      expect(allowed.options).toEqual({ title: "Save download", defaultPath: expect.stringMatching(/memory-only-user-data[\\/]_.._evil_name_.exe$/),
        filters: [{ name: "_.._evil_name_.exe", extensions: ["exe"] }] });
    });
    it.each([
      { filename: "release.v1.2.ZIP", mime: "application/octet-stream", url: "http://localhost:26180/download", expected: "release.v1.2.ZIP", extension: "zip" },
      { filename: "backup.tar.gz", mime: "application/gzip", url: "http://localhost:26180/download.zip", expected: "backup.tar.gz", extension: "gz" },
      { filename: "report.final.pdf", mime: "application/zip", url: "http://localhost:26180/other.zip", expected: "report.final.pdf", extension: "pdf" },
      { filename: "archive", mime: "application/zip", url: "http://localhost:26180/download", expected: "archive.zip", extension: "zip" },
      { filename: "report", mime: "application/pdf", url: "http://localhost:26180/export.php", expected: "report.pdf", extension: "pdf" },
      { filename: "picture", mime: "image/png", url: "http://localhost:26180/export.php", expected: "picture.png", extension: "png" },
      { filename: "archive", mime: "application/gzip", url: "http://localhost:26180/backup.tar.gz", expected: "archive.tar.gz", extension: "gz" },
      { filename: "archive", mime: "application/octet-stream", url: "http://localhost:26180/backup%2Etar%2Egz?name=wrong.zip", expected: "archive.tar.gz", extension: "gz" },
      { filename: "download", mime: "application/x-unknown-download", url: "http://localhost:26180/download?filename=wrong.zip", expected: "download", extension: undefined },
      { filename: "download", mime: "application/octet-stream", url: "http://localhost:26180/wrong.zip%2Fdownload", expected: "download", extension: undefined },
      { filename: "download", mime: "application/octet-stream", url: "http://localhost:26180/%ZZ.zip", expected: "download", extension: undefined },
      { filename: `${"a".repeat(230)}.tar.gz`, mime: "application/gzip", url: "http://localhost:26180/download", expected: `${"a".repeat(193)}.tar.gz`, extension: "gz" },
    ])("downloads: native save options preserve $expected from Chromium / MIME / URL", async ({ filename, mime, url, expected, extension }) => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount();
      guest.emit("before-mouse-event", {}, { type: "mouseDown" });
      const event = { preventDefault: vi.fn() }, item = { cancel: vi.fn(), getFilename: () => filename, getMimeType: () => mime, getURL: () => url, setSaveDialogOptions: vi.fn() };
      f.session.emit("will-download", event, item, guest);
      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(item.cancel).not.toHaveBeenCalled();
      // macOS needs a suffix in FileFilter.extensions, without a leading dot or wildcard. Only
      // the last suffix belongs in the filter; the complete compound suffix stays in defaultPath.
      expect(item.setSaveDialogOptions).toHaveBeenCalledExactlyOnceWith({
        title: "Save download", defaultPath: join("memory-only-user-data", expected),
        filters: extension ? [{ name: expected, extensions: [extension] }] : undefined,
      });
      expect(basename(item.setSaveDialogOptions.mock.calls[0]![0].defaultPath).length).toBeLessThanOrEqual(200);
    });
    it("downloads: unattributed, disabled and revoked downloads never open a save dialog", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount();
      const rejected = (contents: unknown) => {
        const event = { preventDefault: vi.fn() }, item = { cancel: vi.fn(), getFilename: vi.fn(), setSaveDialogOptions: vi.fn() };
        f.session.emit("will-download", event, item, contents);
        expect(event.preventDefault).toHaveBeenCalledOnce();
        expect(item.cancel).toHaveBeenCalledOnce();
        expect(item.getFilename).not.toHaveBeenCalled();
        expect(item.setSaveDialogOptions).not.toHaveBeenCalled();
      };
      rejected(undefined);
      rejected(new ContentsMock(nextOwnerContentsId(), f.session));
      await f.ipc({ op: "close", tabKey: "side-one" });
      rejected(guest);
      await f.ipc({ op: "setEnabled", enabled: false });
      rejected(guest);
    });
    it("downloads: an agent's dispatched download keeps attribution, visibility and cancellation boundaries", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { reserved, guest } = await f.mount();
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11_000);
      const lease = vi.spyOn(BrowserLeases.prototype, "forGuest").mockReturnValue({ leaseId: "lease-download", cutexSessionId: "agent-session",
        target: { hostId: "local", deviceId: "test-device", guestId: reserved.guestId }, state: "active", title: "Fixture page", url: guest.url, origin: "owner", agentName: "Test Agent" });
      const input = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
      const control = vi.spyOn(InAppProvider.prototype, "controlView").mockReturnValue({ grantee: "Test Agent", state: "granted", operating: true });
      cleanup.push(() => { control.mockRestore(); input.mockRestore(); lease.mockRestore(); clock.mockRestore(); });
      const download = () => {
        const event = { preventDefault: vi.fn() }, item = { cancel: vi.fn(), setSavePath: vi.fn(), getFilename: () => "archive", getMimeType: () => "application/zip",
          getURL: () => "http://localhost:26180/download", setSaveDialogOptions: vi.fn() };
        f.session.emit("will-download", event, item, guest);
        expect(item.setSavePath).not.toHaveBeenCalled(); // The native save panel retains the save / cancel decision.
        return { event, item };
      };
      const allowed = download();
      expect(allowed.item.setSaveDialogOptions).toHaveBeenCalledExactlyOnceWith({
        title: "Test Agent wants to download a file — choose where to save it, or cancel",
        defaultPath: join("memory-only-user-data", "archive.zip"), filters: [{ name: "archive.zip", extensions: ["zip"] }],
      });
      expect(allowed.item.cancel).not.toHaveBeenCalled();
      f.windowState.visible = false;
      const hidden = download();
      expect(hidden.event.preventDefault).toHaveBeenCalledOnce(); expect(hidden.item.cancel).toHaveBeenCalledOnce();
      expect(hidden.item.setSaveDialogOptions).not.toHaveBeenCalled();
      expect(f.events.at(-1)).toMatchObject({ kind: "blocked", blocked: "download-hidden" });
      f.windowState.visible = true;
      control.mockReturnValue({ grantee: "Test Agent", state: "paused", operating: false });
      const paused = download();
      expect(paused.item.cancel).toHaveBeenCalledOnce(); expect(paused.item.setSaveDialogOptions).not.toHaveBeenCalled();
      control.mockReturnValue({ grantee: "Test Agent", state: "granted", operating: false });
      input.mockReturnValue(false);
      const unsolicited = download();
      expect(unsolicited.item.cancel).toHaveBeenCalledOnce(); expect(unsolicited.item.setSaveDialogOptions).not.toHaveBeenCalled();
    });
    it("site permissions: the owner answers a native dialog; a ticked choice is remembered for that origin and can be forgotten", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      const request = f.session.setPermissionRequestHandler.mock.calls.at(-1)![0] as (...args: any[]) => void;
      const check = f.session.setPermissionCheckHandler.mock.calls.at(-1)![0] as (...args: any[]) => boolean;
      const ask = async (permission: string, details: Record<string, unknown>) => {
        const callback = vi.fn(); request(guest, permission, callback, details);
        for (let i = 0; i < 50 && !callback.mock.calls.length; i++) await Promise.resolve();
        return callback.mock.calls[0]?.[0];
      };
      electron.messageBox.mockClear().mockResolvedValueOnce({ response: 0, checkboxChecked: true });
      expect(await ask("media", { mediaTypes: ["audio"], requestingUrl: "http://localhost:26180/" })).toBe(true);
      expect(electron.messageBox).toHaveBeenCalledOnce();
      expect(electron.messageBox.mock.calls[0]![1]).toMatchObject({ message: "http://localhost:26180 wants to use: microphone", buttons: ["Allow", "Block"], cancelId: 1 });
      expect(await ask("media", { mediaTypes: ["audio"] })).toBe(true);
      expect(electron.messageBox).toHaveBeenCalledOnce();
      expect(check(guest, "media", "http://localhost:26180", { mediaType: "audio" })).toBe(true);
      expect(await ask("media", { mediaTypes: ["audio"], requestingUrl: "http://localhost:26181/" })).toBe(false); // cross-origin frame
      expect(electron.messageBox).toHaveBeenCalledOnce();
      expect(await f.ipc({ op: "sitePermissions" })).toEqual([{ pool: "owner", browserIdentityId: "default", origin: "http://localhost:26180", permission: "microphone", allow: true }]);
      expect(await f.ipc({ op: "sitePermissions", forget: "all" })).toEqual([]);
      expect(check(guest, "media", "http://localhost:26180", { mediaType: "audio" })).toBe(false);
      await expect(f.ipc({ op: "sitePermissions", forget: { pool: "root", origin: "x" } })).rejects.toThrow();
    });
    it("site permissions: a prompt the owner may not see is announced in the app; a hidden window denies with a notice (Windows E4)", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      const request = f.session.setPermissionRequestHandler.mock.calls.at(-1)![0] as (...args: any[]) => void;
      const ask = async (permission: string, details: Record<string, unknown>) => {
        const callback = vi.fn(); request(guest, permission, callback, details);
        for (let i = 0; i < 50 && !callback.mock.calls.length; i++) await Promise.resolve();
        return callback.mock.calls[0]?.[0];
      };
      const notices = () => f.events.filter(event => event.kind === "blocked").map(event => [event.blocked, event.sitePermission]);
      const shown = () => f.events.filter(event => event.kind === "changed" && event.tabKey === "side-one").map(event => event.sitePermission?.state ?? null);
      f.windowState.focused = false;
      let answer!: (value: { response: number; checkboxChecked: boolean }) => void;
      electron.messageBox.mockClear().mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
      const pending = ask("media", { mediaTypes: ["video"], requestingUrl: "http://localhost:26180/" });
      for (let i = 0; i < 50 && !answer; i++) await Promise.resolve();
      // While the dialog is open the tab says so; the owner is pointed at it when the window is not in front.
      expect(shown().at(-1)).toBe("waiting");
      expect(electron.messageBox.mock.calls[0]![1]).toMatchObject({ signal: expect.any(AbortSignal) });
      expect(notices()).toEqual([["permission-waiting", { state: "waiting", origin: "http://localhost:26180", permissions: ["camera"] }]]);
      answer({ response: 1, checkboxChecked: false });
      expect(await pending).toBe(false);
      expect(shown().at(-1)).toBeNull();
      expect(f.windowState.flashFrame.mock.calls).toEqual([[true], [false]]);
      // A7: the owner's request while the window is hidden waits for it (never an invisible dialog, never allowed by itself).
      f.windowState.visible = false; f.windowState.focused = true;
      let later!: (value: { response: number; checkboxChecked: boolean }) => void;
      electron.messageBox.mockImplementationOnce(() => new Promise(resolve => { later = resolve; }));
      const heldCallback = vi.fn(); request(guest, "notifications", heldCallback, { requestingUrl: "http://localhost:26180/" });
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(heldCallback).not.toHaveBeenCalled();
      expect(electron.messageBox).toHaveBeenCalledOnce();
      expect(notices().at(-1)).toEqual(["permission-held", { state: "held", origin: "http://localhost:26180", permissions: ["notifications"] }]);
      expect(shown().at(-1)).toBe("held");
      f.windowState.visible = true;
      for (let i = 0; i < 40 && !later; i++) await new Promise(resolve => setTimeout(resolve, 25));
      expect(electron.messageBox).toHaveBeenCalledTimes(2); expect(shown().at(-1)).toBe("waiting");
      later({ response: 1, checkboxChecked: false });
      for (let i = 0; i < 50 && !heldCallback.mock.calls.length; i++) await Promise.resolve();
      expect(heldCallback).toHaveBeenCalledWith(false); expect(shown().at(-1)).toBeNull();
      expect(await f.ipc({ op: "sitePermissions" })).toEqual([]);
    });
    it("media: Chromium's play / pause / audible events publish in the view; the owner mutes and pauses through main; a new document resets it", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      expect(f.events.at(-1)?.media).toBeUndefined();
      guest.emit("media-started-playing");
      expect(f.events.at(-1)).toMatchObject({ kind: "changed", tabKey: "side-one", media: { playing: true, audible: false, muted: false } });
      guest.emit("audio-state-changed", { audible: true });
      expect(f.events.at(-1)?.media).toEqual({ playing: true, audible: true, muted: false });
      await f.ipc({ op: "setMuted", tabKey: "side-one", muted: true });
      expect(guest.setAudioMuted).toHaveBeenLastCalledWith(true);
      expect(f.events.at(-1)?.media).toEqual({ playing: true, audible: true, muted: true });
      await f.ipc({ op: "pauseMedia", tabKey: "side-one" });
      expect(guest.executeJavaScriptInIsolatedWorld).toHaveBeenLastCalledWith(1006, [{ code: BROWSER_PAUSE_MEDIA_SCRIPT }], false);
      guest.emit("media-paused"); guest.emit("audio-state-changed", { audible: false });
      expect(f.events.at(-1)?.media).toEqual({ playing: false, audible: false, muted: true });
      await f.ipc({ op: "setMuted", tabKey: "side-one", muted: false });
      expect(f.events.at(-1)?.media).toBeUndefined();
      guest.emit("media-started-playing");
      guest.emit("did-navigate", {}, "http://localhost:26180/next");
      expect(f.events.at(-1)?.media).toBeUndefined();
      await expect(f.ipc({ op: "setMuted", tabKey: "missing", muted: true })).rejects.toThrow("target_closed");
      await expect(f.ipc({ op: "setMuted", tabKey: "side-one", muted: "yes" })).rejects.toThrow("invalid_browser_request");
      await expect(f.ipc({ op: "pauseMedia", tabKey: "side-one", code: "alert(1)" })).rejects.toThrow("invalid_browser_request");
    });
    it("Ctrl+H in an owner page asks for 浏览历史 and the page never sees it; not the agent's own keys or other chords", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      const ctrlH = { type: "keyDown", key: process.platform === "darwin" ? "y" : "h", code: process.platform === "darwin" ? "KeyY" : "KeyH", control: process.platform !== "darwin", meta: process.platform === "darwin" };
      const history = () => f.events.filter(event => event.kind === "history");
      const event = { preventDefault: vi.fn() };
      guest.emit("before-input-event", event, ctrlH);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(history()).toEqual([expect.objectContaining({ hostId: "local", tabKey: "side-one", pool: "owner", kind: "history" })]);
      guest.emit("before-input-event", { preventDefault: vi.fn() }, { ...ctrlH, shift: true });
      guest.emit("before-input-event", { preventDefault: vi.fn() }, { ...ctrlH, type: "keyUp" });
      const input = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
      try { guest.emit("before-input-event", { preventDefault: vi.fn() }, ctrlH); }
      finally { input.mockRestore(); }
      expect(history()).toHaveLength(1);
    });
    it("guest zoom: Ctrl+= and the wheel step per site, publish in the view, persist across tabs and follow the app zoom", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      // The owner's keys inside the guest (the app's own Ctrl+= is untouched: this is the guest's input event).
      guest.emit("before-input-event", {}, { type: "keyDown", key: "=", control: true });
      guest.emit("before-input-event", {}, { type: "keyDown", key: "=", control: true });
      expect(guest.setZoomFactor).toHaveBeenLastCalledWith(1.25);
      expect(f.events.at(-1)).toMatchObject({ kind: "changed", tabKey: "side-one", zoom: 1.25 });
      // Electron's own Ctrl+wheel path steps the other way, one step per gesture tick.
      guest.emit("zoom-changed", {}, "out");
      expect(guest.setZoomFactor).toHaveBeenLastCalledWith(1.1);
      guest.emit("zoom-changed", {}, "out");
      expect(guest.setZoomFactor).toHaveBeenLastCalledWith(1.1); // Gated: the repeat notch is one gesture.
      // The owner UI chip's reset goes through the same main-side step.
      await f.ipc({ op: "setZoom", tabKey: "side-one", action: "in" });
      expect(guest.setZoomFactor).toHaveBeenLastCalledWith(1.25);
      await expect(f.ipc({ op: "setZoom", tabKey: "missing", action: "reset" })).rejects.toThrow("target_closed");
      // A second tab of the same site starts at the remembered level (Chromium would have it at 100 %).
      const second = await f.mount("side-two", "http://localhost:26180/other");
      expect(second.guest.setZoomFactor).toHaveBeenLastCalledWith(1.25);
      // The app's own zoom change is applied under the page's remembered level.
      browserAppZoom(1.5);
      expect(guest.setZoomFactor).toHaveBeenLastCalledWith(1.5 * 1.25);
      expect(second.guest.setZoomFactor).toHaveBeenLastCalledWith(1.5 * 1.25);
      browserAppZoom(1);
    });
    it("guest right-click menu: image actions from main only; 查看图片 opens an owner tab with the exact URL", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      const flags = { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: false, canDelete: false, canSelectAll: false, canEditRichly: false };
      guest.emit("context-menu", {}, { x: 10, y: 20, mediaType: "none", srcURL: "", linkURL: "", linkText: "", pageURL: "http://localhost:26180/",
        frameURL: "", frame: null, hasImageContents: false, isEditable: false, selectionText: "", editFlags: flags, misspelledWord: "", dictionarySuggestions: [] });
      // A plain click: the history rows alone (owner 2026-12-26), greyed where the tab cannot go back / forward.
      const plain = electron.buildFromTemplate.mock.calls.at(-1)![0] as { label: string; enabled: boolean }[];
      expect(plain.map(item => `${item.label}:${item.enabled ? 1 : 0}`)).toEqual(["Back:0", "Forward:0", "Reload:1"]);
      guest.emit("context-menu", {}, { x: 10, y: 20, mediaType: "image", srcURL: "http://localhost:26180/pic.png", linkURL: "", linkText: "",
        pageURL: "http://localhost:26180/", frameURL: "", frame: null, hasImageContents: true, isEditable: true, selectionText: "alt", editFlags: { ...flags, canCopy: true }, misspelledWord: "", dictionarySuggestions: [] });
      const template = electron.buildFromTemplate.mock.calls.at(-1)![0] as ({ type: "separator" } | { label: string; click: () => void })[];
      expect(template.map(item => "type" in item ? "|" : item.label)).toEqual([
        "Back", "Forward", "Reload", "|", "Open image in new tab", "Copy image", "Save image as…", "|", "Undo", "Redo", "|", "Cut", "Copy", "Paste", "Select all",
      ]);
      expect(electron.menus.at(-1)!.popup).toHaveBeenCalledWith(expect.objectContaining({ x: 10, y: 20 }));
      (template[4] as { click: () => void }).click(); // 查看图片
      const opened = f.events.find(event => event.kind === "new-tab");
      expect(opened).toMatchObject({ newTabUrl: "http://localhost:26180/pic.png", pool: "owner" });
      const imageTab = await f.mount(opened!.newTabKey!, "http://localhost:26180/pic.png");
      expect(imageTab.guest.loads).toContain("http://localhost:26180/pic.png");
      (template[5] as { click: () => void }).click(); // 复制图片
      expect(guest.copyImageAt).toHaveBeenCalledWith(10, 20);
      // Main's own menu is the owner's gesture even 10 s after the page loaded: its download gets the save dialog.
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
      cleanup.push(() => clock.mockRestore());
      (template[6] as { click: () => void }).click(); // 另存为…
      expect(guest.downloadURL).toHaveBeenCalledWith("http://localhost:26180/pic.png");
      const event = { preventDefault: vi.fn() }, item = { cancel: vi.fn(), getFilename: () => "pic.png", getMimeType: () => "image/png", getURL: () => "http://localhost:26180/pic.png", setSaveDialogOptions: vi.fn() };
      f.session.emit("will-download", event, item, guest);
      expect(item.cancel).not.toHaveBeenCalled(); expect(item.setSaveDialogOptions).toHaveBeenCalledOnce();
    });
    it("后退 / 前进 / 重新加载 from the page menu and the mouse side buttons take the tab bar's own step; never while the agent acts", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("side-one", "http://localhost:26180/");
      guest.navigationHistory.canGoBack = () => true;
      guest.navigationHistory.canGoForward = () => true;
      guest.navigationHistory.getAllEntries = () => [{ url: "http://localhost:26180/a" }, { url: "http://localhost:26180/" }, { url: "http://localhost:26180/c" }] as never;
      guest.navigationHistory.getActiveIndex = () => 1;
      const flags = { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: false, canDelete: false, canSelectAll: false, canEditRichly: false };
      const rightClick = () => guest.emit("context-menu", {}, { x: 10, y: 20, mediaType: "none", srcURL: "", linkURL: "", linkText: "", pageURL: "http://localhost:26180/",
        frameURL: "", frame: null, hasImageContents: false, isEditable: false, selectionText: "", editFlags: flags, misspelledWord: "", dictionarySuggestions: [] });
      const settle = () => new Promise(resolve => setTimeout(resolve, 0));
      rightClick();
      const template = electron.buildFromTemplate.mock.calls.at(-1)![0] as { label: string; enabled: boolean; click: () => void }[];
      expect(template.map(item => `${item.label}:${item.enabled ? 1 : 0}`)).toEqual(["Back:1", "Forward:1", "Reload:1"]);
      template[0]!.click(); await settle();
      expect(guest.navigationHistory.goToOffset).toHaveBeenLastCalledWith(-1);
      template[1]!.click(); await settle();
      expect(guest.navigationHistory.goToOffset).toHaveBeenLastCalledWith(1);
      template[2]!.click(); await settle();
      expect(guest.reload).toHaveBeenCalledOnce();
      // Side buttons: the page sees neither press nor release; one step, on release.
      guest.navigationHistory.goToOffset.mockClear();
      const press = { preventDefault: vi.fn() }, release = { preventDefault: vi.fn() };
      guest.emit("before-mouse-event", press, { type: "mouseDown", button: "back" });
      await settle();
      expect(guest.navigationHistory.goToOffset).not.toHaveBeenCalled();
      guest.emit("before-mouse-event", release, { type: "mouseUp", button: "back" }); await settle();
      expect(press.preventDefault).toHaveBeenCalledOnce(); expect(release.preventDefault).toHaveBeenCalledOnce();
      expect(guest.navigationHistory.goToOffset).toHaveBeenCalledExactlyOnceWith(-1);
      guest.emit("before-mouse-event", { preventDefault: vi.fn() }, { type: "mouseUp", button: "forward" }); await settle();
      expect(guest.navigationHistory.goToOffset).toHaveBeenLastCalledWith(1);
      // The host not connected (the tab bar's channel check): the rows are greyed and a side button does nothing.
      const conn = f.conns.get("local")!;
      f.conns.delete("local");
      guest.navigationHistory.goToOffset.mockClear();
      rightClick();
      const offline = electron.buildFromTemplate.mock.calls.at(-1)![0] as { label: string; enabled: boolean }[];
      expect(offline.map(item => `${item.label}:${item.enabled ? 1 : 0}`)).toEqual(["Back:0", "Forward:0", "Reload:0"]);
      guest.emit("before-mouse-event", { preventDefault: vi.fn() }, { type: "mouseUp", button: "back" }); await settle();
      expect(guest.navigationHistory.goToOffset).not.toHaveBeenCalled();
      f.conns.set("local", conn);
      // The agent's own dispatched input: no menu, no step, the event passes as it is.
      const input = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
      cleanup.push(() => input.mockRestore());
      const menus = electron.buildFromTemplate.mock.calls.length;
      guest.navigationHistory.goToOffset.mockClear();
      rightClick();
      const agentRelease = { preventDefault: vi.fn() };
      guest.emit("before-mouse-event", agentRelease, { type: "mouseUp", button: "back" }); await settle();
      expect(electron.buildFromTemplate.mock.calls.length).toBe(menus);
      expect(agentRelease.preventDefault).not.toHaveBeenCalled();
      expect(guest.navigationHistory.goToOffset).not.toHaveBeenCalled();
    });
  });

  // Owner report 2026-11-06: 「网页未能打开」 reached the agent as a bare navigation_failed.
  describe("navigation failure detail", () => {
    it("keeps Chromium's code, the stage and the display-redacted page", () => {
      const error = Object.assign(new Error("ERR_CONNECTION_REFUSED (-102) loading 'http://127.0.0.1:9/x?token=secret'"), { code: "ERR_CONNECTION_REFUSED", errno: -102 });
      expect(navigationFailure(error, "popup_load", "http://127.0.0.1:9/trade/detail?id=5&token=secret#x"))
        .toEqual({ stage: "popup_load", url: "http://127.0.0.1:9/trade/detail?id=5", netError: { code: -102, name: "ERR_CONNECTION_REFUSED" } });
      expect(navigationFailure(new Error("boom"), "navigation", "http://127.0.0.1/__cutex/auth?ticket=x")).toEqual({ stage: "navigation" });
    });
  });
}
