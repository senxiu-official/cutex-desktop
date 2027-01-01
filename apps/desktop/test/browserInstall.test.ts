import { registerOwnerHooks } from "./browserInstall/ownerFixture";
import { describe } from "vitest";
import { registerOwnerHistory } from "./browserInstall/ownerHistory";
import { registerOwnerConnections } from "./browserInstall/ownerConnections";
import { registerOwnerAttachments } from "./browserInstall/ownerAttachments";
import { registerOwnerNavigation } from "./browserInstall/ownerNavigation";
import { registerOwnerPermissions } from "./browserInstall/ownerPermissions";

registerOwnerHooks();
registerOwnerHistory();
describe("installed browser owner IPC / Electron boundary", () => {
  registerOwnerConnections();
  registerOwnerAttachments();
  registerOwnerNavigation();
});
registerOwnerPermissions();
