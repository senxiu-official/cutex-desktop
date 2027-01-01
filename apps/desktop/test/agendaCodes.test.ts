// The agenda refusals the desktop explains (lib/agendaCodes): r332's attach codes have their own words in zh-CN and
// en; any other code stays unexplained, so the caller shows the host's message with the raw code.
import { describe, expect, it } from "vitest";
import { refusalKey } from "../src/renderer/src/lib/agendaCodes";
import { zhCN as zh } from "../src/renderer/src/modules/agenda/i18n";
import { en } from "../src/renderer/src/modules/agenda/i18n.en";

describe("agenda refusal codes", () => {
  it("r332 attach: agenda_not_found, agenda_delegation_unavailable, agenda_delegation_project_unknown", () => {
    for (const code of ["agenda_not_found", "agenda_delegation_unavailable", "agenda_delegation_project_unknown", "agenda_artifact_unavailable"]) {
      const key = refusalKey(code)!;
      expect(key).toBe(`agenda.code.${code}`);
      expect((zh as Record<string, string>)[key]).toBeTruthy();
      expect((en as Record<string, string>)[key]).toBeTruthy();
    }
    // An older delegation: why, and what to do instead.
    expect((zh as Record<string, string>)["agenda.code.agenda_delegation_project_unknown"]).toContain("参考");
  });
  it("unknown codes are not explained (the caller shows the host's message and the code)", () => {
    expect(refusalKey("agenda_teleported")).toBeNull();
    expect(refusalKey("not_found")).toBeNull();
  });
});
