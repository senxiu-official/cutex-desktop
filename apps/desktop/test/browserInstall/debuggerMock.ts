import { EventEmitter } from "node:events";
import { vi } from "vitest";

export class DebuggerMock extends EventEmitter {
  attached = false;
  isAttached = () => this.attached;
  attach = vi.fn(() => { this.attached = true; });
  detach = vi.fn(() => { if (this.attached) { this.attached = false; this.emit("detach", {}, "detached"); } });
  sendCommand = vi.fn(async (_method: string, _params?: unknown): Promise<any> => ({}));
}
