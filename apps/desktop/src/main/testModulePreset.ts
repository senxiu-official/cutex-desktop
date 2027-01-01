import { desktopEnv } from "../shared/productEnv";
import { isAbsolute, relative } from "node:path";
import { TEST_MODULE_ARGS } from "../shared/desktopInstall";

export function testModuleArguments(packaged: boolean, defaultUserData: string, env: Readonly<Record<string, string | undefined>>): string[] {
  const preset = desktopEnv(env, "TEST_MODULES");
  const userData = desktopEnv(env, "USER_DATA");
  if (packaged || desktopEnv(env, "MULTI_INSTANCE") !== "1" || !userData || !isAbsolute(userData) || !relative(defaultUserData, userData)) return [];
  return preset === "standard" || preset === "all" ? [TEST_MODULE_ARGS[preset]] : [];
}
