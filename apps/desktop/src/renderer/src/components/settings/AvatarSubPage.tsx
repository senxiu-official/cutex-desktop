// 设置 › 外观 › 头像 and › 头饰 (lib/portraitSettingsNav): the avatar galleries and lists; the short avatar settings stay
// on 外观 next to the rows that open these pages (AvatarEntrySection, owner 2026-11-28).
import { PortraitPackSection } from "./PortraitSettings";
import { HeadwearSection } from "./HeadwearSettings";

export function AvatarSubPage() {
  return <PortraitPackSection />;
}

export function HeadwearSubPage() {
  return <HeadwearSection />;
}
