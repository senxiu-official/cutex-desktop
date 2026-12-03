import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { get } from 'node:https';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertServed, draftFiles, startDraftFeed } from './draft-feed.mjs';

const test = mkdtempSync(join(fileURLToPath(new URL('.', import.meta.url)), 'fixture-test-'));
const assetDir = join(test, 'assets');
const tlsDir = join(test, 'tls');
const archive = 'cutex-desktop-0.2.11-windows-x64.zip';
const names = [archive, archive + '.minisig', 'SHA256SUMS', 'SHA256SUMS.minisig'];
let feed;
try {
  mkdirSync(assetDir);
  for (const name of names) writeFileSync(join(assetDir, name), 'fixture ' + name);
  const files = draftFiles(assetDir, 'windows-x64');
  feed = await startDraftFeed(files, tlsDir);
  const request = (host, path, method = 'GET') => new Promise((resolve, reject) => {
    const req = get({ host: '127.0.0.1', port: feed.port, servername: host, path, method,
      headers: { Host: host }, ca: feed.cert, agent: false }, response => {
      const parts = [];
      response.on('data', chunk => parts.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve([response.statusCode, Buffer.concat(parts).toString('utf8')]));
    });
    req.on('error', reject);
  });
  const latestPath = '/repos/senxiu-official/cutex-desktop/releases/latest';
  const [status, raw] = await request('api.github.com', latestPath);
  assert.equal(status, 200);
  const latest = JSON.parse(raw);
  assert.equal(latest.tag_name, 'v0.2.11');
  assert.equal(latest.draft, false);
  assert.deepEqual(latest.assets.map(({ name }) => name), names);
  for (const name of names) {
    assert.deepEqual(await request('github.com', '/senxiu-official/cutex-desktop/releases/download/v0.2.11/' + name),
      [200, 'fixture ' + name]);
  }
  assert.equal((await request('github.com', latestPath))[0], 404);
  assert.equal((await request('api.github.com', latestPath, 'POST'))[0], 405);
  assert.equal((await request('github.com', '/senxiu-official/cutex-desktop/releases/download/v0.2.11/leaf.key'))[0], 404);
  await assert.rejects(() => request('unrelated.example', latestPath), /altnames|hostname/i);
  assertServed(feed, files);
  console.log('Private TLS fixture route, exact bytes, and negative cases passed.');
} finally {
  await feed?.close();
  for (const name of names) unlinkSync(join(assetDir, name));
  if (feed) {
    for (const name of ['leaf.pem', 'openssl.cnf']) unlinkSync(join(tlsDir, name));
    rmdirSync(tlsDir);
  }
  rmdirSync(assetDir);
  rmdirSync(test);
}
