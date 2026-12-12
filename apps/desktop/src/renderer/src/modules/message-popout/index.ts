// 消息浮窗 · Message popout (owner 2026-12-12): 「在浮窗中打开」 on the owner's and the agents' messages (the hover bar —
// on it by default until the owner changes that bar's pins, lib/turnBarPins — and the right-click menu): one message in a
// small window of its own, rendered as in the conversation and following it while it is written (lib/messagePopout,
// components/MessagePopouts; main admits the window with a popout ticket, main/deskWindows.ts). Built in, on by default.
// Its settings card in 会话: reuse the open popout, and where a popout opens.
import { defineModule } from "../slots";
import { lazyPage } from "../../lib/lazyPage";

const Settings = lazyPage(() => import("./Settings").then((m) => m.MessagePopoutSettings));

export default defineModule({
  id: "message-popout",
  titleKey: "message-popout.title",
  descriptionKey: "message-popout.description",
  contributes: {
    "settings.section": [
      // 会话, right after 书签 (bookmarks.settings, 320).
      { id: "message-popout.settings", page: "conversation", order: 330, titleKey: "message-popout.settings", keywords: ["message-popout.open", "message-popout.reuse", "message-popout.display", "message-popout.display.last"], Section: Settings },
    ],
  },
});
