import type { ProjectIcon, ProjectIconPicture } from "@cutex-desktop/protocol";
import { PICTURE_VERSION, SESSION_AVATAR_MAX_BYTES } from "./sessionAvatar";

export const PROJECT_PICTURE_PATH = "/v2/agent-management/project-icon-picture";
export interface ProjectBitmap { content_type: "image/png" | "image/webp"; data: string }
export interface ProjectPictureWrite {
  expectedAuthorityEpoch: number;
  expectedPresentationRevision: number;
  picture: { mode: "mask" | "original"; image: ProjectBitmap; dark?: ProjectBitmap; light?: ProjectBitmap } | null;
  /** Only when explicitly switching from a picture to a regular icon. */
  icon?: ProjectIcon | null;
}

export function validProjectPicture(pic: ProjectIconPicture | null | undefined): pic is ProjectIconPicture {
  return !!pic && (pic.mode === "mask" || pic.mode === "original") &&
    typeof pic.version === "string" && PICTURE_VERSION.test(pic.version) &&
    [pic.dark_version, pic.light_version].every(v => v == null || typeof v === "string" && PICTURE_VERSION.test(v));
}

function bitmap(b: ProjectBitmap): ProjectBitmap {
  if (!b || (b.content_type !== "image/png" && b.content_type !== "image/webp") || typeof b.data !== "string" || !b.data ||
    b.data.length > 87384 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.data) || atob(b.data).length > SESSION_AVATAR_MAX_BYTES) throw new Error("invalid project icon image");
  return { content_type: b.content_type, data: b.data };
}

export function projectPictureBody(projectId: string, write: ProjectPictureWrite) {
  const { expectedAuthorityEpoch, expectedPresentationRevision, picture, icon } = write;
  if (typeof projectId !== "string" || !projectId || ![expectedAuthorityEpoch, expectedPresentationRevision].every(v => Number.isSafeInteger(v) && v >= 0) ||
    (picture !== null && (!picture || (picture.mode !== "mask" && picture.mode !== "original") || icon !== undefined)) ||
    (icon != null && (!["icon", "text", "emoji"].includes(icon.kind) || typeof icon.value !== "string" || icon.value.length > 32))) throw new Error("invalid project icon request");
  return {
    schema: "cutex/human-management-project-icon-picture/v1", project_id: projectId,
    expected_authority_epoch: expectedAuthorityEpoch, expected_presentation_revision: expectedPresentationRevision,
    picture: picture && {
      mode: picture.mode, image: bitmap(picture.image),
      ...(picture.light && { light: bitmap(picture.light) }), ...(picture.dark && { dark: bitmap(picture.dark) }),
    },
    ...(icon !== undefined && { icon: icon && { kind: icon.kind, value: icon.value } }),
  };
}
