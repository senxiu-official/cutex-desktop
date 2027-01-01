import { resolve } from "node:path";
import { expect, it } from "vitest";
import { desktopEnv, coreEnv } from "../src/shared/productEnv";
import { testModuleArguments } from "../src/main/testModulePreset";

it("selects one value at a time, including explicit empty, without copying either namespace", () => {
  for (const [key, prefix, read] of [
    ["USER_DATA", "DESKTOP_", desktopEnv], ["HOME", "", coreEnv], ["MANAGEMENT_URL", "", coreEnv],
  ] as const) {
    const next = `TETHYS_UNE_${prefix}${key}`, old = `CUTEX_${prefix}${key}`;
    expect(read({}, key)).toBeUndefined();
    expect(read({ [old]: "legacy" }, key)).toBe("legacy");
    for (const value of ["", "new", "legacy"]) {
      const env = Object.freeze({ [old]: "legacy", [next]: value });
      expect(read(env, key)).toBe(value);
    }
  }
  expect(desktopEnv({ TETHYS_UNE_HOME: "/core" }, "HOME")).toBeUndefined();
  expect(coreEnv({ TETHYS_UNE_DESKTOP_HOME: "/desktop" }, "HOME")).toBeUndefined();
});

it("keeps test modules gated on an unpackaged, multi-instance, separate userData", () => {
  const original = resolve("Cutex");
  const legacy = { CUTEX_DESKTOP_MULTI_INSTANCE: "1", CUTEX_DESKTOP_USER_DATA: resolve("test"), CUTEX_DESKTOP_TEST_MODULES: "all" };
  const renamed = { TETHYS_UNE_DESKTOP_MULTI_INSTANCE: "1", TETHYS_UNE_DESKTOP_USER_DATA: resolve("test"), TETHYS_UNE_DESKTOP_TEST_MODULES: "all" };
  const args = testModuleArguments(false, original, legacy);
  expect(args).toHaveLength(1);
  expect(testModuleArguments(false, original, renamed)).toEqual(args);
  expect(testModuleArguments(true, original, renamed)).toEqual([]);
  expect(testModuleArguments(false, original, { ...legacy, TETHYS_UNE_DESKTOP_USER_DATA: original })).toEqual([]);
  expect(testModuleArguments(false, original, { ...legacy, TETHYS_UNE_DESKTOP_MULTI_INSTANCE: "" })).toEqual([]);
});
