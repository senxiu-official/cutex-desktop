import { expect, it } from "vitest";
import { noteErrorText } from "../src/renderer/src/modules/notes/errors";

it("distinguishes a missing route, deleted note, changed draft and lost reply", () => {
  const words = (error: string, editing = false) => noteErrorText(error, k => k, editing ? "edit" : "read");
  expect(words("note_not_found: note does not exist")).toBe("notes.missing");
  expect(words("route_not_found: /v2/notes")).toBe("notes.unsupportedHost");
  expect(words("404 Not Found")).toBe("notes.unsupportedHost");
  expect(words("note_revision_conflict: /private", true)).toBe("notes.conflict");
  expect(words("note_revision_conflict: /private")).toBe("toolError.revision_conflict");
  expect(words("cutex management API unreachable at mock://host")).toBe("hostAction.unreachable");
  expect(words("socket closed /private", true)).toBe("actionFailure.uncertain");
  expect(words("")).toBeNull();
});
