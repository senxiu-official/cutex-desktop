// Glyphs lucide does not have, drawn from lucide's own paths so they share its grid and stroke.
import { createLucideIcon } from "lucide-react";

/**
 * A chat app's page (WhatsApp, owner 2026-12-04): lucide's message bubble with lucide's handset inside, drawn smaller.
 * Not WhatsApp's logo (no third-party mark); it only reads as "a messaging app" next to the Rail's other pages.
 */
export const ChatPhone = createLucideIcon("chat-phone", [
  ["path", { d: "M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719", key: "bubble" }],
  ["path", { d: "M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384",
    transform: "translate(7.2 6.8) scale(0.42)", strokeWidth: "4.2", key: "handset" }],
]);

/**
 * ChatGPT's own Shelf page (owner 2026-12-05 「chatgpt shelf 图标改成 gpt 那个网站图标的 line art style 版本」): the OpenAI
 * blossom as line art, the glyph only (no wordmark). Paths from Tabler Icons 3.55.0 `brand-openai` (outline,
 * https://tabler.io/icons/icon/brand-openai), MIT License, Copyright (c) 2020-2026 Paweł Kuna — see the repository NOTICE and LICENSES/MIT-tabler-icons.txt. Same
 * 24 px grid and round 2 px stroke as lucide, so it sits with the Rail's other icons.
 */
export const OpenAiBlossom = createLucideIcon("openai-blossom", [
  ["path", { d: "M11.217 19.384a3.501 3.501 0 0 0 6.783 -1.217v-5.167l-6 -3.35", key: "p1" }],
  ["path", { d: "M5.214 15.014a3.501 3.501 0 0 0 4.446 5.266l4.34 -2.534v-6.946", key: "p2" }],
  ["path", { d: "M6 7.63c-1.391 -.236 -2.787 .395 -3.534 1.689a3.474 3.474 0 0 0 1.271 4.745l4.263 2.514l6 -3.348", key: "p3" }],
  ["path", { d: "M12.783 4.616a3.501 3.501 0 0 0 -6.783 1.217v5.067l6 3.45", key: "p4" }],
  ["path", { d: "M18.786 8.986a3.501 3.501 0 0 0 -4.446 -5.266l-4.34 2.534v6.946", key: "p5" }],
  ["path", { d: "M18 16.302c1.391 .236 2.787 -.395 3.534 -1.689a3.474 3.474 0 0 0 -1.271 -4.745l-4.308 -2.514l-5.955 3.42", key: "p6" }],
]);
