import { expect, it, vi } from "vitest";
import { DaemonService } from "../src/main/daemon";

vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {} }));

function fixture(user: unknown, supported = true) {
  const service = new DaemonService(() => {});
  const putProjectIconPicture = vi.fn(async () => {});
  const client = { capabilities: async () => ({ featureList: ["project-icon"], features: { projectIconPictures: supported }, user }), putProjectIconPicture };
  Object.assign(service, { client });
  return { service, client };
}

const write = { expectedAuthorityEpoch: 5, expectedPresentationRevision: 2, picture: null };
it.each([
  undefined,
  { isOwner: true },
  { isOwner: true, token: { id: "unknown" } },
  { isOwner: true, scope: "chat" },
  { isOwner: true, scope: "read" },
  { isOwner: true, token: { id: "device", scope: "chat" } },
  { isOwner: false, scope: "full" },
])("does not send a project image write for %o", async user => {
  const { service, client } = fixture(user);
  await expect(service.putProjectIconPicture("p", write)).rejects.toThrow("unavailable");
  expect(client.putProjectIconPicture).not.toHaveBeenCalled();
});

it("requires the picture capability and a full owner connection at the main process boundary", async () => {
  const user = { isOwner: true, scope: "full" };
  const old = fixture(user, false);
  await expect(old.service.putProjectIconPicture("p", write)).rejects.toThrow("unavailable");
  expect(old.client.putProjectIconPicture).not.toHaveBeenCalled();
  const root = fixture({ isOwner: true, token: null });
  await root.service.putProjectIconPicture("p", write);
  expect(root.client.putProjectIconPicture).toHaveBeenCalledWith("p", write);
  const full = fixture(user);
  await full.service.putProjectIconPicture("p", write);
  expect(full.client.putProjectIconPicture).toHaveBeenCalledWith("p", write);
});

it("rechecks the connection after an asynchronous capability read", async () => {
  const { service, client } = fixture({ isOwner: true, scope: "full" });
  const sending = service.putProjectIconPicture("p", write);
  Object.assign(service, { client: null });
  await expect(sending).rejects.toThrow(/capability scope changed|host switched/);
  expect(client.putProjectIconPicture).not.toHaveBeenCalled();
});
