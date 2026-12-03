import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import sys

ci = Path(__file__).resolve().parents[1]
root = Path(os.environ['ASSET_INTAKE'])
config = json.loads((ci / 'macos-integration-inputs.json').read_text())
sequence = (
    ('backend','cutex','build-binaries.yml','sign-release.yml','darwin-arm64'),
    ('native','cute-codex','cute-codex-build-binaries.yml','sign-release.yml','darwin-arm64'),
    ('desktop','cutex-desktop','build-binaries.yml','sign-release.yml','macos-arm64'),
)

def verified_product(name):
    evidence = config[name]
    commit = evidence['commit']
    assert re.fullmatch('[0-9a-f]{40}', commit)
    assert re.fullmatch('[0-9a-f]{40}', evidence.get('signerCommit', commit))
    if 'buildWorkflowCommit' in evidence:
        assert name == 'native' and re.fullmatch('[0-9a-f]{40}', evidence['buildWorkflowCommit'])
    assert re.fullmatch(r'\d+\.\d+\.\d+(?:-r\d+)?', evidence['version'])
    assert all(isinstance(evidence[key],int) and evidence[key]>0 for key in ('buildRun','signRun'))
    return evidence

def paths(name, evidence, platform):
    version = evidence['version']
    if name == 'desktop':
        return f'cutex-desktop-{version}-{platform}.zip', f'desktop-{platform}'
    if name == 'native':
        return f'native-{version}-{platform}.tar.gz', f'natives-{platform}'
    return f'cutex-{version}-{platform}.tar.gz', f'cutex-{platform}'

def check_run(reponame, runid, filename, commit):
    call = ['gh','api',f'repos/senxiu-official/{reponame}/actions/runs/{runid}']
    run = json.loads(subprocess.check_output(call,text=True))
    assert run['repository']['full_name'] == f'senxiu-official/{reponame}'
    assert run['head_sha'] == commit and run['conclusion']=='success'
    assert run['path'].endswith('/'+filename), (runid,run['path'])

def fetch(repo,run,name,dest):
    subprocess.run(['gh','run','download',str(run),'-R',f'senxiu-official/{repo}','-n',name,'-D',str(dest)],check=True)

def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()

def locate(folder,name):
    matches = [f for f in folder.rglob(name) if f.is_file() and not f.is_symlink()]
    if len(matches)>1:
        digests={sha256(f) for f in matches}
        assert len(digests)==1, (folder,name,len(matches))
    assert matches, (folder,name)
    return matches[0]

def run():
    command = [sys.executable, str(Path(__file__).with_name('macos-smoke.py'))]
    for name, repo, _, _, platform in sequence:
        evidence = verified_product(name)
        package_name,_ = paths(name,evidence,platform)
        command.extend([f'--{name}',str(root/name/'input'/package_name),
                        f'--{name}-signing',str(root/name/'input'),
                        f'--{name}-key',str(ci/'cutex-release.pub'),
                        f'--{name}-version',evidence['version'],f'--{name}-commit',evidence['commit']])
    prior_downloads = root / 'published-download-probe'
    prior_downloads.mkdir(mode=0o700)
    installer = root / 'install-macos-arm64.py'
    production = runpy.run_path(str(installer))
    prior_base = 'https://github.com/senxiu-official/cutex/releases/download/v0.2.6'
    prior = production['signed_file']('manifest.json', prior_base, prior_downloads, True)
    assert json.loads(prior.read_bytes())['cutex']['release'] == '0.2.6'
    transport = {
        'source': 'published-backend-0.2.6',
        'asset': prior.name,
        'sha256': sha256(prior),
        'quarantine': production['quarantine'](prior),
        'signatureQuarantine': production['quarantine'](prior.with_suffix('.json.minisig')),
    }
    command.extend(['--installer', str(installer), '--installer-downloads', str(root/'installer-downloads'),
                    '--out', os.environ['REHEARSAL_OUTPUT']])
    subprocess.run(command,check=True)
    report=Path(os.environ['REHEARSAL_OUTPUT'])/'REHEARSAL.json'
    result=json.loads(report.read_text())
    attributes={}
    for name, repo, _, _, platform in sequence:
        package,_=paths(name,verified_product(name),platform)
        archive=root/name/'input'/package
        check=subprocess.run(['xattr','-p','com.apple.quarantine',str(archive)],capture_output=True,text=True)
        attributes[name]='present' if check.returncode==0 else ('absent' if 'No such xattr' in check.stderr else 'unknown')
    result['githubActionsArchiveQuarantine']=attributes
    result['productionCurlDownloadProbe'] = transport
    result['productWorkflowReceipts'] = config
    report.write_text(json.dumps(result,indent=2)+'\n')


if sys.argv[1:] == ['--run']:
    run()
else:
    assert not sys.argv[1:]
    root.mkdir(mode=0o700)
    for name, repo, build_workflow, sign_workflow, platform in sequence:
        info=verified_product(name)
        package,build_artifact=paths(name,info,platform)
        base=root/name
        sign=base/'sign'
        unsigned=base/'build' if build_artifact else sign
        check_run(repo,info['buildRun'],build_workflow,info.get('buildWorkflowCommit', info['commit']))
        check_run(repo,info['signRun'],sign_workflow,info.get('signerCommit', info['commit']))
        fetch(repo,info['signRun'],f"sign-release-{info['signRun']}",sign)
        if build_artifact:
            fetch(repo,info['buildRun'],build_artifact,unsigned)
        target=base/'input'
        target.mkdir(mode=0o700)
        for folder,filename in [(unsigned,package),(sign,package+'.minisig'),(sign,'SHA256SUMS'),(sign,'SHA256SUMS.minisig')]:
            shutil.copyfile(locate(folder,filename),target/filename)


    backend = verified_product('backend')
    native = verified_product('native')
    backend_repo = f"repos/senxiu-official/cutex/contents/scripts/install-macos-arm64.py?ref={backend['commit']}"
    with (root / 'install-macos-arm64.py').open('wb') as file:
        subprocess.run(['gh', 'api', '-H', 'Accept: application/vnd.github.raw+json', backend_repo],
                       stdout=file, check=True)
    staging = root / 'installer-downloads'
    staging.mkdir(mode=0o700)
    signed_backend = root / 'backend' / 'sign' / 'sign'
    for filename in ('manifest.json', 'manifest.json.minisig'):
        shutil.copyfile(signed_backend / 'release' / filename, staging / filename)
    for product, record, signature_folder in (
        ('backend', backend, 'release'),
        ('native', native, 'native'),
    ):
        package, _ = paths(product, record, 'darwin-arm64')
        original = root / product / 'input' / package
        if product == 'native':
            assert sha256(signed_backend / signature_folder / package) == sha256(original)
        os.link(original, staging / package)
        shutil.copyfile(signed_backend / signature_folder / (package + '.minisig'), staging / (package + '.minisig'))
