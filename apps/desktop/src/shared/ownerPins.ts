import type { CutexRefusal } from "./ipc";
import type { OwnerPin } from "@cutex-desktop/cutex-client/ownerPins";
export * from "@cutex-desktop/cutex-client/ownerPins";

export type OwnerPinUpdateResult = { ok: true; pin: OwnerPin | null } | { ok: false; error: CutexRefusal };
