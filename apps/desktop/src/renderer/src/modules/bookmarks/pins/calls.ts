// The memo kinds' icons and the shared Markdown label.
import { type LucideIcon } from "lucide-react";
import { ICONS } from "@cutex-desktop/ui-icons";
import type { OwnerPinKind } from "../../../../../shared/ownerPins";

export const KIND_ICON: Record<OwnerPinKind, LucideIcon> = { decide: ICONS.help, todo: ICONS.todo, note: ICONS.note };
export const KIND_TONE: Record<OwnerPinKind, string> = { decide: "text-warn", todo: "text-accent", note: "text-subtle" };

/** A pin link as Markdown (label or target; brackets in the label and angle brackets in the target dropped). */
export const linkText = (l: { target: string; label?: string | null }): string => `[${(l.label ?? l.target).replace(/[[]]/g, "")}](<${l.target.replace(/[<>]/g, "")}>)`;
