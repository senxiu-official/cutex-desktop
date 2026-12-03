import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OLD_COMMIT = 'ca0bfb3f742255ba55b63887ec2d27ae793a1618';
const RELATIVE_HARNESS = '.github/ci/public-update-e2e.mjs';
const here = fileURLToPath(new URL('.', import.meta.url));
const rootInput = process.env.PUBLIC_UPDATE_SOURCE;
if (!rootInput) throw new Error('PUBLIC_UPDATE_SOURCE must point to a checkout with v0.2.10');
const root = realpathSync(rootInput);
const readReleaseSource = path => {
  const proc = spawnSync('git', ['-C', root, 'show', OLD_COMMIT + ':' + path],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 1_000_000 });
  if (proc.status !== 0) throw new Error('cannot read v0.2.10 ' + path + ': ' + proc.stderr);
  return proc.stdout;
};
for (const path of [RELATIVE_HARNESS, 'apps/desktop/src/main/minisign.ts', 'apps/desktop/src/main/blake2b.ts']) {
  const working = readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n');
  if (working !== readReleaseSource(path)) throw new Error('working source differs from v0.2.10: ' + path);
}
const old = readReleaseSource(RELATIVE_HARNESS);
const exactReplace = (source, anchor, replacement) => {
  if (source.split(anchor).length !== 2) throw new Error('upstream e2e overlay anchor drift: ' + anchor);
  return source.replace(anchor, replacement);
};
let script = exactReplace(old, 'let launched;', [
  'let launched;',
  'let feed;',
  'const draft = await import(pathToFileURL(process.env.PRIVATE_DRAFT_FEED).href);',
].join('\n'));
script = exactReplace(script, '  const output = openSync', [
  '  const files = draft.draftFiles(process.env.PRIVATE_UPDATE_DRAFT_ASSETS, platform);',
  '  const draftSums = await verify(files[2].path);',
  '  const draftArchive = await verify(files[0].path);',
  "  const draftSha = (await digest(files[0].path, 'sha256')).toString('hex');",
  "  const sumLines = readFileSync(files[2].path, 'utf8').split(/\\r?\\n/);",
  "  assert(sumLines.filter(row => row.slice(66) === files[0].name).length === 1 && sumLines.some(row => row === draftSha + '  ' + files[0].name || row === draftSha + ' *' + files[0].name), 'draft archive hash differs from signed sums');",
  '  result.draft = { archive: files[0].name, sha256: draftSha, archiveSignature: draftArchive, sumsSignature: draftSums };',
  "  result.transport = 'job-local HTTPS fixture for production GitHub URLs, production minisign keyring';",
  "  writeFileSync(join(dirs.userData, 'desktop-prefs.json'), JSON.stringify({ updateProxy: { mode: 'none' } }));",
  '  for (const key of Object.keys(env)) if (/^(HTTPS?_PROXY|ALL_PROXY|NO_PROXY)$/i.test(key)) delete env[key];',
  "  feed = await draft.startDraftFeed(files, join(work, 'fixture-tls'));",
  '  const output = openSync',
].join('\n'));
script = exactReplace(script, " ...(mac ? ['--use-mock-keychain']", " '--user-data-dir=' + dirs.userData, ...feed.args, ...(mac ? ['--use-mock-keychain']");
script = exactReplace(script, '  result.ok = true;', '  draft.assertServed(feed, files);\n  result.ok = true;');
script = exactReplace(script, "  writeFileSync(join(dirs.logs, 'result.json')", [
  '  if (feed) {',
  '    result.draftRequests = feed.seen;',
  '    await feed.close();',
  '  }',
  "  writeFileSync(join(dirs.logs, 'result.json')",
].join('\n'));

if (process.argv.includes('--check')) {
  const check = spawnSync(process.execPath, ['--check', '--input-type=module'], {
    input: script, encoding: 'utf8', windowsHide: true,
  });
  if (check.status !== 0) throw new Error(check.stderr);
  const signature = spawnSync(process.execPath, [join(root, RELATIVE_HARNESS), '--self-test'],
    { env: { ...process.env, GITHUB_WORKSPACE: root }, stdio: 'inherit', windowsHide: true });
  if (signature.status !== 0) throw new Error('published signature harness self-test failed');
  console.log('v0.2.10 overlay anchors and syntax passed.');
  process.exit(0);
}

if (process.env.PRIVATE_UPDATE_DISPOSABLE !== '1') throw new Error('run on a disposable CI runner only');
const work = process.env.PUBLIC_UPDATE_WORK;
const scratch = process.env.RUNNER_TEMP;
const assets = process.env.PRIVATE_UPDATE_DRAFT_ASSETS;
const commit = process.env.TO_COMMIT;
if (!work || !scratch || !isAbsolute(work) || !isAbsolute(scratch) ||
    !assets || !isAbsolute(assets) || !/^[0-9a-f]{40}$/.test(commit ?? '')) {
  throw new Error('require absolute PUBLIC_UPDATE_WORK, RUNNER_TEMP, PRIVATE_UPDATE_DRAFT_ASSETS and exact TO_COMMIT');
}
const runnerTemp = realpathSync(scratch);
const workRelative = relative(runnerTemp, resolve(work));
if (!workRelative || isAbsolute(workRelative) || workRelative.split(/[\\/]/).includes('..') ||
    existsSync(work) || realpathSync(resolve(work, '..')) !== runnerTemp) {
  throw new Error('PUBLIC_UPDATE_WORK must be a fresh direct child of the runner temp directory');
}
const overlayDir = mkdtempSync(join(runnerTemp, 'draft-desktop-overlay-'));
const adapted = join(overlayDir, 'public-update-e2e.mjs');
writeFileSync(adapted, script, { mode: 0o600 });
const executed = spawnSync(process.execPath, [adapted], {
  env: { ...process.env, GITHUB_WORKSPACE: root, FROM_VERSION: '0.2.10', TO_VERSION: '0.2.11',
    PRIVATE_UPDATE_DRAFT_ASSETS: realpathSync(assets),
    PRIVATE_DRAFT_FEED: join(here, 'draft-feed.mjs') },
  stdio: 'inherit', windowsHide: true,
});
if (executed.error) throw executed.error;
process.exitCode = executed.status ?? 1;
