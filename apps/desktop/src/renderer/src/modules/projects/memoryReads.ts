// Project memory reads in the timeline (owner 2026-12-06): 「查看项目记忆 · <name>」 / 「查看项目记忆索引」 / 「搜索项目记忆」,
// a turn's reads and searches gathered into their own rows (MemoryReadRow). The readers are shared with the phone's agent
// chat (cutex-client toolRows/memoryReads); test/memoryReads.test.ts keeps them in step with memoryEdits and
// shared/projectMemory.
export { memoryDirOf, memoryReadGatherKey, memoryReadOf, memoryReadRow, type MemoryRead, type MemoryReadKind, type MemoryReadRowModel } from "@cutex-desktop/cutex-client/toolRows";
