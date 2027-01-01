// Start / stop / restart / logs only for services cutex runs (`managed`); `external` and `static`
// ones answer 409 not_supervised, so their menus offer open / owner / delete only.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
import type { ServiceView } from "../src/shared/ipc";
import { serviceFailure, serviceMenu, serviceNoteValue, validateServiceNote } from "../src/renderer/src/lib/services";

const view = (runtime: ServiceView["runtime"]): ServiceView =>
  ({ slug: "web", displayName: "Web", host: "h", port: 26180, path: null, ownerCutexSessionId: null, projectId: null, runtime, createdAt: "", lastSeenAt: null, health: "reachable", url: "http://h:26180", localUrl: "http://127.0.0.1:26180", process: null }) as unknown as ServiceView;
const labels = (runtime: ServiceView["runtime"]) =>
  serviceMenu(view(runtime), (k) => k, () => {}, () => {}, "local").flatMap((e) => (e && typeof e === "object" && "label" in e ? [e.label] : []));

describe("service menu", () => {
  it("validates before closing the note editor and hides the original refusal", () => {
    for (const text of ["甲\n乙", "a\tb", "a\u0085b", "a\r\nb", "a\u2028b", "a\u2029b", "\u0000a"]) expect(validateServiceNote(k => k, text)).toBe("hostAction.singleLine");
    for (const text of ["", "  ", "甲乙", "甲乙\n", "\r\n甲乙\t", "\u0085甲乙\u0085"]) expect(validateServiceNote(k => k, text)).toBeNull();
    for (const raw of ["\u0085\t 甲 乙 \r\n", "  文本\n", " 前后空格 "]) expect(serviceNoteValue(raw)).toBe(raw);
    for (const blank of ["", " ", "\n \t", "\u0085"]) expect(serviceNoteValue(blank)).toBeNull();
    expect(serviceFailure(k => k, Error("service_not_found: /private"))).toBe("services.gone");
    const t = (key: string, vars?: Record<string, string | number>) => key === "actionFailure.refusalNotice" ? `declined: ${vars?.reason}`
      : key === "unknownCode.with" ? `${vars?.words} (${vars?.code})` : key;
    expect(serviceFailure(t, Error("invalid_request: note must be printable"))).toBe("declined: actionFailure.invalidRequest");
    expect(serviceFailure(t, Error("conflict: not_supervised: /private"))).toBe("declined: actionFailure.reasonUnknown (not_supervised)");
  });
  it("managed services can be stopped, restarted and show logs", () => {
    expect(labels("managed")).toEqual(expect.arrayContaining(["services.stop", "services.restart", "services.logs", "services.delete"]));
  });
  it.each(["external", "static"] as const)("%s services offer no start / stop / restart / logs, but can be deleted", (runtime) => {
    const l = labels(runtime);
    for (const k of ["services.stop", "services.start", "services.restart", "services.logs"]) expect(l).not.toContain(k);
    expect(l).toContain("services.delete");
  });
});
