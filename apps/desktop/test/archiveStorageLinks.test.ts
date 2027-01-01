// 归档 → 存储 (owner 2026-12-16): the 归档 page links to the storage settings that concern archiving instead of
// repeating them (one place per setting). Each link opens 存储 and reveals its card (scroll + flash, the Settings
// Shelf's 返回 comes back); a row shows only where the host has that card; the cleanup card comes up with
// 已归档副本的可再生文件 picked.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ openSettings: vi.fn(), reveal: vi.fn(), host: vi.fn() }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ openSettings: fx.openSettings }) } }));
vi.mock("../src/renderer/src/lib/settingsSearchView", () => ({ requestSettingsReveal: fx.reveal }));
vi.mock("../src/renderer/src/lib/settingsHost", () => ({ setSettingsHost: fx.host }));

const { openStorageAt, STORAGE_ANCHOR } = await import("../src/renderer/src/lib/storageLinks");
const { zhCN } = await import("../src/renderer/src/modules/archive/i18n");
const { en } = await import("../src/renderer/src/modules/archive/i18n.en");

const src = (rel: string) => readFileSync(join(__dirname, "../src/renderer/src", rel), "utf8");

describe("归档 → 存储", () => {
  it("opens 存储 and reveals the card", () => {
    openStorageAt(STORAGE_ANCHOR.coldArchive);
    expect(fx.openSettings).toHaveBeenCalledWith("storage");
    expect(fx.reveal).toHaveBeenCalledWith("storage-cold-archive");
    expect(fx.host).not.toHaveBeenCalled();
  });

  it("a link for another host makes it the Settings host first (成果库已满 on a remote host)", () => {
    fx.openSettings.mockClear();
    openStorageAt(STORAGE_ANCHOR.artifacts, "remote");
    expect(fx.host).toHaveBeenCalledWith("remote");
    expect(fx.host.mock.invocationCallOrder[0]!).toBeLessThan(fx.openSettings.mock.invocationCallOrder[0]!);
    expect(fx.reveal).toHaveBeenCalledWith("storage-artifacts");
  });

  it("each target card carries its anchor", () => {
    expect(src("modules/storage/ColdArchiveSection.tsx")).toContain("id={settingsAnchorId(STORAGE_ANCHOR.coldArchive)}");
    expect(src("modules/storage/CleanupSection.tsx")).toContain("id={settingsAnchorId(STORAGE_ANCHOR.cleanup)}");
    expect(src("modules/storage/ArchivedWorkspacesSection.tsx")).toContain("id={settingsAnchorId(STORAGE_ANCHOR.archivedWorkspaces)}");
  });

  it("the cleanup card picks 已归档副本的可再生文件 when revealed from 归档", () => {
    expect(src("modules/storage/CleanupSection.tsx")).toMatch(/useOnSettingsReveal\(STORAGE_ANCHOR\.cleanup, \(\) => \{ if \(locked\) return; setAction\("retired-homes"\)/);
  });

  it("the 归档 page links each one, gated on the host having it, and repeats no control", () => {
    const text = src("components/settings/AppSettings.tsx");
    const start = text.indexOf("function ArchiveStorageLinks");
    const body = text.slice(start, text.indexOf("\n}\n", start));
    expect(body).toContain("if (!features.has(STORAGE_FEATURE)) return null;");
    expect(body).toMatch(/onClick=\{\(\) => openStorageAt\(STORAGE_ANCHOR\.coldArchive\)\}/);
    expect(body).toMatch(/features\.has\(STORAGE_CLEANUP_FEATURE\) && <LinkRow[^\n]*STORAGE_ANCHOR\.cleanup/);
    expect(body).toMatch(/features\.has\(ARCHIVED_WORKSPACE_FEATURE\) && <LinkRow[^\n]*STORAGE_ANCHOR\.archivedWorkspaces/);
    expect(body).not.toMatch(/<Toggle|<Select|<TextField/);
    expect(text).toMatch(/<IdleEntry \/>\s*<ArchiveStorageLinks \/>\s*<ArchivedList \/>/);
    expect(src("modules/archive/index.ts")).toContain('{ anchor: "archive-storage", titleKey: "archive.storage.title" }');
  });

  it("has its words in both languages", () => {
    const keys = Object.keys(zhCN).filter((k) => k.startsWith("archive.storage."));
    expect(keys.length).toBe(10);
    for (const k of keys) expect(en).toHaveProperty(k);
  });
});
