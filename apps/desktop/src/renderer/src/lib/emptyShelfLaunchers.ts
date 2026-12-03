import type { LauncherGroup } from "./sideLaunchers";

export type ShelfLauncherSection = "content" | "tool" | "page";

/** Use module metadata, keeping registry order within each section and omitting empty sections. Status panels have
 *  no section here (components/side/EmptyShelfLaunchers leaves them out). */
export function shelfLauncherSections<T extends { group?: LauncherGroup; category?: "content" | "tool" }>(items: readonly T[]) {
  return (["content", "tool", "page"] as const).flatMap((section) => {
    const entries = items.filter((item) => item.group !== "status" && (item.group === "page" ? "page" : item.category ?? "tool") === section);
    return entries.length ? [{ section, entries }] : [];
  });
}
