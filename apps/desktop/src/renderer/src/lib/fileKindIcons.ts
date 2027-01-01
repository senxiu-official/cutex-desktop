// Icons of the file kinds (lib/fileKinds): file links in messages (components/Markdown FileChip) and the
// 文件 tree share one set, in the sidebar's line style (lucide, thin stroke).
import { FileBraces, FileType, type LucideIcon } from "lucide-react";
import { ICONS } from "@cutex-desktop/ui-icons";
import type { FileKind } from "./fileKinds";

export const FILE_KIND_ICON: Record<FileKind, LucideIcon> = {
  markdown: ICONS.artifact,
  text: FileType,
  code: ICONS.fileKindCode,
  image: ICONS.fileKindImage,
  pdf: ICONS.artifact,
  data: FileBraces,
  archive: ICONS.fileKindArchive,
  folder: ICONS.folder,
  file: ICONS.file,
};
