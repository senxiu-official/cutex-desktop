import { MAX_FIND_RESULTS, MAX_SNAPSHOT_NODES, ProtocolError, type BrowserLocatorMatch, type BrowserLocatorQuery } from '@cutex-desktop/browser-protocol';
import { LOCATE } from './locator-page.js';
import { SCROLL_INTO_VIEW } from './page-functions.js';
import type { SnapshotNode } from './limits.js';
import { controlState } from './evidence.js';

type Json = Record<string, any>;
export interface LocatorWorld {
  frameId: string; executionContextId: number; group: string;
  includeState?: boolean;
  send(method: string, params: Json, scroll?: boolean): Promise<Json>;
  release(group: string): void;
}
export interface LocatorBinding {
  query: BrowserLocatorQuery;
  position?: number[];
  fileOnly?: boolean;
}
interface Sample {
  fileInput?: boolean;
  count: number; nodes: Omit<SnapshotNode, 'ref'>[]; frames?: boolean;
  visible?: boolean; enabled?: boolean; anyVisible?: boolean; anyEnabled?: boolean;
  text?: string; blocker?: BrowserLocatorMatch['blocker'];
  position?: number[]; backendNodeId?: number; reason?: BrowserLocatorMatch['reason']; scrolled?: boolean;
}
const limit = (): Sample => ({ count: 0, nodes: [], reason: 'limit' });
const malformed = () => new ProtocolError('transport_error', 'Invalid locator inspection');
const normalize = (s: string) => s.replace(/\s+/gu, ' ').trim();
const samePosition = (a?: number[], b?: number[]) => !!a && !!b && a.length === 6 && a.every((v, i) => v === b[i]);

// Chromium computes roles and accessible names (including labels and aria-labelledby).
// Bridge only matching main-frame DOM handles into the private world, never AX values.
async function roles(world: LocatorWorld, query: BrowserLocatorQuery) {
  const requested = query.locator.flatMap((step, i) => step.by === 'role' ? [{ step, i }] : []);
  const candidates = new Map<number, { role: string; steps: number[] }>();
  if (requested.length) {
    const tree = await world.send('Accessibility.getFullAXTree', { frameId: world.frameId });
    if (!Array.isArray(tree.nodes)) throw malformed();
    if (tree.nodes.length > MAX_SNAPSHOT_NODES) return;
    for (const node of tree.nodes as Json[]) {
      const id = node.backendDOMNodeId, role = node.role?.value;
      if (node.ignored || !Number.isSafeInteger(id) || id <= 0 || typeof role !== 'string' ||
        node.frameId && node.frameId !== world.frameId) continue;
      const steps = requested.filter(({ step }) => {
        if (role !== step.value) return false;
        if (step.name === undefined) return true;
        const name = normalize(String(node.name?.value ?? '')), wanted = normalize(step.name);
        return !!wanted && (step.exact ? name === wanted : name.toLowerCase().includes(wanted.toLowerCase()));
      }).map(({ i }) => i);
      if (steps.length) candidates.set(id, { role, steps });
      if (candidates.size > 512) return;
    }
  }
  const argumentsForRoles: { objectId: string }[] = [];
  for (const backendNodeId of candidates.keys()) {
    let resolved: Json;
    try {
      resolved = await world.send('DOM.resolveNode', { backendNodeId, executionContextId: world.executionContextId, objectGroup: world.group });
    } catch (error) {
      // A re-render can remove an AX node between inspection and resolution. Discard
      // the entire sample so a missing candidate never makes a sibling unique.
      if (error instanceof ProtocolError && error.code === 'transport_error') return null;
      throw error;
    }
    const { object } = resolved;
    if (!object?.objectId || object.subtype !== 'node') return null;
    argumentsForRoles.push({ objectId: object.objectId });
  }
  return [{ value: [...candidates.values()] }, ...argumentsForRoles];
}

async function sample(world: LocatorWorld, query: BrowserLocatorQuery, allowScroll: boolean): Promise<Sample> {
  const { executionContextId, group: objectGroup, send } = world;
  try {
    const candidates = await roles(world, query);
    if (candidates === null) return { count: 0, nodes: [], reason: 'unstable' };
    if (!candidates) return limit();
    const handle = await send('Runtime.callFunctionOn', { executionContextId, objectGroup, functionDeclaration: LOCATE,
      arguments: [{ value: world.includeState ? { ...query, includeState: true } : query }, ...candidates], returnByValue: false });
    const objectId = handle.result?.objectId;
    if (!objectId || handle.exceptionDetails) throw malformed();
    const reply = await send('Runtime.callFunctionOn', { objectId, functionDeclaration: 'function() { return this.summary; }', returnByValue: true });
    const value = reply.result?.value;
    if (reply.exceptionDetails || !value) throw malformed();
    if (value.limit === true) return limit();
    if (!Number.isSafeInteger(value.count) || value.count < 0 || value.count > MAX_SNAPSHOT_NODES ||
      !Array.isArray(value.nodes) || value.nodes.length !== Math.min(MAX_FIND_RESULTS, value.count) ||
      value.nodes.some((node: Json) => typeof node?.role !== 'string' || typeof node.name !== 'string')) throw malformed();
    // Project only the fixed observation fields. Neither a page value nor a ref
    // supplied by a transport may be published as a candidate.
    const base = { count: value.count, frames: value.frames === true,
      nodes: value.nodes.map((node: Json) => ({ role: node.role, name: node.name,
        ...(world.includeState && controlState(node.properties)), ...(node.truncated === true && { truncated: true }) })) };
    if (value.count !== 1) return { ...base, anyEnabled: value.anyEnabled === true, anyVisible: value.anyVisible === true };
    if (typeof value.visible !== 'boolean' || typeof value.enabled !== 'boolean' ||
      value.position && (!Array.isArray(value.position) || value.position.length !== 6 || !value.position.every(Number.isFinite))) throw malformed();
    const selected = await send('Runtime.callFunctionOn', { objectId, objectGroup,
      functionDeclaration: 'function() { return this.target; }', returnByValue: false });
    const target = selected.result?.objectId;
    if (!target || selected.result.subtype !== 'node' || selected.exceptionDetails) throw malformed();
    const { node } = await send('DOM.describeNode', { objectId: target, depth: 0 });
    if (node?.nodeType !== 1 || !Number.isSafeInteger(node.backendNodeId) || node.backendNodeId <= 0) throw malformed();
    if (allowScroll && query.state === 'actionable' && value.visible && value.enabled &&
      (value.reason === 'outside_viewport' || value.reason === 'covered')) {
      // Only the unique, still-connected target can scroll. Never send pointer/keyboard input here.
      const result = await send('Runtime.callFunctionOn', { objectId: target, functionDeclaration: SCROLL_INTO_VIEW, returnByValue: true }, true);
      if (result.exceptionDetails || !result.result?.value?.ok) return { count: 0, nodes: [], reason: 'unstable', scrolled: true };
    }
    const { visible, enabled, reason, position, text, blocker } = value;
    return { ...base, visible, enabled, reason, position, text, backendNodeId: node.backendNodeId, fileInput: value.fileInput === true,
      ...(blocker && { blocker: { role: blocker.role, name: blocker.name } }) };
  } finally { world.release(objectGroup); }
}

// Re-evaluate even after an approval. A ref never follows replacement nodes, a new nth
// sibling or a newly ambiguous result. Rebinding always needs another explicit find.
export async function verifyLocator(world: LocatorWorld, binding: LocatorBinding, backendNodeId: number) {
  const current = await sample(world, binding.query, false);
  if (current.reason === 'limit' || current.count !== 1 || current.backendNodeId !== backendNodeId ||
    (binding.fileOnly ? !current.fileInput : !current.visible) ||
    binding.query.state === 'enabled' && !current.enabled ||
    binding.position && !samePosition(current.position, binding.position))
    throw new ProtocolError('stale_ref', 'Locator changed before dispatch. Find the target again.');
}

function evaluate(query: BrowserLocatorQuery, current: Sample, previous?: Sample): Pick<BrowserLocatorMatch, 'matched' | 'reason'> {
  const { count, visible, enabled, anyVisible, anyEnabled, reason } = current;
  const no = (reason?: BrowserLocatorMatch['reason']) => ({ matched: false, ...(reason && { reason }) });
  const yes = { matched: true };
  // LOCATE filters the full source before clipping diagnostic names. Only a
  // missing candidate or an incomplete scan prevents a count-based decision.
  if (reason === 'limit' || count > current.nodes.length) return no('limit');
  if (reason === 'unstable') return no(reason);
  if (!count) return query.state === 'detached' || query.state === 'hidden' ? yes : no('not_found');
  if (count > 1 && (query.strict !== false || query.state === 'actionable')) return no('ambiguous');
  switch (query.state) {
    case 'detached': return no();
    case 'hidden': return visible || anyVisible ? no() : yes;
    case 'visible': return visible || anyVisible ? yes : no('hidden');
    case 'enabled': return enabled || anyEnabled ? yes : no('disabled');
    case 'actionable':
      if (!visible) return no('hidden');
      if (!enabled) return no('disabled');
      if (reason) return no(reason);
      return current.backendNodeId === previous?.backendNodeId && samePosition(current.position, previous?.position) ? yes : no('unstable');
    default: return yes;
  }
}

export async function waitForLocator(getWorld: () => Promise<LocatorWorld>, query: BrowserLocatorQuery, start: number, deadline: number,
  now: () => number, pause: (ms: number) => Promise<void>) {
  let previous: Sample | undefined, current = limit(), scrolled = false;
  let decision = evaluate(query, current);
  for (;;) {
    try {
      current = await sample(await getWorld(), query, !scrolled);
    } catch (error) {
      if (!(error instanceof ProtocolError && error.code === 'deadline_exceeded' && now() >= deadline)) throw error;
      break;
    }
    decision = evaluate(query, current, previous);
    if (current.scrolled || current.reason === 'outside_viewport' || current.reason === 'covered') scrolled = true;
    const remaining = deadline - now();
    // No state = one immediate observation. Keep layout samples apart even on throttled
    // background pages where animation frames may never arrive.
    if (!query.state || decision.matched || decision.reason === 'limit' || remaining <= 0) break;
    const interval = decision.reason === 'unstable' ? 32 : 60;
    await pause(Math.min(interval, remaining));
    if (now() >= deadline) break;
    previous = current;
  }
  const { count, visible, enabled, text, blocker, nodes, frames, backendNodeId, position } = current;
  const match: BrowserLocatorMatch = { count, ...decision, elapsedMs: Math.max(0, Math.floor(now() - start)),
    ...(count === 1 && { visible, enabled }),
    ...(count === 1 && visible && text && { text }), ...(decision.reason === 'covered' && blocker && { blocker }) };
  const fileOnly = !visible && current.fileInput && query.state === 'enabled' && query.strict !== false;
  const binding = match.matched && count === 1 && (visible || fileOnly) && query.state !== 'hidden' && backendNodeId ?
    { backendNodeId, locator: { query, position, ...(fileOnly && { fileOnly: true }) } } : undefined;
  return { match, nodes, frames, binding };
}
