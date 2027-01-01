import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { BROWSER_NATIVE_FEATURES, type BrowserNativeFeatureChanges } from "../../shared/browserNativeTabs";
interface Io { read(path: string): string; write(path: string, text: string): void }
const io: Io = { read: path => readFileSync(path, "utf8"), write(path, text) {
  mkdirSync(dirname(path), { recursive: true }); writeFileSync(`${path}.tmp`, text, { mode: 0o600 }); renameSync(`${path}.tmp`, path);
} };
/** Separate opt-ins for native cards and held native tabs. Older settings files only have enabled. */
export class BrowserNativeTabsStore {
  private value: { enabled: boolean; held: boolean; features: BrowserNativeFeatureChanges } | undefined;
  constructor(private readonly file: string | null, private readonly storage: Io = io) {}
  get() {
    if (this.value === undefined) {
      try {
        const saved = JSON.parse(this.file ? this.storage.read(this.file) : "null");
        const enabled = saved?.enabled === true;
        const features: BrowserNativeFeatureChanges = {};
        for (const key of BROWSER_NATIVE_FEATURES) if (saved?.features?.[key] === true) features[key] = true;
        this.value = { enabled, held: enabled && saved?.held === true, features };
      } catch { this.value = { enabled: false, held: false, features: {} }; }
    }
    return this.value;
  }
  set(enabled?: boolean, held?: boolean, features?: BrowserNativeFeatureChanges) {
    const current = this.get();
    const native = enabled ?? current.enabled;
    const next = { enabled: native, held: native && (held ?? current.held), features: { ...current.features, ...features } };
    if (this.file) this.storage.write(this.file, JSON.stringify(next, null, 2));
    this.value = next; return this.get();
  }
}
