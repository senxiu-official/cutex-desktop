// 项目范围 folder rules stay live (delegation-8ab6f4): the desktop keeps cutex's folder catalog in step with the sidebar
// by itself — debounced, retried with the same action id after no answer, checked again when the host comes back.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SidebarSection } from "../src/renderer/src/lib/sidebarSections";
import type { PaProjectFolder, PaProjectFoldersSaveInput } from "../src/shared/personalAssistantsPhase1";

const prefs = vi.hoisted(() => ({ sections: [] as SidebarSection[], listener: null as null | (() => void) }));
vi.mock("../src/renderer/src/lib/prefs", () => ({
  getUiPrefs: () => ({ sidebarSections: prefs.sections }),
  subscribeUiPrefs: (l: () => void) => ((prefs.listener = l), () => (prefs.listener = null)),
}));
const host = vi.hoisted(() => ({
  catalog: { revision: 1, folders: [] as PaProjectFolder[] },
  puts: [] as PaProjectFoldersSaveInput[],
  gets: 0,
  /** Next PUT outcomes: "lost" = no answer (applied or not), "drop" = no answer and not applied, "conflict" = revision moved. */
  next: [] as ("lost" | "drop" | "conflict" | "refuse")[],
}));
vi.mock("../src/renderer/src/modules/personal-assistants/phase1Api", () => ({
  phase1: {
    projectFolders: async () => (host.gets++, structuredClone(host.catalog)),
    saveProjectFolders: async (_h: string, body: PaProjectFoldersSaveInput) => {
      host.puts.push(structuredClone(body));
      const outcome = host.next.shift();
      if (outcome === "drop") throw new Error("fetch failed");
      if (outcome === "refuse") throw new Error("invalid_folder: a folder name is too long");
      if (outcome === "conflict") {
        host.catalog = { revision: host.catalog.revision + 1, folders: [...host.catalog.folders, { id: "other", name: "Other", members: [] }] };
        throw new Error("revision_conflict: the catalog changed");
      }
      if (body.expectedRevision !== host.catalog.revision) throw new Error("revision_conflict: stale");
      host.catalog = { revision: host.catalog.revision + 1, folders: structuredClone(body.folders) };
      if (outcome === "lost") throw new Error("fetch failed");
      return structuredClone(host.catalog);
    },
  },
}));

const { resetFolderSync, setFolderSyncHosts, syncFoldersNow, useFolderSync, wantedFolders, FOLDER_SYNC_DEBOUNCE_MS, FOLDER_SYNC_RETRY_MS } = await import("../src/renderer/src/modules/personal-assistants/folderSync");

const key = (hostId: string, projectId: string) => JSON.stringify([hostId, projectId]);
const section = (id: string, name: string, members: string[]): SidebarSection => ({ id, name, collapsed: false, members }) as SidebarSection;
const ref = (projectId: string, instanceId = "inst-a") => ({ instanceId, projectId });
const status = () => useFolderSync.getState().byHost.eva;
const flush = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms); };
const edit = (sections: SidebarSection[]) => { prefs.sections = sections; prefs.listener?.(); };

beforeEach(() => {
  vi.useFakeTimers();
  resetFolderSync();
  prefs.sections = [section("apps", "Apps", [key("eva", "waveline")])];
  host.catalog = { revision: 1, folders: [] };
  host.puts = [];
  host.gets = 0;
  host.next = [];
});
afterEach(() => vi.useRealTimers());

describe("folder catalog follows the sidebar", () => {
  it("a save writes the folders its rules name; later sidebar edits follow by themselves, debounced", async () => {
    setFolderSyncHosts([{ hostId: "eva", live: true, instanceId: "inst-a" }, { hostId: "remote", live: false, instanceId: "inst-b" }]);
    await flush();
    expect(host.puts).toEqual([]); // nothing in the catalog and no rule asked: no writes
    const cat = await syncFoldersNow("eva", ["apps"]);
    expect(cat?.folders).toEqual([{ id: "apps", name: "Apps", members: [ref("waveline")] }]);
    // Three quick edits (move a project in, one from another host, rename): one write after the debounce.
    edit([section("apps", "Apps", [key("eva", "waveline"), key("eva", "site")])]);
    edit([section("apps", "Apps", [key("eva", "waveline"), key("eva", "site"), key("remote", "thesis")])]);
    edit([section("apps", "Work apps", [key("eva", "waveline"), key("eva", "site"), key("remote", "thesis")])]);
    await flush(FOLDER_SYNC_DEBOUNCE_MS - 1);
    expect(host.puts).toHaveLength(1);
    await flush(1);
    expect(host.puts).toHaveLength(2);
    expect(host.catalog.folders).toEqual([{ id: "apps", name: "Work apps", members: [ref("waveline"), ref("site"), ref("thesis", "inst-b")] }]);
    expect(status()?.state).toBe("synced");
    // A folder deleted from the sidebar stays in the catalog with no members (its rules cover nothing, scope stays ready).
    edit([]);
    await flush(FOLDER_SYNC_DEBOUNCE_MS);
    expect(host.catalog.folders).toEqual([{ id: "apps", name: "Work apps", members: [] }]);
    // An edit that changes nothing cutex holds (a fold) writes nothing.
    const writes = host.puts.length;
    prefs.sections = [];
    prefs.listener?.();
    await flush(FOLDER_SYNC_DEBOUNCE_MS);
    expect(host.puts).toHaveLength(writes);
  });

  it("no answer: pending, retried with the same action id; a reply lost after it applied writes nothing more", async () => {
    host.catalog = { revision: 1, folders: [{ id: "apps", name: "Apps", members: [] }] };
    setFolderSyncHosts([{ hostId: "eva", live: true, instanceId: "inst-a" }]);
    host.next = ["drop"];
    await flush();
    expect(status()).toMatchObject({ state: "pending" });
    expect(host.puts).toHaveLength(1);
    await flush(FOLDER_SYNC_RETRY_MS);
    expect(host.puts).toHaveLength(2);
    expect(host.puts[1]!.actionId).toBe(host.puts[0]!.actionId);
    expect(status()?.state).toBe("synced");
    // Applied but the reply was lost: the next read shows it, so nothing is written again.
    edit([section("apps", "Apps", [key("eva", "site")])]);
    host.next = ["lost"];
    await flush(FOLDER_SYNC_DEBOUNCE_MS);
    expect(status()?.state).toBe("pending");
    const writes = host.puts.length;
    await flush(FOLDER_SYNC_RETRY_MS);
    expect(host.puts).toHaveLength(writes);
    expect(status()?.state).toBe("synced");
  });

  it("offline: edits wait and are written once the host is back, with the action id of the unanswered try", async () => {
    host.catalog = { revision: 1, folders: [{ id: "apps", name: "Apps", members: [] }] };
    setFolderSyncHosts([{ hostId: "eva", live: true, instanceId: "inst-a" }]);
    host.next = ["drop"];
    await flush();
    const id = host.puts[0]!.actionId;
    setFolderSyncHosts([{ hostId: "eva", live: false, instanceId: "inst-a" }]);
    await flush(FOLDER_SYNC_RETRY_MS * 2);
    expect(host.puts).toHaveLength(1);
    expect(status()?.state).toBe("pending");
    setFolderSyncHosts([{ hostId: "eva", live: true, instanceId: "inst-a" }]);
    await flush();
    expect(host.puts).toHaveLength(2);
    expect(host.puts[1]!.actionId).toBe(id);
    expect(host.catalog.folders[0]!.members).toEqual([ref("waveline")]);
  });

  it("a revision conflict reads the catalog again and merges, keeping folders written elsewhere", async () => {
    host.catalog = { revision: 4, folders: [{ id: "apps", name: "Apps", members: [] }] };
    setFolderSyncHosts([{ hostId: "eva", live: true, instanceId: "inst-a" }]);
    host.next = ["conflict"];
    await flush();
    expect(host.puts.map((p) => p.expectedRevision)).toEqual([4, 5]);
    expect(host.catalog.folders.map((f) => f.id)).toEqual(["apps", "other"]);
    expect(status()?.state).toBe("synced");
  });

  it("a refusal is failed (no timed retry) until the next edit or 重试; deleted folders keep their catalog name", async () => {
    setFolderSyncHosts([{ hostId: "eva", live: true, instanceId: "inst-a" }]);
    await flush();
    host.next = ["refuse"];
    await expect(syncFoldersNow("eva", ["apps"])).rejects.toThrow("invalid_folder");
    expect(status()?.state).toBe("failed");
    await flush(FOLDER_SYNC_RETRY_MS * 2);
    expect(host.puts).toHaveLength(1);
    edit([section("apps", "Apps2", [key("eva", "waveline")])]);
    await flush(FOLDER_SYNC_DEBOUNCE_MS);
    expect(host.puts).toHaveLength(2);
    expect(status()?.state).toBe("synced");
    expect(wantedFolders(["apps", "gone"], [{ id: "gone", name: "Gone", members: [ref("x")] }], [section("apps", "Apps", [key("eva", "waveline")])], () => "inst-a")).toEqual([
      { id: "apps", name: "Apps", members: [ref("waveline")] },
      { id: "gone", name: "Gone", members: [] },
    ]);
  });
});
