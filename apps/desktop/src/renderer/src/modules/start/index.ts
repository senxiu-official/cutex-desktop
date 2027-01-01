// First chat in the empty main area, checklist in Help, next steps in the sidebar after the first reply.
import { ICONS } from "@cutex-desktop/ui-icons";
import { defineModule } from "../slots";
import { lazyPage } from "../../lib/lazyPage";
import { pageTitle } from "../react";
import { START_PAGE } from "./pages";
import { TryNextOverlay } from "./TryNext";
import { StartBubble } from "./StartBubble";

const StartPage = lazyPage(() => import("./StartCard").then((m) => m.StartPage));
const StartHelpSection = lazyPage(() => import("./HelpSection").then((m) => m.StartHelpSection));

export default defineModule({
  id: "start",
  titleKey: "start.title",
  descriptionKey: "start.description",
  required: true,
  contributes: {
    "main.page": [{ id: START_PAGE, Page: StartPage, shelf: { titleKey: "start.card.title", icon: ICONS.help, order: 800 }, useTitle: pageTitle("start.card.title") }],
    "conversation.overlay": [{ id: "start.tryNext", order: 50, Overlay: TryNextOverlay }],
    "sidebar.banner": [{ id: "start.bubble", Banner: StartBubble }],
    "settings.section": [
      { id: "start.help", page: "help", order: 5, titleKey: "start.help.start", keywords: ["start.sample.title", "start.customize.title"], Section: StartHelpSection },
    ],
  },
});

