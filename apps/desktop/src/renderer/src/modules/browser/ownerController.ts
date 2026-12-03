// The renderer's one BrowserOwnerController (grant / pause / resume / revoke), shared by the Maid row and the tab row.
import { bridge } from "../../bridge";
import { browserActivation } from "./activation";
import { browserCache } from "./browserCache";
import { BrowserOwnerController } from "./browserOwnerUi";
import { afterBrowserHostsDelivered, browserHostCurrent } from "./hosts";

export const browserOwnerController = new BrowserOwnerController({
  snapshot: scope => ({ enabled: browserActivation.get(), epoch: browserHostCurrent(scope.hostId, scope.epoch) ? scope.epoch : null,
    view: browserCache.get(scope.hostId, scope.tabKey) }),
  api: hostId => {
    if (!bridge.browser) throw new Error("browser_unavailable");
    return bridge.browser.forHost(hostId);
  }, afterHostsDelivered: afterBrowserHostsDelivered,
});
