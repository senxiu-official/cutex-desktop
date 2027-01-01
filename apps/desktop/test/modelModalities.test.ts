import { describe, expect, it } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import { agentsByModelRow, modalitiesAllowImages } from "../src/renderer/src/lib/modelModalities";
import { modelDraft } from "../src/renderer/src/lib/profileModels";

describe("modalitiesAllowImages (owner 2026-12-11: unknown modalities do not block images)", () => {
  it("allows when the list is absent or empty; the runtime decides", () => {
    expect(modalitiesAllowImages(undefined)).toBe(true);
    expect(modalitiesAllowImages(null)).toBe(true);
    expect(modalitiesAllowImages([])).toBe(true);
  });
  it("blocks only an explicit list without image", () => {
    expect(modalitiesAllowImages(["text"])).toBe(false);
    expect(modalitiesAllowImages(["text", "image"])).toBe(true);
  });
  it("lets DSH before the agent exists require cutex's word", () => {
    expect(modalitiesAllowImages([], false)).toBe(false);
    expect(modalitiesAllowImages(undefined, false)).toBe(false);
    expect(modalitiesAllowImages(["text", "image"], false)).toBe(true);
  });
});

describe("modelDraft", () => {
  it("leaves unknown modalities unset so a save does not make the row text-only", () => {
    const row = { id: "deepseek-flash", inputModalities: [], supportedReasoningEfforts: [], defaultReasoningEffort: null } as unknown as Parameters<typeof modelDraft>[0];
    expect("inputModalities" in modelDraft(row)).toBe(false);
    const known = { ...row!, inputModalities: ["text"] } as Parameters<typeof modelDraft>[0];
    expect(modelDraft(known).inputModalities).toEqual(["text"]);
  });
});

describe("agentsByModelRow", () => {
  const session = (id: string, profile: string, model: string | null, live?: string): SessionResource =>
    ({ cutexSessionId: id, displayName: id, profile, runtime: live ? { threadSettings: { model: live } } : null, runtimeDefaults: model ? { model } : null }) as unknown as SessionResource;
  it("files each agent of the Profile under the row it runs now, live model first", () => {
    const users = agentsByModelRow(
      [session("a", "Birch", "deepseek-flash"), session("b", "Birch", "deepseek-flash", "deepseek-v4-flash"), session("c", "other", "deepseek-flash"), session("d", "p-1", "unlisted")],
      { id: "p-1", name: "Birch" },
      ["deepseek-flash", "deepseek-v4-flash"],
    );
    expect(users.get("deepseek-flash")?.map((s) => s.cutexSessionId)).toEqual(["a"]);
    expect(users.get("deepseek-v4-flash")?.map((s) => s.cutexSessionId)).toEqual(["b"]);
    expect(users.size).toBe(2);
  });
});
