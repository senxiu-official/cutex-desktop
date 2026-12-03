import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdirSync, readFileSync, writeFileSync, realpathSync, openSync } from 'node:fs';
import { resolve, join, dirname, relative, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const env = process.env;
assert.equal(env.RUNNER_OS, 'Linux');
assert.equal(env.PUBLIC_COMPAT_DISPOSABLE, '1');
const root = realpathSync(env.GITHUB_WORKSPACE);
const scratch = realpathSync(env.RUNNER_TEMP);
const work = resolve(scratch, 'desktop-backend-compat');
assert.equal(relative(scratch, work), 'desktop-backend-compat');
mkdirSync(work, { mode: 0o700 });
const install = join(work, 'backend');
const homedir = join(work, 'home');
const config = join(homedir, '.cutex');
const workspace = join(work, 'fixture-project');
for (const d of [install, homedir, config, workspace]) mkdirSync(d, { mode: 0o700 });
const version = env.BACKEND_VERSION;
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.match(env.BACKEND_COMMIT, /^[0-9a-f]{40}$/);
const assets = realpathSync(env.BACKEND_SIGNED_ASSETS);
const archiveName = 'cutex-' + version + '-linux-x64.tar.gz';
const archive = join(assets, archiveName);
registerHooks({ resolve(specifier, context, next) {
  return next(specifier === './blake2b' && context.parentURL?.endsWith('/src/main/minisign.ts') ? './blake2b.ts' : specifier, context);
} });
const { verifyPrehashed, releaseKeyring } = await import(pathToFileURL(join(root,'apps/desktop/src/main/minisign.ts')).href);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { ...options, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });
  if (result.status !== 0) throw new Error(command + ' exited ' + (result.status ?? result.error?.code));
  return result.stdout.trim();
}

function verify(file) {
  verifyPrehashed(createHash('blake2b512').update(readFileSync(file)).digest(), readFileSync(file+'.minisig','utf8'), releaseKeyring(), file.split('/').at(-1));
}
verify(archive);
verify(join(assets, 'SHA256SUMS'));
const archiveDigest = createHash('sha256').update(readFileSync(archive)).digest('hex');
assert(readFileSync(join(assets,'SHA256SUMS'),'utf8').split(/\r?\n/)
  .some(line => line === archiveDigest + '  ' + archiveName));
run('tar',['-xzf',archive,'-C',install]);
const archiveEntries = run('tar', ['-tzf', archive]).split('\n');
const expectedPath = archiveEntries.filter(name => /(^|\/)cutex$/.test(name));
assert.equal(expectedPath.length,1);
const exe=realpathSync(join(install,expectedPath[0]));
assert(!relative(install,exe).startsWith('..') && !isAbsolute(relative(install,exe)));

const listener = createServer();
listener.listen(0,'127.0.0.1');
await once(listener, 'listening');
const port = listener.address().port;
await new Promise((done,fail)=>listener.close(error=>error?fail(error):done()));
const base = 'http://127.0.0.1:' + port;
const token = 'fixture-' + randomUUID();
writeFileSync(join(homedir,'.cutex-test-private-home'),'');
writeFileSync(join(config,'config.json'), JSON.stringify({management_api_token:token, management_port:port}),{mode:0o600});
const backendLog = openSync(join(work,'backend.log'),'w',0o600);
const daemon = spawn(exe, ['management','serve','--bind','127.0.0.1','--port',String(port)], {
  env: {PATH:env.PATH, HOME:homedir,CUTEX_TEST_PRIVATE_HOME:homedir,CUTEX_TEST_FORBID_REAL_HOME:'1'},
  cwd:work, stdio:['ignore',backendLog,backendLog]
});

async function request(path, body) {
  const response=await fetch(base+path,{
    method:body?'POST':'GET',
    headers:{Authorization:'Bearer '+token, 'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,
    signal:AbortSignal.timeout(4000),
  });
  assert(response.ok, path+' HTTP '+response.status);
  return response.json();
}
async function ready() {
  for (let i=0;i<60;i++) {
    assert.equal(daemon.exitCode,null,'private daemon exited before readiness');
    try { return await request('/v2/capabilities'); } catch {}
    await delay(500);
  }
  throw new Error('private backend did not become ready');
}
try {
  const caps = await ready();
  assert.equal(caps.cutexBuild.version,version);
  assert.equal(caps.cutexBuild.commit,env.BACKEND_COMMIT);
  assert(caps.featureList.includes('artifacts'));
  const audience = caps.featureList.includes('artifact-audience');
  assert.equal(audience, env.EXPECT_AUDIENCE === '1');
  const project='desktop-compat-fixture';
  await request('/v2/agent-management/project-mutations',{
    schema:'cutex/human-management-project-mutation/v1', project_id:project, operation:{
      kind:'create_project', workspace_root:workspace, presentation:{display_name:'Desktop compatibility fixture',badge_label:'C',color:'blue'}
    }
  });
  const file=join(workspace,'compatibility.txt');
  writeFileSync(file,'Public release compatibility fixture.\n');
  const name='Desktop compatibility fixture evidence';
  await request('/v2/artifact-store',{
    requestId:randomUUID(), project, path:file, name, kind:'data', ...(audience?{audience:'owner'}:{})
  });
  if (env.PUBLIC_COMPAT_SEED_ONLY === '1') {
    await request('/v2/artifact-store?project='+project);
    console.log(JSON.stringify({version,commit:env.BACKEND_COMMIT,audience,archiveDigest,seeded:true}));
  } else {
    const harness=join(root,'.github/ci/candidate-runtime-smoke.mjs');
    const source=readFileSync(harness,'utf8');
    const marker="  result.candidatePackage = result.fromPackage; delete result.fromPackage;";
    assert.equal(source.split(marker).length,2);
    const probeLines=[
      "  const expected = JSON.parse(process.env.COMPAT_FIXTURE);",
      "  const probe = async (expected) => {",
      "    const caps = await cutex.api.capabilities();",
      "    if (!caps?.featureList?.includes('artifacts') || caps.cutexBuild?.commit !== expected.commit) return null;",
      "    const audience = caps.featureList.includes('artifact-audience');",
      "    if (audience !== expected.audience) throw new Error('artifact audience capability differs');",
      "    const list = await cutex.api.artifactStoreList({project: expected.project, ...(audience ? {view: 'forOwner'} : {})});",
      "    if (!list?.items?.some(item => item.name === expected.name)) return null;",
      "    return {version: caps.cutexBuild.version, commit: caps.cutexBuild.commit, audience, artifactRead: true};",
      "  };",
      "  result.backend = await until('connected daemon with artifact capability', () =>",
      "    evaluate('(' + probe.toString() + ')(' + JSON.stringify(expected) + ')'));",
    ];
    const endpoint = "CUTEX_MANAGEMENT_URL: 'http://127.0.0.1:9'";
    assert.equal(source.split(endpoint).length,2);
    const program=source.replace(endpoint, 'CUTEX_MANAGEMENT_URL: process.env.COMPAT_URL')
      .replace('CUTEX_DESKTOP_HOME: dirs.home','CUTEX_DESKTOP_HOME: process.env.COMPAT_HOME')
      .replace(marker,probeLines.join('\n')+'\n'+marker);
    const patched=join(work,'run-candidate.mjs');
    writeFileSync(patched,program,{mode:0o600});
    const result=spawnSync(process.execPath,[patched],{
      env:{...env,COMPAT_URL:base,COMPAT_HOME:homedir,
        COMPAT_FIXTURE:JSON.stringify({project,name,audience,commit:env.BACKEND_COMMIT})},
      timeout:180000, stdio:'inherit'
    });
    assert.equal(result.status,0);
  }
} finally {
  if(daemon.pid && daemon.exitCode===null) daemon.kill('SIGTERM');
  await Promise.race([once(daemon,'exit').catch(()=>{}),delay(4000)]);
  if (daemon.pid && daemon.exitCode===null && daemon.signalCode===null) daemon.kill('SIGKILL');
}

