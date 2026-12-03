import { Component, type MutableRefObject, type ReactNode } from "react";
import type { PrependAnchor } from "../lib/readingAnchor";

/**
 * Keeps the row being read in place when the timeline's render window widens (lib/allTurnsFill). The row is noted in
 * React's snapshot phase, right before the commit changes the DOM, and put back right after it: a window widened in a
 * transition renders in slices, and the owner may scroll meanwhile, so noting it when the update was asked for would
 * put back an old position. Only a widening that asked for it (`pending`) is anchored: a jump to a turn widens the
 * window too, and scrolls by itself.
 */
export class PrependSnapshot extends Component<{ limit: number; pending: MutableRefObject<boolean>; anchor: PrependAnchor | null; children: ReactNode }> {
  override getSnapshotBeforeUpdate(prev: { limit: number }): boolean {
    if (prev.limit === this.props.limit || !this.props.pending.current) return false;
    this.props.anchor?.before();
    return true;
  }

  override componentDidUpdate(_prev: unknown, _state: unknown, anchored: boolean): void {
    if (!anchored) return;
    this.props.pending.current = false;
    this.props.anchor?.after();
  }

  override render(): ReactNode {
    return this.props.children;
  }
}
