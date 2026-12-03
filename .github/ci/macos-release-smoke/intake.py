import hashlib
import json
import os
from pathlib import Path
import re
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

def verified_product(name, repo):
    evidence = config[name]
    commit = evidence['commit']
    assert re.fullmatch('[0-9a-f]{40}', commit)
    assert re.fullmatch(r'\d+\.\d+\.\d+(?:-r\d+)?', evidence['version'])
    assert all(isinstance(evidence[key],int) and evidence[key]>0 for key in ('buildRun','signRun'))
    return evidence

def paths(name, evidence, platform):
    version = evidence['version']
    if name == 'backend': return 'cutex-' + version + '-' + platform + '.tar.gz', 'cutex-' + platform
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
        evidence = verified_product(name, repo)
        package_name,_ = paths(name,evidence,platform)
        command.extend([f'--{name}',str(root/name/'input'/package_name),
                        f'--{name}-signing',str(root/name/'input'),
                        f'--{name}-key',str(ci/'cutex-release.pub'),
                        f'--{name}-version',evidence['version'],f'--{name}-commit',evidence['commit']])
    command.extend(['--out',os.environ['REHEARSAL_OUTPUT']])
    subprocess.run(command,check=True)
    report=Path(os.environ['REHEARSAL_OUTPUT'])/'REHEARSAL.json'
    result=json.loads(report.read_text())
    attributes={}
    for name, repo, _, _, platform in sequence:
        package,_=paths(name,verified_product(name,repo),platform)
        archive=root/name/'input'/package
        check=subprocess.run(['xattr','-p','com.apple.quarantine',str(archive)],capture_output=True,text=True)
        attributes[name]='present' if check.returncode==0 else ('absent' if 'No such xattr' in check.stderr else 'unknown')
    result['githubActionsArchiveQuarantine']=attributes
    report.write_text(json.dumps(result,indent=2)+'\n')


if sys.argv[1:] == ['--run']:
    run()
else:
    assert not sys.argv[1:]
    root.mkdir(mode=0o700)
    for name, repo, build_workflow, sign_workflow, platform in sequence:
        info=verified_product(name,repo)
        package,build_artifact=paths(name,info,platform)
        base=root/name
        sign=base/'sign'
        unsigned=base/'build' if build_artifact else sign
        check_run(repo,info['buildRun'],build_workflow,info['commit'])
        check_run(repo,info['signRun'],sign_workflow,info['commit'])
        fetch(repo,info['signRun'],f"sign-release-{info['signRun']}",sign)
        if build_artifact:
            fetch(repo,info['buildRun'],build_artifact,unsigned)
        target=base/'input'
        target.mkdir(mode=0o700)
        for folder,filename in [(unsigned,package),(sign,package+'.minisig'),(sign,'SHA256SUMS'),(sign,'SHA256SUMS.minisig')]:
            shutil.copyfile(locate(folder,filename),target/filename)

