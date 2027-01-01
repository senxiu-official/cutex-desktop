import { parseBrowserActionEvidence, type BrowserActionEvidence, type BrowserOperationResult, type BrowserPageNode } from "@cutex-desktop/browser-protocol";

export const ACTION_EVIDENCE_CAPABILITY = "browser-action-evidence-v1";

/** An invalid optional receipt must never change the outcome or expose an exception. */
export function validatedEvidence(raw: unknown): BrowserActionEvidence | undefined {
  if (raw === undefined) return;
  try {
    const evidence = parseBrowserActionEvidence(raw);
    if (Object.keys(evidence).length) return evidence;
  } catch { /* Drop the entire malformed receipt. */ }
}

/** A relay interrupt can win the race with the executor. Only keep mechanical facts
 * during execution. In particular the idempotency ledger must never hold form values. */
export function progressEvidence(raw: unknown): BrowserActionEvidence | undefined {
  const evidence = validatedEvidence(raw);
  if (!evidence) return;
  const { before: _before, after: _after, changed: _changed, ...facts } = evidence;
  return Object.keys(facts).length ? facts : undefined;
}

export function withoutControlState(node: BrowserPageNode): BrowserPageNode {
  const { checked, disabled, editable, selected, expanded, level, ...legacy } = node;
  return legacy;
}

/** Last-mile downgrade in case host capabilities changed while an action was pending. */
export function withoutActionEvidence(result: BrowserOperationResult): BrowserOperationResult {
  switch (result.kind) {
    case "tab.find":
    case "tab.snapshot":
      return { ...result, nodes: result.nodes.map(withoutControlState) };
    case "tab.act": {
      const { evidence, ...legacy } = result;
      return legacy;
    }
    case "tab.actBatch": {
      const steps = result.steps.map(step => {
        if (step.status === "not_run") return step;
        const { evidence, ...legacy } = step;
        return legacy;
      });
      const snapshot = result.snapshot;
      return { ...result, steps, ...(snapshot && { snapshot: { ...snapshot, nodes: snapshot.nodes.map(withoutControlState) } }) };
    }
    default: return result;
  }
}
