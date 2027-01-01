// Keep the real release URLs through source selection, then route every request (even an unexpected
// one) to a private HTTP server. No DNS lookup, proxy, browser or GitHub connection is possible here.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { nodeTransport, type Transport } from "../src/main/updateTransport";

export async function missingAssetServer() {
  const published = new Map<string, string | Buffer>();
  const calls: string[] = [];
  const statuses = new Map<string, number>();
  const server = createServer((request, response) => {
    const url = decodeURIComponent(request.url!.slice(1));
    const body = published.get(url);
    const status = body === undefined ? 404 : 200;
    statuses.set(url, status);
    response.writeHead(status, { "Content-Type": "application/octet-stream" }).end(body ?? "missing");
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const direct = nodeTransport();
  const transport: Transport = (url, init) => {
    calls.push(url);
    return direct(`${origin}/${encodeURIComponent(url)}`, init);
  };
  return {
    calls, statuses, published, transport,
    close: () => new Promise<void>(resolve => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}
