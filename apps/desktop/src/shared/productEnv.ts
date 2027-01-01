// Read one option at its point of use. Never rewrite process.env or mirror
// environment entries into child processes. An explicit empty value wins.
type Environment = Readonly<Record<string, string | undefined>>;

export function desktopEnv(env: Environment, suffix: string): string | undefined {
  return env[`TETHYS_UNE_DESKTOP_${suffix}`] ?? env[`CUTEX_DESKTOP_${suffix}`];
}

export function coreEnv(env: Environment, suffix: string): string | undefined {
  return env[`TETHYS_UNE_${suffix}`] ?? env[`CUTEX_${suffix}`];
}
