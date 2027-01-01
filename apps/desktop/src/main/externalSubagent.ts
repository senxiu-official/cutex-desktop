// Main only. No renderer-provided verbs, paths, headers or endpoints.
import { validRequest, validExternalInbox, validExternalSnapshot, validExternalDetail, validExternalReceipt,
  type ExternalRequest, type ExternalResponse, type Result } from "../shared/externalSubagent";

const base = "/v2/external-subagents";
const failure = (code: string) => ({ ok: false as const, message: code, code });
interface LocalClient {
  request(method: "GET" | "POST", path: string, options?: { body: unknown }): Promise<unknown>;
}

export async function externalSubagent(client: LocalClient | null, input: ExternalRequest,
  errorCode: (e: unknown) => string): Promise<Result<ExternalResponse>> {
  if (!client) return failure("local_owner_required");
  if (!validRequest(input)) return failure("bad_request");
  try {
    switch (input.op) {
      case "inbox": {
        const value = await client.request("GET", base + "?inbox=true");
        if (validExternalInbox(value)) return { ok: true, value };
        break;
      }
      case "snapshot": {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(input.query)) params.set(key, String(value));
        const value = await client.request("GET", params.size ? base + "?" + params : base);
        if (validExternalSnapshot(value)) return { ok: true, value };
        break;
      }
      case "detail": {
        const value = await client.request("GET", base + "?attemptId=" + input.attemptId);
        if (validExternalDetail(value) && value.attemptId === input.attemptId && value.summary.attemptId === value.attemptId
          && value.summary.runId === value.runId && value.summary.state === value.state) return { ok: true, value };
        break;
      }
      case "change": {
        const value = await client.request("POST", base, { body: input.command });
        if (validExternalReceipt(value)) return { ok: true, value };
        break;
      }
    }
    return failure("invalid_reply");
  } catch (error) {
    const code = errorCode(error);
    return failure(typeof code === "string" && /^[a-z_]{1,64}$/.test(code) ? code : "unreachable");
  }
}
