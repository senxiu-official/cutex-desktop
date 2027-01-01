// 这些词是什么意思 (./Concepts): the eleven words and where each one is. Kept out of the component file (Fast Refresh).
import type { MessageKey } from "../../i18n";
import { guideById, replayGuide } from "../../lib/guides";
import { openSide } from "../../lib/sideOpen";
import { useApp } from "../../store";
import type { ItemId } from "../types";

export type ConceptId = "project" | "director" | "delegation" | "next" | "shelf" | "todo" | "account" | "runtime" | "assistant" | "service" | "identity";

export type ConceptWhere =
  | { kind: "guide"; id: string }
  | { kind: "settings"; page: string }
  | { kind: "page"; page: `${string}.${string}` }
  | { kind: "side"; item: string };

/** The eleven words, in the order a newcomer meets them, and where each one is. */
export const CONCEPTS: readonly { id: ConceptId; term: MessageKey; text: MessageKey; where: ConceptWhere }[] = [
  { id: "project", term: "start.concepts.project.term", text: "start.concepts.project.text", where: { kind: "guide", id: "tip.project" } },
  { id: "director", term: "start.concepts.director.term", text: "start.concepts.director.text", where: { kind: "guide", id: "tip.project" } },
  { id: "delegation", term: "start.concepts.delegation.term", text: "start.concepts.delegation.text", where: { kind: "guide", id: "tip.delegation" } },
  { id: "next", term: "start.concepts.next.term", text: "start.concepts.next.text", where: { kind: "guide", id: "panel.conversation" } },
  { id: "shelf", term: "start.concepts.shelf.term", text: "start.concepts.shelf.text", where: { kind: "guide", id: "panel.shelf" } },
  { id: "todo", term: "start.concepts.todo.term", text: "start.concepts.todo.text", where: { kind: "side", item: "conversation.agentView" } },
  { id: "account", term: "start.concepts.account.term", text: "start.concepts.account.text", where: { kind: "settings", page: "profiles" } },
  { id: "runtime", term: "start.concepts.runtime.term", text: "start.concepts.runtime.text", where: { kind: "settings", page: "runtime" } },
  { id: "assistant", term: "start.concepts.assistant.term", text: "start.concepts.assistant.text", where: { kind: "page", page: "personal-assistants.page" } },
  { id: "service", term: "start.concepts.service.term", text: "start.concepts.service.text", where: { kind: "guide", id: "tip.service" } },
  { id: "identity", term: "start.concepts.identity.term", text: "start.concepts.identity.text", where: { kind: "settings", page: "browser" } },
];

/** Whether 在哪 can show something now: an anchored tip only while its anchor is on screen. */
export function whereAvailable(where: ConceptWhere, doc: Document | null): boolean {
  if (where.kind !== "guide") return true;
  const guide = guideById(where.id);
  if (!guide) return false;
  if (guide.kind !== "tip" || !guide.anchor) return true;
  return !!doc?.querySelector(guide.anchor);
}

export function goToConcept(where: ConceptWhere): void {
  const app = useApp.getState();
  if (where.kind === "guide") replayGuide(where.id);
  else if (where.kind === "settings") app.openSettings(where.page);
  else if (where.kind === "page") app.openPage(where.page);
  else openSide(where.item as ItemId, {}, { focus: true, reveal: true });
}
