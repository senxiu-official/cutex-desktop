export const DESKTOP_INSTALL_TIERS = {
  core: ["projects", "approvals", "runtimes", "backend-upgrade", "updater", "shell", "conversation", "connection", "agent-config", "start", "archive", "storage"],
  integrated: ["task-service", "runtime-packages", "notifications", "mention-grants", "about", "onboarding", "host-maintenance"],
  retired: ["project-board"],
  standard: ["delegations", "subagents", "goal", "plan", "background-terminals", "alarms", "workspace", "diff", "terminal", "artifacts", "agent-bus", "owner-notify", "usage"],
  optional: [
    "quick-chats", "session-search", "thread-search", "notes", "bookmarks", "message-popout", "quota-alerts", "working-indicator",
    "chat-bubbles", "intro", "status-capsule", "desk-pet", "jobs", "nci", "baidu-pan", "workflows", "remote-copies", "side-chat",
    "service-notify", "services", "agenda", "member-requests", "safety-grants", "profile-scope", "owner-variables", "feature-profiles",
    "input-refinement", "claude-accounts", "kimi-accounts", "codex-config", "peers", "remote-access", "proxy", "users", "profile-import",
    "quick-switch", "project-view", "personal-assistants", "work-modes", "browser", "whatsapp", "home", "running-agents", "world-clock",
  ],
  diagnostics: ["perf-log"],
} as const;

export type DesktopInstallPreset = "slim" | "standard" | "custom";
export const TEST_MODULE_ARGS = { standard: "--cutex-test-modules=standard", all: "--cutex-test-modules=all" } as const;
export type DesktopTestPreset = keyof typeof TEST_MODULE_ARGS;

export function desktopTestPreset(argv: readonly string[]): DesktopTestPreset | undefined {
  if (argv.includes(TEST_MODULE_ARGS.standard)) return "standard";
  if (argv.includes(TEST_MODULE_ARGS.all)) return "all";
  return undefined;
}

export const DESKTOP_CHOICES: readonly string[] = [
  ...DESKTOP_INSTALL_TIERS.standard, ...DESKTOP_INSTALL_TIERS.optional, ...DESKTOP_INSTALL_TIERS.diagnostics,
];
export const DESKTOP_REQUIREMENTS = new Map<string, readonly string[]>([
  ["nci", ["jobs"]], ["whatsapp", ["browser"]], ["running-agents", ["home"]], ["world-clock", ["home"]],
]);

export function desktopSelection(preset: DesktopInstallPreset, custom: readonly string[] = []): string[] {
  const requested = new Set<string>(preset === "custom" ? custom : preset === "standard" ? DESKTOP_INSTALL_TIERS.standard : []);
  const ordered = new Set<string>();
  function add(id: string) {
    if (ordered.has(id)) return;
    for (const prerequisite of DESKTOP_REQUIREMENTS.get(id) ?? []) add(prerequisite);
    ordered.add(id);
  }
  for (const id of DESKTOP_CHOICES) if (requested.has(id)) add(id);
  return [...ordered];
}
