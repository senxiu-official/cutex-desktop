// A message as one line of a list row (「接下来」, 待读留言, notices, the sidebar's last message): references read as
// names / compact words (lib/previewRefs, with this app's agent names and words), whitespace collapsed (lib/queueRow).
import { useApp } from "../store";
import { agentIndex } from "./agentLook";
import { previewRefsIn } from "./previewRefs";
import { refWord } from "./refWords";
import { rowText } from "./queueRow";
import { pathTextImages } from "./pathTextImages";

// cutex's model-facing lines of an owner message with images (owner 2026-12-05: 「附件引用：cutex:attachment/…」 showed
// for an image sent mid-turn): the ref line after each image goes; a Claude path-text image line reads [图片].
// Also the English `[image_reference] Attachment: <ref>` (agent-language contract batch 2).
const OWNER_REF_LINE = /^(?:附件引用：|\[image_reference\] Attachment: )cutex:attachment\/[0-9A-Za-z-]{1,64}$/;
const PATH_IMAGE_START = "[Image supplied as a file path";

/** An owner message's model-facing image lines as the owner would say them (display only; what was sent is unchanged). */
export function ownerImageLines(text: string): string {
  if (!text.includes("附件引用：") && !text.includes("[image_reference] Attachment: ") && !text.includes(PATH_IMAGE_START)) return text;
  const image = `[${refWord("image") ?? "image"}]`;
  return text.split("\n").flatMap((line) => {
    if (OWNER_REF_LINE.test(line.trim())) return [];
    return line.startsWith(PATH_IMAGE_START) && pathTextImages(line).images.length ? [image] : [line];
  }).join("\n");
}

/** References as names / words; the rest as written (no whitespace changes). */
export function previewRefText(text: string): string {
  return previewRefsIn(ownerImageLines(text), refWord, (id) => agentIndex(useApp.getState()).get(id)?.session.displayName);
}

/** One row's text: references as names / words, no leading / trailing blank lines, whitespace collapsed. */
export function rowPreview(text: string): string {
  return rowText(previewRefText(text));
}
