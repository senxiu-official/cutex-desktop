// The action at the end of a 我的主机 row (协作 › 跨主机): the same-owner pairing of the two hosts — 允许互通, its progress,
// 登记为我的主机 for an older pairing (orca-skeptic, components/OwnerPairAction; it replaces the interim 我的其他主机 list
// that sat on the 跨主机设置 sub-page). The full mode (Astra review of 1cf90b351 §3): a confirmed pair keeps its
// 同一主人 tag here (the row's 在线 says only whether the link is up); the inline mode is for the assistants' 联络.
import { OwnerPairAction } from "../../components/OwnerPairAction";

export function MyHostAction({ self, other }: { /** The settings target host. */ self: string; /** The other host of this desktop. */ other: string; label: string }) {
  return <OwnerPairAction a={self} b={other} />;
}
