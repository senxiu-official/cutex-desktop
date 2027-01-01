// English strings of ./i18n.ts (loaded with the en catalog only).
import type { zhCN } from "./i18n";

export const en: Record<keyof typeof zhCN, string> = {
  "message-popout.title": "Message popout",
  "message-popout.description": "Adds “Open in popout” to a message's action bar and context menu: the message in a small window of its own, shown as in the conversation.",
  "message-popout.open": "Open in popout",
  "message-popout.openInfo": "Show this message in a small window of its own. Links and cards open in the main window.",
  "message-popout.titleAgent": "Reply from {name}",
  "message-popout.titleUser": "Message to {name}",
  "message-popout.missing": "This message is no longer in the conversation. It may have been reverted.",
  "message-popout.settings": "Message popout",
  "message-popout.reuse": "Reuse the open popout",
  "message-popout.reuse.info": "On: opening another message replaces the open popout's content and brings it to the front. Off: each one opens a new window, up to 8 at once.",
  "message-popout.display": "Popout position",
  "message-popout.display.info": "Follow current window: centred on the display of the {{app}} window you are using. Last position: where the last popout was closed or moved to. A chosen display that is not connected falls back to following the current window.",
  "message-popout.display.follow": "Follow current window",
  "message-popout.display.primary": "Primary display",
  "message-popout.display.last": "Last position",
};
