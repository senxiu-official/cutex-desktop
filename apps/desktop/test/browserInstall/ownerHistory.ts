import { electron, SessionMock, ContentsMock, deferred, flush, until, nextOwnerContentsId, fixture } from "./ownerFixture";
import { describe, expect, it, vi } from "vitest";
import { BROWSER_IDENTITY_CHANNEL, browserIdentityPartition } from "../../src/shared/browserIdentity";
import { browserDisplayUrl, syncBrowserHosts } from "../../src/main/browser/install";
import { InAppProvider } from "../../src/main/browser/provider";

export function registerOwnerHistory(): void {
  describe("installed owner identities and history", () => {
    it("binds the named owner partition to its receipt and records only an eligible owner commit", async () => {
      vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
      const f = fixture();
      await f.ipc({ op: "setEnabled", enabled: true });
      const identity = electron.handlers.get(BROWSER_IDENTITY_CHANNEL)!;
      const ownerFrame = { sender: f.owner, senderFrame: f.owner.mainFrame };
      const profile = await identity(ownerFrame, { op: "create", name: "Work", color: "teal" });
      const partition = browserIdentityPartition(profile.id, "local"), session = new SessionMock();
      electron.sessions.set(partition, session);
      const { tabKey } = await f.ipc({ op: "reserveOwnerTab", browserIdentityId: profile.id });
      const url = "https://example.test/welcome?ticket=discard&tag=keep";
      const reserved = await f.reserve(tabKey, url);
      expect(reserved).toMatchObject({ partition, pool: "owner", browserIdentityId: profile.id });
      expect(f.willAttach(reserved).denied).toBe(false);
      const guest = f.didAttach(new ContentsMock(nextOwnerContentsId(), session));
      guest.loadURL = async address => {
        guest.emit("did-start-navigation", {}, address, false, true);
        guest.url = address;
        guest.emit("did-navigate", {}, address, 200);
      };
      expect(await f.receipt(reserved, guest, url)).toMatchObject({ browserIdentityId: profile.id });
      await flush();
      const query = { op: "history", query: { identityId: profile.id, hostId: "local" } };
      expect((await identity(ownerFrame, query)).entries).toMatchObject([{ url: "https://example.test/welcome?tag=keep" }]);
      await expect(identity({ sender: guest, senderFrame: guest.mainFrame }, query)).rejects.toThrow("untrusted_sender");

      const agentInput = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
      try { await guest.loadURL("https://example.test/agent-click"); }
      finally { agentInput.mockRestore(); }
      await guest.loadURL("http://127.0.0.1:26180/owner-private");
      guest.emit("did-start-navigation", {}, "https://example.test/refused", false, true);
      guest.emit("did-navigate", {}, "https://example.test/refused", 403);
      expect((await identity(ownerFrame, query)).entries).toMatchObject([{ url: "https://example.test/welcome?tag=keep" }]);
      expect((await identity(ownerFrame, { op: "history", query: { identityId: "default", hostId: "local" } })).entries).toEqual([]);
    });
  });

  describe("main browser display URL redaction", () => {
    it("owner pages survive daemon generations and still navigate in the same guest", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount();
      f.daemon.generation++;
      syncBrowserHosts();
      expect(guest.dead).toBe(false);
      await f.ipc({ op: "navigate", tabKey: "side-one", url: "http://localhost:26180/after-reconnect" });
      expect(guest.url).toBe("http://localhost:26180/after-reconnect");
    });
    it("owner navigation finishing across a daemon reconnect stays a known success", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount();
      const pending = deferred<void>();
      guest.loadURL = async url => { guest.url = url; await pending.promise; };
      const navigation = f.ipc({ op: "navigate", tabKey: "side-one", url: "http://localhost:26180/loading" });
      await until(() => guest.url.endsWith("/loading"));
      f.daemon.generation++; syncBrowserHosts(); pending.resolve();
      await expect(navigation).resolves.toBeUndefined();
      expect(guest.dead).toBe(false);
    });
    it("opening an owner web page does not wait for a daemon capability query", async () => {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      f.daemon.capabilities.mockImplementation(() => new Promise(() => {}));
      const { guest } = await f.mount();
      expect(guest.url).toBe("http://localhost:26180/");
    });
    it("retains unrelated query keys rather than matching secret words as substrings", () => {
      expect(browserDisplayUrl("http://localhost/report?zipcode=2000&author=owner&decode=yes&sessionize=none#section"))
        .toBe("http://localhost/report?zipcode=2000&author=owner&decode=yes&sessionize=none");
    });
    it.each(["token", "accessToken", "refresh_token", "id-token", "api.key", "X-Amz-Signature", "authorization", "client_secret", "sessionId", "code", "ticket", "key", "sig", "jwt", "bearer", "otp", "x-jwt", "accessSig", "login_otp"])("redacts normalized secret query key %s", key => {
      expect(browserDisplayUrl(`http://localhost/report?${key}=private&author=owner#section`))
        .toBe("http://localhost/report?author=owner");
    });
  });
}
