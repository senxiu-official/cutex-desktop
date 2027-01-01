type OpenAgentSettings = (hostId: string, sessionId: string) => void;

let opener: OpenAgentSettings | null = null;

export function registerAgentSettings(open: OpenAgentSettings, signal: AbortSignal): void {
  opener = open;
  signal.addEventListener("abort", () => {
    if (opener === open) opener = null;
  }, { once: true });
}

export function agentSettingsOpener(): OpenAgentSettings | null {
  return opener;
}
