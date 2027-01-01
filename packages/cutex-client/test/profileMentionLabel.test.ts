// What a profile reference reads as (mentions/profileMentions): shared by the desktop's chip and the phone's bubble.
import { describe, expect, it } from "vitest";
import { findMentionProfile, profileMentionLabel, profileMentionTokens, shortProfileRef } from "../src/mentions";

describe("profile reference labels", () => {
  const profiles = [{ id: "0f8e1a2b-1111-2222-3333-444455556666", name: "Demo" }, { id: "p-2", name: "Ceobe" }];

  it("short refs: a UUID's start, a long name's start, a short name as it is", () => {
    expect(shortProfileRef("0f8e1a2b-1111-2222-3333-444455556666")).toBe("0f8e1a2b…");
    expect(shortProfileRef("a".repeat(30))).toBe(`${"a".repeat(20)}…`);
    expect(shortProfileRef("Demo")).toBe("Demo");
  });

  it("finds by ID first, then by name", () => {
    expect(findMentionProfile(profiles, "p-2")?.name).toBe("Ceobe");
    expect(findMentionProfile(profiles, "Demo")?.id).toBe(profiles[0]!.id);
    expect(findMentionProfile(profiles, "nope")).toBeNull();
    expect(findMentionProfile(null, "p-2")).toBeNull();
  });

  it("the current name by ID, else the written name, else a short ref; model and level follow", () => {
    const [token] = profileMentionTokens('[profile: "p-2", name: "Old", model: "opus", effort: "high"]');
    expect(profileMentionLabel(token!, profiles[1]!).label).toBe("Ceobe · opus · high");
    expect(profileMentionLabel(token!, null, (e) => (e === "high" ? "高" : e)).label).toBe("Old · opus · 高");
    const [bare] = profileMentionTokens('[profile: "0f8e1a2b-1111-2222-3333-444455556666"]');
    expect(profileMentionLabel(bare!, null)).toEqual({ name: "0f8e1a2b…", label: "0f8e1a2b…" });
    const [model] = profileMentionTokens('[model: "gpt-5.5", effort: "low"]');
    expect(profileMentionLabel(model!, null)).toEqual({ name: null, label: "gpt-5.5 · low" });
  });

  it("the model reads through the caller's names (the desktop's display names), never changing the reference", () => {
    const raw = '[profile: "p-2", model: "claude-opus-5-5", effort: "high"]';
    const [token] = profileMentionTokens(raw);
    const names: Record<string, string> = { "claude-opus-5-5": "Opus 5.5" };
    expect(profileMentionLabel(token!, profiles[1]!, (e) => e, (m) => names[m] ?? m).label).toBe("Ceobe · Opus 5.5 · high");
    // An empty name falls back to the id; a model-only reference too.
    expect(profileMentionLabel(token!, profiles[1]!, (e) => e, () => "").label).toBe("Ceobe · claude-opus-5-5 · high");
    const [model] = profileMentionTokens('[model: "claude-opus-5-5"]');
    expect(profileMentionLabel(model!, null, (e) => e, (m) => names[m] ?? m).label).toBe("Opus 5.5");
    expect(token!.model).toBe("claude-opus-5-5");
  });
});
