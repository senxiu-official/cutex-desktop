"""Exercise signed release bytes on a disposable GitHub-hosted macOS ARM64 runner."""
import argparse
import base64
from contextlib import ExitStack, contextmanager
import hashlib
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import platform
import re
import shutil
import socket
import subprocess
import tarfile
import tempfile
import threading
import time
import urllib.parse
import uuid


def need(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path, algorithm="sha256"):
    h = hashlib.new(algorithm)
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.digest()


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def minisign(path, signature, trusted_key):
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    keys = trusted_key.read_text(encoding="utf-8").splitlines()
    pub = base64.b64decode(keys[-1], validate=True)
    lines = signature.read_text(encoding="utf-8").splitlines()
    prefix = "trusted comment: "
    need(len(pub) == 42 and pub[:2] == b"Ed" and len(lines) == 4 and lines[2].startswith(prefix),
         "invalid minisign key/signature structure")
    sig = base64.b64decode(lines[1], validate=True)
    need(len(sig) == 74 and sig[:2] in (b"ED", b"Ed") and pub[2:10] == sig[2:10],
         "minisign key ID or algorithm mismatch")
    key = Ed25519PublicKey.from_public_bytes(pub[10:])
    signed = digest(path, "blake2b") if sig[:2] == b"ED" else path.read_bytes()
    key.verify(sig[10:], signed)
    key.verify(base64.b64decode(lines[3], validate=True), sig[10:] + lines[2][len(prefix):].encode())
    return pub[2:10].hex()


def verify_asset(path, signing, key, expected_name):
    need(path.name == expected_name and path.is_file(), "unexpected signed archive " + path.name)
    sums = signing / "SHA256SUMS"
    sums_key = minisign(sums, signing / "SHA256SUMS.minisig", key)
    archive_key = minisign(path, signing / (path.name + ".minisig"), key)
    actual = digest(path).hex()
    matches = [words[0] for line in sums.read_text(encoding="utf-8").splitlines()
               if len(words := line.split()) == 2 and words[1].lstrip("*") == path.name]
    need(matches == [actual] and sums_key == archive_key, "archive missing, ambiguous, or changed in signed sums")
    return {"name": path.name, "sha256": actual, "minisignKeyId": archive_key}


def unpack_flat(archive, target, required):
    target.mkdir(mode=0o700)
    with tarfile.open(archive, "r:gz") as package:
        members = package.getmembers()
        names = [entry.name for entry in members]
        need(len(names) == len(set(names)) and set(required) <= set(names), "duplicate or missing archive members")
        for item in members:
            need(item.isfile() and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", item.name),
                 "archive member must be a regular root file: " + item.name)
        for item in members:
            path = target / item.name
            with package.extractfile(item) as source, path.open("xb") as stream:
                shutil.copyfileobj(source, stream)
            path.chmod(0o700 if item.mode & 0o111 else 0o600)


class FixtureHandler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def reply(self, status, media, body):
        self.send_response(status)
        self.send_header("Content-Type", media)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path == "/v1/models":
            self.reply(200, "application/json", json.dumps({"object": "list", "data": [
                {"id": "cutex-smoke-model", "object": "model", "created": 0, "owned_by": "fixture"}
            ]}).encode())
        else:
            self.send_error(404)

    def do_POST(self):
        if urllib.parse.urlsplit(self.path).path != "/v1/responses":
            self.send_error(404)
            return
        size = self.headers.get("Content-Length", "")
        if not size.isdecimal() or not 0 < int(size) <= 2 * 1024 * 1024:
            self.send_error(413)
            return
        try:
            payload = json.loads(self.rfile.read(int(size)))
        except (ValueError, UnicodeError):
            self.send_error(400)
            return
        if not isinstance(payload, dict) or payload.get("model") != "cutex-smoke-model":
            self.send_error(400)
            return
        if self.server.prompt not in json.dumps(payload.get("input", [])):
            self.send_error(422)
            return
        with self.server.guard:
            self.server.matches += 1
            index = self.server.matches
        rid = "resp_fixture_" + str(index)
        item = {"id": "msg_fixture_" + str(index), "type": "message", "role": "assistant",
                "content": [{"type": "output_text", "text": self.server.answer, "annotations": []}]}
        events = [
            {"type": "response.created", "response": {"id": rid}},
            {"type": "response.output_item.added", "output_index": 0,
             "item": {"id": item["id"], "type": "message", "role": "assistant", "content": []}},
            {"type": "response.output_text.delta", "item_id": item["id"], "output_index": 0,
             "content_index": 0, "delta": self.server.answer},
            {"type": "response.output_item.done", "output_index": 0, "item": item},
            {"type": "response.completed", "response": {"id": rid, "status": "completed",
                 "output": [item], "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}}},
        ]
        stream = "".join("event: " + event["type"] + "\ndata: " + json.dumps(event) + "\n\n" for event in events)
        self.reply(200, "text/event-stream", stream.encode())


@contextmanager
def fixture():
    server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler)
    server.prompt = "Private signed smoke " + uuid.uuid4().hex
    server.answer = "Fixture response " + uuid.uuid4().hex
    server.matches = 0
    server.guard = threading.Lock()
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        worker.join()


def json_loopback(port, path, body=None, token=None, timeout=5):
    need(path.startswith("/") and not path.startswith("//"), "expected local API path")
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    try:
        conn.request("GET" if body is None else "POST", path, None if body is None else json.dumps(body), headers)
        res = conn.getresponse()
        raw = res.read(16 * 1024 * 1024)
        # Backend error bodies can include request data; keep the code only.
        need(res.status == 200 or res.status == 201, f"{path} replied HTTP {res.status}")
        return json.loads(raw)
    finally:
        conn.close()


def free_ports(count):
    with ExitStack() as stack:
        listeners = [stack.enter_context(socket.socket()) for _ in range(count)]
        for sock in listeners:
            sock.bind(("127.0.0.1", 0))
        ports = tuple(sock.getsockname()[1] for sock in listeners)
        reserved = {24250, 24260, 24270, 24660, 24670, 25360, 25370}
    need(not reserved.intersection(ports), "runner allocated a reserved port")
    return ports


def until(description, probe, children=(), seconds=75):
    end = time.monotonic() + seconds
    last = None
    while time.monotonic() < end:
        for child in children:
            need(child.poll() is None, f"{description}: required process {child.pid} exited {child.returncode}")
        try:
            value = probe()
            if value:
                return value
        except (OSError, ValueError, RuntimeError) as error:
            last = type(error).__name__
        time.sleep(0.4)
    raise TimeoutError(f"{description} timed out; last error class {last}")


def cli(args, env, cwd, timeout=75):
    result = subprocess.run([str(value) for value in args], env=env, cwd=cwd,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=timeout)
    need(result.returncode == 0, f"{Path(args[0]).name} exited {result.returncode}")
    return result.stdout.strip()


@contextmanager
def owned(args, env, work, logfile):
    with logfile.open("x", encoding="utf-8") as log:
        proc = subprocess.Popen([str(value) for value in args], env=env, cwd=work, start_new_session=True,
                                stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
        try:
            yield proc
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(8)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(8)


def require_hosted_runner():
    env = os.environ
    need(platform.system() == "Darwin" and platform.machine() == "arm64", "requires actual Darwin ARM64")
    need(env.get("GITHUB_ACTIONS") == "true" and env.get("RUNNER_ENVIRONMENT") == "github-hosted"
         and env.get("ImageOS") == "macos15" and env.get("RUNNER_ARCH") == "ARM64",
         "run only on a GitHub-hosted macos-15 ARM64 runner")
    need(os.getuid() != 0, "smoke must run as an unprivileged user")


def runtime_settings(args, work, evidence, stack):
    names = {
        "backend": f"cutex-{args.backend_version}-darwin-arm64.tar.gz",
        "native": f"native-{args.native_version}-darwin-arm64.tar.gz",
        "desktop": f"cutex-desktop-{args.desktop_version}-macos-arm64.zip",
    }
    evidence["assets"] = {}
    for name, expected in names.items():
        evidence["assets"][name] = verify_asset(getattr(args, name), getattr(args, name + "_signing"),
                                                  getattr(args, name + "_key"), expected)
    home = work / "h"
    cutex = home / "i"
    install = work / "base"
    for path in (home, cutex, install, work / "t", work / "userData", work / "shortcuts"):
        path.mkdir(mode=0o700)
    (home / ".cutex-test-private-home").touch(mode=0o600)
    env = {"PATH": os.environ["PATH"], "LANG": "en_US.UTF-8", "HOME": str(home),
           "XDG_CONFIG_HOME": str(home / "config"), "XDG_DATA_HOME": str(home / "data"),
           "XDG_CACHE_HOME": str(home / "cache"), "CUTEX_HOME": str(cutex),
           "CUTEX_INSTALL_BASE": str(install), "TMPDIR": str(work / "t"), "NO_COLOR": "1",
           "NO_PROXY": "127.0.0.1,localhost"}
    model = stack.enter_context(fixture())
    management, bus, cdp = free_ports(3)
    settings = install / "upgrade"
    settings.mkdir(mode=0o700)
    write_json(settings / "settings.json", {"schema": "cutex/upgrade-settings/v1",
        "source": f"http://127.0.0.1:{model.server_port}/no-updates/", "checkIntervalHours": 0})
    evidence["ports"] = {"management": management, "agentBus": bus, "cdp": cdp, "fixture": model.server_port}
    native_programs = ("codex", "codex-app-server", "codex-code-mode-host", "codex-exec-server")
    schema_name = "codex_app_server_protocol.schemas.json"
    if args.installer:
        installed = work / "installed"
        subprocess.run([sys.executable, args.installer, args.backend_version, args.native_version,
                        installed, "--downloads", args.installer_downloads], check=True, timeout=180)
        receipt = json.loads((installed / "install-receipt.json").read_text(encoding="utf-8"))
        need(receipt["source"] == "existing-downloads" and
             receipt["cutexArchive"]["sha256"] == evidence["assets"]["backend"]["sha256"] and
             receipt["nativeArchive"]["sha256"] == evidence["assets"]["native"]["sha256"],
             "production installer receipt differs from the separately verified release archives")
        evidence["productionInstaller"] = receipt
        backend, native = installed / "cutex", installed / "native"
        active = (installed / "current").resolve(strict=True)
        need(active == backend and receipt["activeRelease"] == args.backend_version,
             "manual installer did not expose its active release to the updater")
        upgrade_env = {**env, "CUTEX_INSTALL_BASE": str(installed)}
        output = cli([active / "cutex", "upgrade", "check"], upgrade_env, work, timeout=90)
        need(output == "up to date", "manual macOS install reports an update on the current Win/Linux channel")
        state_path = installed / "upgrade" / "state.json"
        state = json.loads(state_path.read_text(encoding="utf-8"))
        need(state["installed"]["release"] == args.backend_version and
             all(state.get(field) is None for field in ("available", "staged", "run", "lastCheckError")),
             "read-only upgrade check changed install status or reported an error")
        evidence["manualInstallPublicUpgradeCheck"] = {
            "result": output, "installedRelease": state["installed"]["release"],
            "staged": None, "run": None, "available": None,
        }
    else:
        backend, native = work / "backend", work / "native"
        unpack_flat(args.backend, backend, ("cutex", "cutex-mcp"))
        unpack_flat(args.native, native, (*native_programs, schema_name, "cute-codex-build.json"))
    build = json.loads((native / "cute-codex-build.json").read_text(encoding="utf-8"))
    need((build["platform"], build["commit"], build["version"]) ==
         ("darwin-arm64", args.native_commit, args.native_version), "signed Native release identity differs")
    evidence["nativeBuild"] = {"commit": build["commit"], "version": build["version"], "platform": build["platform"]}
    desktop = work / "desktop"
    desktop.mkdir(mode=0o700)
    cli(["/usr/bin/ditto", "-x", "-k", args.desktop, desktop], env, work)
    app = desktop / args.desktop.name.removesuffix(".zip") / "Cutex.app"
    desktop_exe = app / "Contents/MacOS/Cutex"
    cli(["/usr/bin/codesign", "--verify", "--deep", "--strict", app], env, work)
    desktop_info = json.loads((app / "Contents/Resources/app/package.json").read_text(encoding="utf-8"))
    need((desktop_info["commit"], desktop_info["version"]) == (args.desktop_commit, args.desktop_version)
         and desktop_info.get("updateTestHooks") is not True, "Desktop embedded SHA, version, or test-hook state differs")
    evidence["desktopBuild"] = {"commit": desktop_info["commit"], "version": desktop_info["version"]}
    images = [backend / "cutex", backend / "cutex-mcp", desktop_exe, *(native / name for name in native_programs)]
    for image in images:
        need(image.is_file() and os.access(image, os.X_OK), f"archive did not provide executable {image.name}")
        need(cli(["/usr/bin/lipo", "-archs", image], env, work) == "arm64", f"{image.name} is not a thin ARM64 image")
    evidence["machOArm64"] = {str(p.relative_to(work)): digest(p).hex() for p in images}
    evidence["desktopCodesignVerified"] = True
    binary = backend / "cutex"
    cli([binary, "instance", "init", "--name", "macos-smoke", "--management-port", management,
         "--agent-bus-port", bus], env, work)
    config_path = cutex / "config.json"
    config = json.loads(config_path.read_text(encoding="utf-8"))
    need(config["instance"]["isolated"] and not config["instance"].get("remote_listeners"),
         "instance init did not establish a private loopback instance")
    config["agent_bus_enabled"] = True
    write_json(config_path, config)
    evidence["nativeVersionCommand"] = cli([native / "codex-app-server", "--version"], env, work)
    need(args.native_version in evidence["nativeVersionCommand"].split(), "Native executable version mismatch")
    source = cutex / "codex-home"
    source.mkdir(mode=0o700)
    shared = source / "config.toml"
    shared.write_text('cli_auth_credentials_store = "file"\ncheck_for_update_on_startup = false\n[analytics]\nenabled = false\n', encoding="utf-8")
    pins = {"executable": native / "codex-app-server", "cli": native / "codex", "code_mode_host": native / "codex-code-mode-host",
            "facade": backend / "cutex-mcp", "schema": native / schema_name, "shared_config": shared}
    bundle = work / "native-template.json"
    write_json(bundle, {"version": 4, "upstream_commit": build.get("upstream_commit", args.native_commit),
                        "native_patch_commit": args.native_commit,
                        **{k: {"path": str(p), "sha256": digest(p).hex()} for k, p in pins.items()}})
    cli([binary, "human", "install-runtime", bundle, "--source-home", source], env, work)
    deployment = json.loads((cutex / "runtime/light/deployment.json").read_text(encoding="utf-8"))
    selected = Path(deployment["bundle_manifest"]).resolve(strict=True)
    need(selected.is_relative_to(work), "selected Native manifest escaped the private workspace")
    managed = json.loads(selected.read_text(encoding="utf-8"))
    for role, original in pins.items():
        target = Path(managed[role]["path"]).resolve(strict=True)
        expected = digest(original).hex()
        need(target.is_relative_to(work) and expected == managed[role]["sha256"] == digest(target).hex(),
             f"managed Native pin differs from authenticated input: {role}")
    evidence["nativeInstalled"] = True
    evidence["selectedNativePinHashes"] = {role: pin["sha256"] for role, pin in managed.items() if role in pins}
    return binary, desktop_exe, env, model, management, bus, cdp, config["management_api_token"], config["agent_bus_token"]


def smoke(args, work, evidence, stack):
    binary, desktop, env, model, management, bus, cdp, token, bus_token = runtime_settings(args, work, evidence, stack)
    logs = work / "logs"
    logs.mkdir(mode=0o700)
    origin = f"http://127.0.0.1:{management}"

    def api(path, body=None, timeout=5):
        return json_loopback(management, path, body, token, timeout)

    def request(sid, method, params):
        data = api(f"/v2/sessions/{urllib.parse.quote(sid, safe='')}/cutex/requests", {
            "requestId": "private-macos-" + uuid.uuid4().hex, "method": method, "params": params,
        }, timeout=90)
        need(data.get("ok") is not False and not data.get("error") and not data.get("outcomeUnknown")
             and not (data.get("cutex") or {}).get("error"), f"{method} refused or outcome uncertain")
        return data

    bus_proc = stack.enter_context(owned([binary, "agent", "serve", "--port", bus], env, work, logs / "bus.log"))
    until("private Agent Bus health", lambda: bus_ready(bus, bus_token), (bus_proc,))
    daemon_proc = stack.enter_context(owned([binary, "management", "serve", "--port", management, "--bind", "127.0.0.1"],
                                            env, work, logs / "management.log"))
    daemons = (bus_proc, daemon_proc)
    host = until("private Management API", lambda: api("/v2/host"), daemons)
    build = host["cutexBuild"]
    need(build["commit"] == args.backend_commit and build["version"] == args.backend_version
         and build["profile"] == "release" and build["channel"] == "release",
         "running daemon did not identify as the signed public release")
    evidence["daemon"] = {"managementReady": True, "agentBusHealthy": True,
                          "build": build, "hostId": host["hostId"], "instanceId": host.get("instanceId")}
    profile = "Private macOS smoke"
    api("/v2/profiles", {"name": profile, "kind": "apiKey", "preset": "custom", "model": "cutex-smoke-model",
                        "baseUrl": f"http://127.0.0.1:{model.server_port}/v1", "apiKey": "synthetic-local-fixture"})
    created = api("/v2/human/agents", {"requestId": "create-" + uuid.uuid4().hex, "name": "private-macos-native",
                  "profile": profile, "cwd": str(work), "start": False}, timeout=90)
    sid = created["cutexSessionId"]
    path = "/v2/sessions/" + urllib.parse.quote(sid, safe="")

    def stop_native():
        current = api(path)["runtime"]
        if current.get("appServerConnected"):
            request(sid, "cutex/runtime/offline", {"expectedRuntimeGeneration": current["runtimeGeneration"],
                    "force": False, "reason": "signed macOS smoke cleanup"})
            until("private Native stopped", lambda: not api(path)["runtime"]["appServerConnected"], daemons, 20)

    stack.callback(stop_native)
    current = api(path)["runtime"]
    request(sid, "cutex/runtime/online", {"expectedRuntimeGeneration": current["runtimeGeneration"], "openVisibleTerminal": False})

    def native_connected():
        session = api(path)
        return session if session["runtime"]["appServerConnected"] and session["native"]["threadId"] else None

    before = until("real Native connection", native_connected, daemons)
    thread_id = before["native"]["threadId"]
    desktop_env = dict(env, CUTEX_DESKTOP_MULTI_INSTANCE="1", CUTEX_DESKTOP_USER_DATA=str(work / "userData"),
                       CUTEX_DESKTOP_SHORTCUT_ROOT=str(work / "shortcuts"), CUTEX_DESKTOP_HOME=env["HOME"],
                       CUTEX_MANAGEMENT_URL=origin)
    app = stack.enter_context(owned([desktop, f"--remote-debugging-port={cdp}", "--remote-debugging-address=127.0.0.1",
                                     "--use-mock-keychain"], desktop_env, work, logs / "desktop.log"))
    connection_file = work / "desktop-connection.json"
    cli(["node", Path(__file__).with_name("desktop-probe.mjs").resolve(), cdp, origin,
         args.backend_commit, connection_file], env, work, timeout=90)
    connection = json.loads(connection_file.read_text(encoding="utf-8"))
    need(app.poll() is None and connection["hostId"] == host["hostId"], "Desktop did not connect to the tested host")
    if host.get("instanceId"):
        need(connection["instanceId"] == host["instanceId"], "Desktop connected to another instance")
    evidence["desktopConnection"] = connection
    submitted = "private-smoke-" + uuid.uuid4().hex
    request(sid, "cutex/userInput/submit", {"clientUserMessageId": submitted, "strategy": "auto",
        "origin": {"kind": "other", "clientId": "isolated-macos-smoke"},
        "input": [{"type": "text", "text": model.prompt}]})
    previous_turn = (before.get("activity") or {}).get("lastTurnCompletedAt")

    def completed():
        session = api(path)
        completed_at = (session.get("activity") or {}).get("lastTurnCompletedAt")
        if not completed_at or completed_at == previous_turn or session["runtime"].get("activeTurnId"):
            return None
        if session["native"]["threadId"] != thread_id or not session["runtime"]["appServerConnected"]:
            return None
        turn = observed_turn(api(path + "/history?limit=3"))
        return dict(turn, completedAt=completed_at) if turn else None

    def observed_turn(history):
        thread = history["native"]["result"]["thread"]
        if history["threadId"] != thread_id or thread["id"] != thread_id:
            return None
        for turn in thread["turns"]:
            if turn.get("status") == "completed" and any(
                item.get("type") == "agentMessage" and item.get("text") == model.answer
                for item in turn.get("items", [])
            ):
                return {"turnId": turn["id"], "assistantFixtureOutputObserved": True}
        return None

    turn = until("completed Native turn and fixture response", completed, (*daemons, app), 95)
    need(model.matches == 1, f"expected one accepted Responses request, observed {model.matches}")
    stop_native()

    def offline_turn():
        history = api(path + "/history?limit=3")
        offline = observed_turn(history)
        return offline if history["source"] == "offline" and offline and offline["turnId"] == turn["turnId"] else None

    until("same turn in offline Native history", offline_turn, (*daemons, app), 20)
    turn["offlineHistoryVerified"] = True
    evidence["nativeTurn"] = dict(turn, sessionId=sid, threadId=thread_id, modelRequests=model.matches,
                                  model="loopback Responses SSE fixture", genuineProvider=False)


def bus_ready(port, token):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        connection.request("GET", "/", headers={"Authorization": "Bearer " + token})
        response = connection.getresponse()
        return response.status == 200
    finally:
        connection.close()


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    for product in ("backend", "native", "desktop"):
        parser.add_argument("--" + product, type=lambda value: Path(value).resolve(strict=True), required=True)
        for field in ("signing", "key"):
            parser.add_argument("--" + product + "-" + field, type=lambda value: Path(value).resolve(strict=True), required=True)
        parser.add_argument("--" + product + "-version", required=True)
        parser.add_argument("--" + product + "-commit", required=True)
    parser.add_argument("--installer", type=lambda value: Path(value).resolve(strict=True))
    parser.add_argument("--installer-downloads", type=lambda value: Path(value).resolve(strict=True))
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if bool(args.installer) != bool(args.installer_downloads):
        parser.error("--installer and --installer-downloads are required together")
    for product in ("backend", "native", "desktop"):
        need(re.fullmatch("[0-9a-f]{40}", getattr(args, product + "_commit")), product + " requires a full commit")
        need(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:[-.A-Za-z0-9]*)", getattr(args, product + "_version")),
             product + " version is invalid")
    return args


def main():
    args = arguments()
    require_hosted_runner()
    os.umask(0o077)
    args.out.mkdir(mode=0o700, parents=True, exist_ok=False)
    evidence = {"ok": False, "runner": {"arch": platform.machine(), "platform": platform.system(),
        "imageOS": os.environ.get("ImageOS"), "imageVersion": os.environ.get("ImageVersion")},
        "executedUnmodifiedReleaseArtifacts": False, "serviceManagerUsed": False}
    try:
        with tempfile.TemporaryDirectory(prefix="cxm.", dir="/tmp") as scratch, ExitStack() as stack:
            work = Path(scratch).resolve(strict=True)
            smoke(args, work, evidence, stack)
        evidence["executedUnmodifiedReleaseArtifacts"] = True
        evidence["ok"] = True
    except Exception as error:
        evidence["failure"] = {"type": type(error).__name__, "message": str(error)}
        raise
    finally:
        write_json(args.out / "REHEARSAL.json", evidence)


if __name__ == "__main__":
    main()
