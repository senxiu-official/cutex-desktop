import { normalizeEntries, type MenuAction, type MenuEntry } from "../src/renderer/src/lib/contextMenu";

interface MenuExceptions {
  conditional?: string[];
  footer?: string[];
}

function rowSnapshot(action: MenuAction): string {
  if (action.disabled && !(action.info ?? action.title)?.trim()) throw new Error(`Missing disabled reason: ${action.label}`);
  const prefix = `${action.danger ? "!" : ""}${action.disabled ? "-" : ""}`;
  const children = Array.isArray(action.submenu) ? groupsOf(action.submenu).map((group) => group.map(rowSnapshot).join(", ")) : [];
  const suffix = children.length ? ` [${children.join(" | ")}]` : action.submenu || action.flyout ? " ›" : "";
  return `${prefix}${action.label}${suffix}`;
}

type ActionGroup = [MenuAction, ...MenuAction[]];

function groupsOf(entries: MenuEntry[]): ActionGroup[] {
  const groups: ActionGroup[] = [];
  let group: ActionGroup | undefined;
  for (const entry of normalizeEntries(entries)) {
    if (entry === "separator") group = undefined;
    else if (!entry.note) {
      if (group) group.push(entry);
      else {
        group = [entry];
        groups.push(group);
      }
    }
  }
  return groups;
}

export function menuSnapshot(entries: MenuEntry[], { conditional = [], footer = [] }: MenuExceptions = {}): string[] {
  const groups = groupsOf(entries);
  const body = groups.filter(([first]) => !footer.includes(first.label));
  if (body.filter(([first]) => !conditional.includes(first.label)).length > 6) throw new Error("More than six groups");
  for (const group of body) {
    if (group.length > 4) throw new Error(`More than four actions: ${group[0].label}`);
    const misplaced = group.find((action) => action.danger && action.actionKey !== "agent.stopRuntime" && action.actionKey !== "agent.restartRuntime");
    if (group !== body.at(-1) && misplaced) throw new Error(`Danger before last group: ${misplaced.label}`);
  }
  return groups.map((group) => group.map(rowSnapshot).join(", "));
}
