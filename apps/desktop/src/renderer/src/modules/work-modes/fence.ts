// The precondition every 构筑 write carries (management contract v4 §2: expectedRevision, expectedRoster,
// expectedDirectorEpoch — the whole fence of a change command). It is captured once, when the owner sees what the
// write does, and sent as it was:
//   - 切换 / 关闭 / 恢复这一版: the head its effect was computed on (switching.pickSwitch → runSwitch);
//   - 保存并启用: the head the draft's effect was computed on; its activation: what that save alone leaves (afterOwnWrite);
//   - 保存 and 新建构筑: the head shown when it was clicked;
//   - 撤销: what the switch it reverses left (afterOwnWrite of that switch's own fence and receipt).
// No write takes the latest head at send time (store.change refuses a write without one; test/workModesFence.test.ts
// lists every write entry). The host refuses a fence that no longer matches; the page reads again and says what moved.
import type { Fence, Head, Receipt } from "../../../../shared/workModes";

/** The fence of a head as it is shown: its revision, member roster and Director term. */
export const fenceOf = (head: Head): Fence => ({ expectedRevision: head.revision, expectedRoster: head.roster, expectedDirectorEpoch: head.directorEpoch });

export const sameFence = (a: Fence, b: Fence): boolean =>
  a.expectedRevision === b.expectedRevision && a.expectedRoster === b.expectedRoster && a.expectedDirectorEpoch === b.expectedDirectorEpoch;

/**
 * What a write fenced with `fence` leaves when nothing else came in: its own revision (the receipt's); the roster and
 * Director term it was fenced with (a 构筑 write changes neither).
 */
export const afterOwnWrite = (fence: Fence, receipt: Pick<Receipt, "revision">): Fence => ({ ...fence, expectedRevision: receipt.revision });
