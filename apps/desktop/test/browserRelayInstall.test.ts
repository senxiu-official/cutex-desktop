import { registerRelayHooks } from "./browserInstall/relayFixture";
import { registerRelayNativeTabs } from "./browserInstall/relayNativeTabs";
import { registerRelayServices } from "./browserInstall/relayServices";
import { registerRelayGrants } from "./browserInstall/relayGrants";
import { registerRelayAgentOpen } from "./browserInstall/relayAgentOpen";
import { registerRelayCarriers } from "./browserInstall/relayCarriers";
import { registerRelayIdentities } from "./browserInstall/relayIdentities";

registerRelayHooks();
registerRelayNativeTabs();
registerRelayServices();
registerRelayGrants();
registerRelayAgentOpen();
registerRelayCarriers();
registerRelayIdentities();
