// ?imagePathSteer: Eva's history contains the backend's exact path-text image markers.
// hostFile uses mockImageFile's canvas PNG for screenshot.png; the missing path rejects.
// Each marker is followed by cutex's 附件引用 line, as a Claude steer carries it (owner 2026-12-05: the line showed);
// the second turn is the owner's image-only steer of the screenshot.
export const IMAGE_PATH_STEER_SCENE = typeof location !== "undefined" && new URLSearchParams(location.search).has("imagePathSteer");
export const IMAGE_PATH_STEER_READABLE = "/home/user/.cutex/runtime/attachments/cutex.mock/screenshot.png";
export const IMAGE_PATH_STEER_UNAVAILABLE = "/home/user/.cutex/runtime/attachments/cutex.mock/screenshot-missing.png";

// Keep this wire text identical to cutex's standalone marker, including JSON path quoting.
const marker = (path: string) => `[Image supplied as a file path on this agent's host; use your image-reading tool to inspect it. Path is a JSON string: ${JSON.stringify(path)}]`;
const ref = (uuid: string) => `附件引用：cutex:attachment/${uuid}`;

export function imagePathSteerThread(agentId = "eva") {
  return { thread: { id: `thread-${agentId}`, turns: [{
    id: "image-path-steer-turn", status: "completed", startedAt: 1793059200, completedAt: 1793059201,
    items: [{ type: "userMessage", id: "image-path-steer-user", content: [{ type: "text", text: [
      "请查看这两张截图，第一张可以读取，第二张已不可用。",
      "",
      marker(IMAGE_PATH_STEER_READABLE),
      ref("6a6d4cf0-5d60-4a8d-afc4-1f0f7eef0b52"),
      "",
      marker(IMAGE_PATH_STEER_UNAVAILABLE),
      ref("2d2d19da-333a-4fd4-89b1-76ed20a9656a"),
    ].join("\n") }] }],
  }, {
    id: "image-path-steer-turn-2", status: "completed", startedAt: 1793059260, completedAt: 1793059261,
    items: [{ type: "userMessage", id: "image-path-steer-only", content: [{ type: "text", text: [
      marker(IMAGE_PATH_STEER_READABLE),
      ref("fa8cc974-3075-4897-ab07-84a41a11470a"),
    ].join("\n") }] }],
  }] } };
}
