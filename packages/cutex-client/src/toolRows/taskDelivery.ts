// What a task delivery's bubble shows (owner 2026-12-05, desktop gallery P6): the words the coordinator wrote, not the
// model-facing protocol around them. cutex's task service (removed in r219) wrapped them as
// 「Message Type: TASK_SERVICE_ASSIGNMENT … Summary:\n<words>\nOpaque Contract: …」 (`Payload:` / `Decision Reference:` in
// other versions); a 「[task … · assignment …] from …」 first line is dropped too. Nothing left: the view's title.
// Shared by the desktop (lib/taskRows taskDeliveryBody) and the phone. Pure.

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

export function taskDeliveryText(text: string, data: Record<string, unknown>): string {
  const section = /(?:^|\n)(?:Summary|Payload|Decision Reference):\n([\s\S]*?)(?:\nOpaque Contract:\n[\s\S]*)?$/.exec(text);
  const words = section ? section[1]! : text.replace(/^\[task [^\]\n]*\][^\n]*\n+/, "");
  const header = /^Message Type: TASK_SERVICE_/.test(words);
  const shown = header ? "" : words.trim();
  return shown || str(data.title) || str(data.decisionReference) || text;
}
