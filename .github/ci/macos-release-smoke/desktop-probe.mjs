// Observe the packaged renderer through the existing preload and loopback CDP.
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const [port, origin, commit, output] = process.argv.slice(2);
const base = 'http://127.0.0.1:' + Number(port);
const expected = { origin, commit };
const expression = `(async () => {
  if (!window.cutex?.api?.hosts) return null;
  const { origin, commit } = ${JSON.stringify(expected)};
  const state = await window.cutex.api.hosts();
  const host = state.hosts.find(h => h.id === state.active && h.conn?.daemon?.baseUrl?.replace(/\\/$/, '') === origin);
  const conn = host?.conn;
  if (!conn?.epoch || conn.daemon.kind !== 'connected' || conn.cutexBuild?.commit !== commit) return null;
  return { hostId: conn.daemon.hostId, instanceId: conn.daemon.instanceId ?? null,
    baseUrl: origin, commit, connected: true, routingEpoch: conn.epoch };
})()`;

async function evaluate(url) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'ws:' || endpoint.hostname !== '127.0.0.1' || endpoint.port !== port) {
    throw new Error('CDP target escaped the private loopback port');
  }
  const socket = new WebSocket(endpoint);
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP evaluation timed out')), 5000);
      const done = (callback, value) => { clearTimeout(timer); callback(value); };
      socket.addEventListener('error', () => done(reject, new Error('CDP WebSocket failed')), { once: true });
      socket.addEventListener('open', () => socket.send(JSON.stringify({
        id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true },
      })), { once: true });
      socket.addEventListener('message', (event) => {
        const reply = JSON.parse(String(event.data));
        if (reply.id !== 1) return;
        if (reply.error || reply.result?.exceptionDetails) done(reject, new Error('packaged preload evaluation failed'));
        else done(resolve, reply.result?.result?.value);
      });
    });
  } finally {
    socket.close();
  }
}

const end = Date.now() + 70_000;
let lastError;
while (Date.now() < end) {
  try {
    const response = await fetch(base + '/json/list', { signal: AbortSignal.timeout(2000) });
    for (const page of await response.json()) {
      if (page.type !== 'page' || !page.webSocketDebuggerUrl || !/^(file|app):/.test(page.url)) continue;
      const connection = await evaluate(page.webSocketDebuggerUrl);
      if (connection) {
        writeFileSync(output, JSON.stringify(connection, null, 2) + '\n', { mode: 0o600 });
        process.exit(0);
      }
    }
  } catch (error) {
    lastError = error.message;
  }
  await delay(500);
}
throw new Error('Packaged Desktop did not connect to the exact private backend' + (lastError ? ': ' + lastError : ''));
