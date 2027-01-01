import { APP_ICON_SIZES, APP_ICON_STYLES, DEFAULT_APP_ICON } from "./appIcons";

export const OPTIONAL_FONT_ID = "robotoserif";
export const OPTIONAL_FONT_FAMILY = "Roboto Serif";
export const OPTIONAL_FONT_FILES = ["robotoserif-normal-variable.woff2", "robotoserif-italic-variable.woff2"];
export const APPEARANCE_PROOF = "appearance-proof.json";
export const APPEARANCE_RELEASE = "desktop-appearance-v1";

const iconFiles = [...APP_ICON_SIZES.map(size => `icon-${size}.png`), "icon.ico"];
export const appearanceFiles = new Map<string, readonly string[]>([
  ...APP_ICON_STYLES.filter(style => style.id !== DEFAULT_APP_ICON).map(style => [style.id, iconFiles] as const),
  [OPTIONAL_FONT_ID, OPTIONAL_FONT_FILES],
]);

export interface AppearanceFile {
  path: string;
  size: number;
  sha256: string;
}

export interface AppearanceAsset {
  id: string;
  files: AppearanceFile[];
  archive: AppearanceFile;
}

export interface AppearanceProof {
  schema: 1;
  assets: AppearanceAsset[];
}
