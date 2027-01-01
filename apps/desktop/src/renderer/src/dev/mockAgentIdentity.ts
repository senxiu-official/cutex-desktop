// ?identityEvents: cutex's agent identity events (r336, memory/identity_note.rs) in Eva's timeline, as the runtime
// receives them: `source = service / cutex-agent-identity`, `type = agent_identity`, passive, the text a header and one
// JSON line (a Director's routing guidance may follow). Each row says only the identity it carries (nothing is inferred
// about what changed): first turn, after a rename + appointment, a Profile switch, a re-send after compaction, fields this
// desktop does not know yet (nested too); a history projection without the delivery key; and an agent quoting the text
// (stays its message). SYNTHETIC preview items, not a capture.
const query = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
export const IDENTITY_SCENE = !!query?.has("identityEvents");

const identityText = (fields: Record<string, unknown>, guidance = "") =>
  `Current Cutex agent identity\n${JSON.stringify(fields)}${guidance ? `\n\n${guidance}` : ""}`;

const item = (id: string, body: Record<string, unknown>) => ({ type: "functionCallOutput", id, name: "external_event", namespace: "external", output: JSON.stringify(body), externalInputView: null });
const identity = (id: string, fields: Record<string, unknown>, guidance = "") =>
  item(id, { source: { kind: "service", id: "cutex-agent-identity" }, type: "agent_identity", delivery: "passive", text: identityText(fields, guidance) });

const project = { id: "cutex-e", name: "cutex-desktop" };
const sol = { name: "Sol", defaultModel: "gpt-5.5", defaultReasoning: "medium" };
const astra = { name: "Astra", defaultModel: "gpt-6.1-sol", defaultReasoning: "high" };
const first = { sessionId: "cutex.eva", name: "eva-draft", project, role: "member", profile: sol };
const director = { ...first, name: "Eva", role: "Director of project cutex-desktop" };
const GUIDANCE = "As Director, route member delegations with delegation_routing; members cannot see each other's queues.";

/** Eva's identity events, oldest first. */
export function identityItems(): unknown[] {
  if (!IDENTITY_SCENE) return [];
  return [
    identity("agent-identity-0001", first),
    identity("agent-identity-0002", director, GUIDANCE),
    identity("agent-identity-0003", { ...director, profile: astra }, GUIDANCE),
    identity("agent-identity-0004", { ...director, profile: astra }, GUIDANCE),
    identity("agent-identity-0005", { ...director, profile: { ...astra, future: { tier: "omega" } }, workspace: "D:/Apps/cutex-desktop" }, GUIDANCE),
    item("agent-identity-0006", { source: { kind: "service", id: "cutex-agent-identity" }, type: "agent_identity", text: identityText({ ...director, profile: astra }) }),
    item("x-identity-quote", { source: { kind: "agent", id: "mika" }, type: "message", text: identityText({ ...director, name: "Mika", role: "Director of project cutex-desktop" }) }),
  ];
}
