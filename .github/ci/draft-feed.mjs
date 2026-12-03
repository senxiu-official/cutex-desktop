import { spawnSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { createReadStream, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { pipeline } from 'node:stream';

const ownerRepo = 'senxiu-official/cutex-desktop';
const apiHost = 'api.github.com';
const downloadHost = 'github.com';
const limits = [1_073_741_824, 4096, 65536, 4096];

export function draftFiles(dir, platform) {
  const ext = { 'linux-x64': 'tar.gz', 'windows-x64': 'zip', 'macos-arm64': 'zip' }[platform];
  if (!ext) throw new Error('unsupported draft platform ' + platform);
  const archive = 'cutex-desktop-0.2.11-' + platform + '.' + ext;
  return [archive, archive + '.minisig', 'SHA256SUMS', 'SHA256SUMS.minisig'].map((name, i) => {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (!stat.isFile() || !stat.size || stat.size > limits[i]) throw new Error('invalid draft asset ' + name);
    return { name, path, size: stat.size };
  });
}

export async function startDraftFeed(files, tlsPath) {
  mkdirSync(tlsPath, { mode: 0o700 });
  writeFileSync(join(tlsPath, 'openssl.cnf'), [
    '[req]', 'prompt = no', 'distinguished_name = dn', 'x509_extensions = leaf',
    '[dn]', 'CN = cutex-ci-update-fixture', '[leaf]',
    'subjectAltName = DNS:api.github.com,DNS:github.com',
    'basicConstraints = critical,CA:FALSE', 'extendedKeyUsage = serverAuth',
    'keyUsage = critical,digitalSignature,keyEncipherment',
  ].join('\n') + '\n', { mode: 0o600 });
  const generate = spawnSync(process.env.PRIVATE_UPDATE_OPENSSL || 'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '1',
      '-config', 'openssl.cnf', '-keyout', 'leaf.key', '-out', 'leaf.pem'],
    { cwd: tlsPath, encoding: 'utf8', windowsHide: true });
  if (generate.status !== 0) throw new Error('fixture TLS key generation failed: ' + (generate.error ?? generate.stderr));
  const cert = readFileSync(join(tlsPath, 'leaf.pem'));
  const key = readFileSync(join(tlsPath, 'leaf.key'));
  unlinkSync(join(tlsPath, 'leaf.key'));
  const certKey = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
  const spki = createHash('sha256').update(certKey).digest('base64');
  const tag = 'v0.2.11';
  const apiRoute = '/repos/' + ownerRepo + '/releases/latest';
  const downloadRoute = '/' + ownerRepo + '/releases/download/' + tag + '/';
  const byRoute = new Map(files.map(file => [downloadRoute + file.name, file]));
  const latest = Buffer.from(JSON.stringify({
    tag_name: tag, name: '0.2.11 private CI fixture', draft: false, prerelease: false,
    html_url: 'https://github.com/' + ownerRepo + '/releases/tag/' + tag,
    assets: files.map(({ name, size }) => ({ name, size })),
  }));
  const seen = [];
  const server = createServer({ key, cert }, (request, response) => {
    if (request.method !== 'GET') {
      response.writeHead(405).end();
      return;
    }
    if (request.headers.host === apiHost && request.url === apiRoute) {
      seen.push({ kind: 'latest', bytes: latest.length });
      response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': latest.length });
      response.end(latest);
      return;
    }
    const file = request.headers.host === downloadHost && byRoute.get(request.url);
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': file.size });
    pipeline(createReadStream(file.path), response, error => {
      if (!error) seen.push({ kind: 'asset', name: file.name, bytes: file.size });
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  return {
    port, cert, seen,
    args: [
      '--host-resolver-rules=MAP ' + apiHost + ':443 127.0.0.1:' + port +
        ', MAP ' + downloadHost + ':443 127.0.0.1:' + port,
      '--ignore-certificate-errors-spki-list=' + spki,
      '--disable-quic',
    ],
    close: () => new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    }),
  };
}

export function assertServed(feed, files) {
  if (!feed.seen.some(entry => entry.kind === 'latest')) throw new Error('loopback latest metadata was not fetched');
  for (const file of files) {
    if (!feed.seen.some(entry => entry.kind === 'asset' && entry.name === file.name && entry.bytes === file.size)) {
      throw new Error('loopback did not finish serving ' + file.name);
    }
  }
}
