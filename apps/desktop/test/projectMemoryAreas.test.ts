// cutex project-memory-index-v2 frontmatter (shared/projectMemory): `metadata.areas` (`[a, b]` or `a, b`) and
// `metadata.review` read and written in place, unknown keys and an untouched file kept byte for byte, an older
// editor (no areas in its draft) never rewriting them, and a save that leaves the generated MEMORY.md alone.
import { describe, expect, it, vi } from "vitest";
import { memoryDraftProblems, parseAreas, parseMemory, saveMemoryEntry, serializeMemory } from "../src/shared/projectMemory";

const file = (meta: string) => `---\nname: demo\ndescription: Demo\nmetadata:\n  type: project\n${meta}  owner-note: keep\n---\n\nBody\n`;

describe("areas and review", () => {
  it("reads both area forms and the review date", () => {
    expect(parseAreas("[browser, testing]")).toEqual(["browser", "testing"]);
    expect(parseAreas("browser, 'testing' # note")).toEqual(["browser", "testing"]);
    const d = parseMemory(file("  areas: [browser, infra]\n  review: 2027-01-15\n"));
    expect(d).toMatchObject({ type: "project", areas: ["browser", "infra"], review: "2027-01-15" });
  });

  it("an unchanged file is written back byte for byte (CRLF too)", () => {
    const text = file("  areas: [browser]\n").replaceAll("\n", "\r\n");
    expect(serializeMemory(parseMemory(text))).toBe(text);
  });

  it("adds areas after type and review after areas, keeping other keys", () => {
    const d = parseMemory(file(""));
    const out = serializeMemory({ ...d, areas: ["browser", "testing"], review: "2027-02-02" });
    expect(out).toContain("metadata:\n  type: project\n  areas: browser, testing\n  review: 2027-02-02\n  owner-note: keep\n");
  });

  it("changes and removes them in place", () => {
    const d = parseMemory(file("  areas: [browser]\n  review: 2027-01-15\n"));
    expect(serializeMemory({ ...d, areas: ["infra"] })).toContain("  areas: infra\n  review: 2027-01-15\n");
    const cleared = serializeMemory({ ...d, areas: [], review: null });
    expect(cleared).not.toMatch(/areas:|review:/);
    expect(cleared).toContain("owner-note: keep");
  });

  it("an older editor (no areas / review in its draft) leaves them as written", () => {
    const d = parseMemory(file("  areas: [browser]\n  review: 2027-01-15\n"));
    const out = serializeMemory({ ...d, description: "Changed", areas: undefined, review: undefined });
    expect(out).toContain("  areas: [browser]\n  review: 2027-01-15\n");
  });

  it("without a metadata block one is added", () => {
    const d = parseMemory("---\nname: demo\ndescription: Demo\ntype: project\n---\n\nBody\n");
    expect(serializeMemory({ ...d, areas: ["browser"] })).toContain("type: project\nmetadata:\n  areas: browser\n---");
  });

  it("checks: at most 3 kebab slugs and a real date", () => {
    const d = { ...parseMemory(file("")), areas: ["a", "b", "c", "d"], review: "2027-02-30" };
    expect(memoryDraftProblems(d)).toEqual(["areas", "review"]);
    expect(memoryDraftProblems({ ...d, areas: ["Bad Slug"], review: "2027-02-28" })).toEqual(["areas"]);
  });
});

describe("saving on a host whose MEMORY.md is generated", () => {
  it("writes only the topic", async () => {
    const api = {
      projectMemory: vi.fn(),
      projectMemoryWrite: vi.fn(async (_p: string, f: string) => ({ ok: true as const, file: f, revision: "r2", indexUpdated: true })),
      projectMemoryDelete: vi.fn(),
    };
    const draft = { ...parseMemory(file("")), areas: ["browser"] };
    const r = await saveMemoryEntry(api, "p", { file: "demo.md", draft, baseRevision: "r1", prev: { name: "demo", description: "Demo" }, generatedIndex: true });
    expect(r).toEqual({ ok: true, revision: "r2", indexError: null });
    expect(api.projectMemoryWrite).toHaveBeenCalledTimes(1);
    expect(api.projectMemory).not.toHaveBeenCalled();
  });
});
