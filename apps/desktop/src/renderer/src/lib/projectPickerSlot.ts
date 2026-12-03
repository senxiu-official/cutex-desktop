// The project page's picker (projects and, as a group, 个人助理) for heads outside the projects module (project page
// v2 stage 4: the 个人助理 page's 「个人助理 › 岸宝 ⌄」). The projects module registers it when it loads
// (modules/projects/index.ts), so other modules reach it without importing that module.
import type { ComponentType, ReactNode } from "react";

export interface ProjectPickerSlotProps {
  hostId: string;
  /** The button's content. */
  face?: ReactNode;
  /** The shown row: a hostKey, or `pa:` + hostKey of an assistant. */
  selected?: string;
  /** Picking an assistant row (default: that assistant on the right). */
  onAssistant?(hostId: string, assistantId: string): void;
}

let picker: ComponentType<ProjectPickerSlotProps> | null = null;

export function setProjectPicker(next: ComponentType<ProjectPickerSlotProps> | null): void {
  picker = next;
}

export function projectPicker(): ComponentType<ProjectPickerSlotProps> | null {
  return picker;
}
