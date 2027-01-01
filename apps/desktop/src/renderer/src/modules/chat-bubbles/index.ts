// 聊天气泡 (optional, default off; owner 2026-12-07, design .claude/previews/chat-bubbles/DESIGN.md, format Waveline
// BUBBLE-PLAN.md `cutex-bubble` v1, host cutex `chat-bubbles-v1`). Its one job: once on, the messages the owner (or a
// shared user) sends and each personal assistant's replies in its own chat can wear a bubble chosen from the host's
// bubble library. The module ships no bubbles; packs are images plus a declarative manifest (no scripts, no network)
// and live on the host, so the phone and the desktop show the same choice.
// - `timeline.bubbleSkin` (contract 1.36, §33): the skin of the owner's bubbles and the PA's text bubbles
//   (components/SkinnedBubble draws the layers);
// - Settings › 外观 › 我的聊天气泡 (`settings.section`) and the 气泡库 detail page (`settings.page`, navParent 外观);
// - a PA's 设置 › 聊天气泡 (`assistant.settingsCard`, contract 1.36).
// Hosts without chat-bubbles-v1 keep the built-in look; the module is unavailable when no connected host has it.
import { ICONS } from "@cutex-desktop/ui-icons";
import { lazyPage } from "../../lib/lazyPage";
import { defineModule } from "../slots";
import { CHAT_BUBBLES_FEATURE } from "../../../../shared/chatBubbles";
import { CHAT_BUBBLES_MODULE, LIBRARY_PAGE } from "./ids";
import { useBubbleSkin } from "./skin";

// Loaded on first open (lib/lazyPage).
const MyBubbleSection = lazyPage(() => import("./Cards").then((m) => m.MyBubbleSection));
const AssistantBubbleCard = lazyPage(() => import("./Cards").then((m) => m.AssistantBubbleCard));
const LibraryPage = lazyPage(() => import("./Cards").then((m) => m.LibraryPage));

export default defineModule({
  id: CHAT_BUBBLES_MODULE,
  titleKey: "chat-bubbles.title",
  descriptionKey: "chat-bubbles.description",
  defaultEnabled: false,
  requires: { capabilities: [CHAT_BUBBLES_FEATURE] },
  contributes: {
    "timeline.bubbleSkin": [{ id: "chat-bubbles.skin", useSkin: useBubbleSkin }],
    "assistant.settingsCard": [{ id: "chat-bubbles.assistant", order: 100, titleKey: "chat-bubbles.assistantCard", infoKey: "chat-bubbles.assistantInfo", Body: AssistantBubbleCard }],
    "settings.section": [{ id: "chat-bubbles.mine", page: "appearance", hostPart: true, titleKey: "chat-bubbles.mine", keywords: ["chat-bubbles.enabled", "chat-bubbles.hoverPlay", "chat-bubbles.key.hoverPlay"], Section: MyBubbleSection }],
    "settings.page": [
      {
        id: "chat-bubbles.library",
        page: LIBRARY_PAGE as never,
        group: "app",
        order: 210,
        // A detail page under 外观 (§5.1): no nav row; 我的聊天气泡's 管理气泡库 and search open it.
        navParent: "appearance",
        icon: ICONS.chatBubble,
        titleKey: "chat-bubbles.library",
        // An app page like 外观 whose cards are on the Settings target host: the header's host picker chooses it.
        source: null,
        hostPart: true,
        hintKey: "chat-bubbles.libraryHint",
        Page: LibraryPage,
      },
    ],
  },
});
