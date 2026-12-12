import { spawnSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { pipeline } from 'node:stream';

const ownerRepo = 'senxiu-official/cutex-desktop';
const apiHost = 'api.github.com';
const downloadHost = 'github.com';
const limits = [1_073_741_824, 4096, 65536, 4096];

export function draftFiles(dir, platform) {
  const ext = { 'linux-x64': 'tar.gz', 'windows-x64': 'zip', 'macos-arm64': 'zip', 'macos-x64': 'zip' }[platform];
  if (!ext) throw new Error('unsupported draft platform ' + platform);
  const archive = 'cutex-desktop-0.2.12-' + platform + '.' + ext;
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
  const tag = 'v0.2.12';
  const apiRoute = '/repos/' + ownerRepo + '/releases/latest';
  const downloadRoute = '/' + ownerRepo + '/releases/download/' + tag + '/';
  const byRoute = new Map(files.map(file => [downloadRoute + file.name, file]));
  const latest = Buffer.from(JSON.stringify({
    tag_name: tag, name: '0.2.12 private CI fixture', draft: false, prerelease: false,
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

export function quarantine(path, method) {
  if (!existsSync(path)) return { method, attribute: 'not-observed' };
  const read = spawnSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', path], {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' },
  });
  const bytes = lstatSync(path, { throwIfNoEntry: false })?.size;
  if (read.status === 0) return { method, attribute: 'present', bytes };
  if (bytes === undefined) return { method, attribute: 'not-observed' };
  if (/no such xattr/i.test(read.stderr ?? '')) return { method, attribute: 'absent', bytes };
  return { method, attribute: 'inspection-error', exit: read.status, bytes };
}

export function watchUpdateQuarantine(base, pid, file) {
  const archive = join(base, '.update-download', file.name);
  const staging = join(base, 'releases', '.unpack-0.2.12-' + pid);
  const bundle = join(staging, file.name.replace(/\.zip$/, ''), 'Cutex.app');
  const method = 'Cutex updater HTTPS download';
  const stagingMethod = 'Cutex updater staging extraction';
  const samples = {
    archivePartial: { method, attribute: 'not-observed' },
    archiveComplete: { method, attribute: 'not-observed' },
    stagingDirectory: { method: stagingMethod, attribute: 'not-observed' },
    stagingApp: { method: stagingMethod, attribute: 'not-observed' },
  };
  const sample = () => {
    const size = lstatSync(archive, { throwIfNoEntry: false })?.size;
    if (size !== undefined) {
      const field = size === file.size ? 'archiveComplete' : 'archivePartial';
      if (samples[field].attribute === 'not-observed') samples[field] = quarantine(archive, method);
    }
    if (samples.stagingDirectory.attribute === 'not-observed') samples.stagingDirectory = quarantine(staging, stagingMethod);
    if (samples.stagingApp.attribute === 'not-observed' && existsSync(join(bundle, 'Contents', 'MacOS', 'Cutex'))) {
      samples.stagingApp = quarantine(bundle, stagingMethod);
    }
  };
  const timer = setInterval(sample, 125);
  timer.unref();
  return () => {
    clearInterval(timer);
    sample();
    return { ...samples, archiveRemains: existsSync(archive), stagingRemains: existsSync(staging) };
  };
}

export async function finishMacDesktop(pids, profile, debuggingPort) {
  const command = pid => spawnSync('/bin/ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).stdout?.trim();
  const wait = async pending => {
    const until = Date.now() + 4000;
    while (pending.length && Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 100));
      pending = pending.filter(command);
    }
    return pending;
  };
  let open = await wait([...new Set(pids)].filter(pid => Number.isSafeInteger(pid) && pid > 1).filter(command));
  for (const pid of open) {
    const argv = command(pid);
    if (argv?.includes('--user-data-dir=' + profile) && argv.includes('--remote-debugging-port=' + debuggingPort)) {
      try { process.kill(pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  }
  open = await wait(open);
  if (open.length) throw new Error('recorded macOS desktop PID did not exit: ' + open.join(','));
}
