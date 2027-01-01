import { describe, expect, it } from "vitest";
import { legacyTurnAccessFailure, readTurnFailureKind } from "../src/turnFailure";

describe("terminal failureKind", () => {
  it("does not guess a region, sign-in method or model from old status text", () => {
    expect(legacyTurnAccessFailure("API Error: 403 Forbidden")).toBe("provider_refused");
    expect(legacyTurnAccessFailure("unexpected status 401 Unauthorized")).toBe("auth_invalid");
    expect(legacyTurnAccessFailure("unexpected status 404 Not Found")).toBeNull();
    expect(legacyTurnAccessFailure("file 401 not found")).toBeNull();
  });
  it("keeps old, malformed and future hosts distinct from recognized codes", () => {
    for (const error of [undefined, [], null, "auth_invalid", { message: "401" }, { failureKind: null }])
      expect(readTurnFailureKind(error)).toBeNull();
    for (const failureKind of ["constructor", "future", "AUTH_INVALID", 401, {}, ["network"], true])
      expect(readTurnFailureKind({ failureKind })).toBe("unknown");
    expect(readTurnFailureKind({ failureKind: "provider_refused", codexErrorInfo: "unauthorized" })).toBe("provider_refused");
  });
});
