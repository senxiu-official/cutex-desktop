#!/usr/bin/env bash
# Sign the CI-built release binaries of one public repo with minisign and attach them to its GitHub
# Release. Two ways to run it, the same checks either way:
#   - interactively on the owner's machine: minisign asks for the passphrase on the terminal;
#   - non-interactively in the public repo's "Sign release" workflow (.github/workflows/sign-release.yml):
#     the key comes from an encrypted repo / environment secret written to a 0600 temp file (--key) and
#     the passphrase from another secret through --password-env (see below).
# Without --upload nothing is uploaded; the gh commands are printed instead.
#
#   sign-and-upload.sh cutex          --run ID --tag v0.1.0 --key KEY --sequence N|next [--native-run ID] [--meta FILE] [--release LABEL]
#                                     [--previous-capabilities FILE]
#   sign-and-upload.sh cute-codex     --run ID --tag cute-codex-v0.160.0-r52.2 --key KEY
#   sign-and-upload.sh cutex-desktop  --run ID --tag v0.1.0 --key KEY
#   common: [--dir DIR] (work dir, default ./signed-<project>-<tag>) [--upload] [--owner ORG]
#           [--repo NAME] the repository the releases go to, default the project's public repository:
#             cutex -> tethys-une-core, cutex-desktop -> tethys-une, cute-codex -> cute-codex (the
#             0.3.0 rename keeps the project names; the repos formerly called cutex and cutex-desktop
#             are archived stub repos that only mirror signed bytes, docs/release/RUNBOOK.md "Stub
#             repositories"). With --owner senxiu-official (any case) NAME must be that default: the
#             stubs and other repositories are refused. Another NAME only for a rehearsal --owner.
#             The Sign release workflows pass their own repository name.
#           [--pubkey FILE] (default: cutex-release.pub next to this script if there is one (the public
#             repos' copy), else docs/install/cutex-release.pub; another key only for a dry run)
#           [--password-env NAME] non-interactive signing: the passphrase is the value of environment
#             variable NAME. The script copies it into a shell variable, unsets NAME (so no child process
#             inherits it) and hands it to `minisign -S` on stdin (minisign reads the password from stdin
#             when stdin is not a terminal); never in argv, a file or the output. A wrong passphrase stops
#             the run before anything is uploaded. Without it, minisign prompts on the terminal.
#   CUTEX_NATIVE_GH_TOKEN (cutex --native-run only): the token for `gh run download` of the cute-codex run
#           when the token in GH_TOKEN cannot read the other repo's artifacts (CI: GITHUB_TOKEN is scoped to
#           its own repo). Used for that one download only.
#
#   sign-and-upload.sh release --desktop-run ID --desktop-tag v0.1.2 --cutex-run ID --cutex-tag v0.1.1 --key KEY
#                              --sequence N|next [the cutex options above] [--dir BASE] [--upload] [--owner ORG] [--pubkey FILE]
#     Both projects in one run, with ONE passphrase prompt: prepares cutex-desktop and cutex (work dirs
#     BASE/signed-<project>-<tag>, BASE default .: the same dirs as the per-project runs), signs every file
#     that still lacks a signature of both in a single `minisign -S` (minisign reads the passphrase from the
#     terminal itself; this script never sees it; with --password-env: from stdin), then runs cutex-desktop (uploaded, verified, published)
#     and only after it succeeded cutex (channel-release last). A dry run first and the same command with
#     --upload afterwards: one prompt in total (the --upload run reuses the dry run's signatures).
#
# Signature reuse (every mode): each signature is kept in <dir>/signatures/<sha256>-<name>.minisig. A rerun
# with the same --dir (a dry run, then --upload) reuses the kept signature of a file whose bytes are
# identical (same sha256) once `minisign -V` verifies it against --pubkey; only the other files are signed
# again (if none: no passphrase prompt). manifest.json's publishedAt is the time of the first run in that dir
# (<dir>/published-at; delete it for a new one), so the rebuilt manifest and channel.json stay identical.
# --phase all|stage|open (cutex only, default all): split the publication around a pre-release check of
#   the published files (docs/release/RUNBOOK.md "Staged publication"). stage publishes native-<version>,
#   the components and cutex-<label> (never latest) and stops: the --tag release stays a draft and
#   channel-release is not touched, so no installed cutex or desktop sees the release, while every file
#   a fixed-version client or the bootstrap launcher builds a tag URL for is downloadable. open needs
#   cutex-<label> published and reuses the stage run's signed bytes (the same --dir, or in CI
#   resume_sign_run): it publishes the --tag release (latest) and channel-release last. all = stage, then
#   open in one run. A release that is already published is only verified, never uploaded again (its
#   assets are immutable).
# Internal (used by `release`): --prepare-only = stop before signing and write <dir>/unsigned
# ("<signature cache file>\t<file>" per file still to sign); --signed-only = fail instead of signing.
#
# Publish order (each step only once the one before is complete):
#   1. cutex-desktop: the vX release with ALL its assets. Never leave an asset-less release in
#      the desktop repo: GitHub's /releases/latest then points at it, hides the older ones and the desktop
#      updater offers nothing. The Release workflow creates the vX release as a DRAFT on the tag push;
#      this script uploads, verifies (downloads again) and only then publishes it and marks it latest.
#   2. cutex: native-<version> and every component-<name>-<version>, then cutex-<label> (archives,
#      bootstrap launchers, manifest), then the --tag release: each created / kept as a draft until its
#      assets are uploaded and verified, then published, so no published manifest names a file that is
#      not public yet.
#   3. channel-release (channel.json with the sequence bump) last: this script uploads it last; the
#      updater of every installed cutex follows it as soon as it changes.
#
# Steps: `gh run download` the run's artifacts; check every file against the run's SHA256SUMS; (cutex)
# read the published channel.json (its sequence is the floor; `--sequence next` = that + 1); write
# manifest.json + channel.json for backend updates (upgrade-manifest.py; --native-run adds the
# cute-codex natives of that run; the run's component builds become `components`); check every
# component version that is already published: the published archive must be byte-identical to the
# rebuilt one, else stop; write SHA256SUMS of everything published; `minisign -S` every file once (one
# passphrase prompt); verify every signature against docs/install/cutex-release.pub; then upload (or
# print the commands). The capability check: every capability the previous release advertised and
# this build lacks must be in --meta capabilities.removed (else cutex's post-update verification rolls
# back); the previous list comes from that release's capabilities.json (cutex-<label>, written by this
# script since components) or --previous-capabilities (a JSON list or the index.json of
# `cutex management schema export --out DIR` run with the previous binary; needed once for 0.1.0).
# Release metadata committed next to this script (projects/cutex/release-meta/, docs/release/): without
# --meta, `<release>.json` there is the --meta of the release being signed (e.g. 0.1.1.json: mode full);
# without --previous-capabilities and with no capabilities.json on cutex-<previous>, the list
# `capabilities-<previous>.json` there is used (0.1.0). Both are printed when used.
# CUTEX_RELEASE_META_DIR overrides that directory (empty = none; the tests use this).
# Only the reads (`gh run download`, `gh release view|download`) run without
# --upload.
#
# Where things go (cutex's in-app backend updates read https://github.com/<owner>/cutex/releases/download/<tag>/<file>):
#   cutex       --tag (human release, e.g. v0.1.0): archives, manifest.json, SHA256SUMS (+ .minisig each)
#               cutex-<label> (machine release): manifest.json(+.minisig), the cutex archives and
#                 capabilities.json(+.minisig) ({platform: [capability]}, read by the next release's run)
#               both: the bootstrap launchers cutex-bootstrap-<platform>[.exe](+.minisig) when the run
#                 built them (since 0.3.0; all platforms of the manifest or none)
#               native-<version> (only with --native-run): the native archives
#               component-<name>-<version> (one per component the run built): its archives (+ .minisig);
#                 published once: an archive already there is never replaced (only checked)
#               channel-release: channel.json(+.minisig), replaced on every release — uploaded last
#   cute-codex  --tag: native archives, SHA256SUMS (+ .minisig each)
#   desktop     --tag: packages, SHA256SUMS (+ .minisig each)
#
# Needs: gh (logged in as an account that can write releases, or GH_TOKEN), minisign, python3, sha256sum.
set -euo pipefail

here="$(cd "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
pubkey_file="$here/../../docs/install/cutex-release.pub"
project="${1:?project: cutex | cute-codex | cutex-desktop | release}"
shift
run="" tag="" key="" dir="" upload=0 owner=senxiu-official sequence="" native_run="" meta="" release="" prev_caps=""
desktop_run="" desktop_tag="" cutex_run="" cutex_tag="" prepare_only=0 signed_only=0 pubkey_arg="" password_env="" repo_arg="" phase=all
# The public repos ship this script as .github/ci/sign-and-upload.sh with the public key and the release
# metadata next to it; the dev repo keeps them in docs/install and projects/cutex/release-meta.
[ ! -f "$here/cutex-release.pub" ] || pubkey_file="$here/cutex-release.pub"
while [ $# -gt 0 ]; do
  case "$1" in
    --run) run="$2"; shift 2 ;;
    --tag) tag="$2"; shift 2 ;;
    --key) key="$2"; shift 2 ;;
    --dir) dir="$2"; shift 2 ;;
    --upload) upload=1; shift ;;
    --owner) owner="$2"; shift 2 ;;
    --repo) repo_arg="$2"; shift 2 ;;
    --sequence) sequence="$2"; shift 2 ;;
    --native-run) native_run="$2"; shift 2 ;;
    --meta) meta="$2"; shift 2 ;;
    --release) release="$2"; shift 2 ;;
    --pubkey) pubkey_file="$2"; pubkey_arg="$2"; shift 2 ;;
    --previous-capabilities) prev_caps="$2"; shift 2 ;;
    --desktop-run) desktop_run="$2"; shift 2 ;;
    --desktop-tag) desktop_tag="$2"; shift 2 ;;
    --cutex-run) cutex_run="$2"; shift 2 ;;
    --cutex-tag) cutex_tag="$2"; shift 2 ;;
    --prepare-only) prepare_only=1; shift ;;
    --signed-only) signed_only=1; shift ;;
    --phase) phase="$2"; shift 2 ;;
    --password-env) password_env="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

case "$phase" in all | stage | open) ;; *) echo "--phase must be all, stage or open" >&2; exit 2 ;; esac
[ "$phase" = all ] || [ "$project" = cutex ] || { echo "--phase is for cutex (the backend release set)" >&2; exit 2; }

# Non-interactive passphrase (see the header). Read once, then removed from the environment.
password="" have_password=0
if [ -n "$password_env" ]; then
  case "$password_env" in [A-Za-z_]*) ;; *) echo "--password-env needs a variable name" >&2; exit 2 ;; esac
  case "$password_env" in *[!A-Za-z0-9_]*) echo "--password-env needs a variable name" >&2; exit 2 ;; esac
  [ -n "${!password_env:-}" ] || { echo "--password-env $password_env: that variable is unset or empty" >&2; exit 2; }
  password="${!password_env}"
  have_password=1
  unset "$password_env"
fi
native_gh_token="${CUTEX_NATIVE_GH_TOKEN:-}"
unset CUTEX_NATIVE_GH_TOKEN
# minisign_path FILE: the path to give `minisign -S`. minisign writes that path's base name into the
# trusted comment (`file:<name>`), which the desktop requires to be the asset name; the Windows
# minisign.exe splits at backslashes only, so under Git Bash (cygpath present) the path goes in Windows form.
minisign_path() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s\n' "$1"; fi; }

# minisign_sign FILE...: one `minisign -S` over the files (one passphrase). With --password-env the
# passphrase goes in on stdin from a builtin printf in a subshell (no exec: not in any argv); SIGPIPE is
# ignored there so a key without a password (minisign then never reads stdin) cannot fail the pipeline.
# Without minisign_path the Git Bash paths of this script (D:/... or /d/...) came out as `file:D:/.../SHA256SUMS` and
# every installed desktop refused the release (rehearsal 2026-12-30); sig_names below checks every signature.
# The same function is in modules-release.sh and apps/desktop/scripts/prepare-portrait-release.sh
# (test_components.MinisignPathTest keeps the three identical).
minisign_sign() {
  local files=() f
  for f in "$@"; do files+=("$(minisign_path "$f")"); done
  if [ "$have_password" = 1 ]; then
    ( trap '' PIPE; printf '%s\n' "$password" 2> /dev/null || true ) | minisign -S -s "$key" -m "${files[@]}"
  else
    minisign -S -s "$key" -m "${files[@]}"
  fi
}
# sig_names FILE SIG: the trusted comment of SIG names FILE's base name (`file:<name>`).
sig_names() {
  local field
  field="$(sed -n 3p "$2" | tr -d '\r' | tr '\t' '\n' | sed -n 's/^file://p' | head -n 1)"
  [ "$field" = "$(basename "$1")" ] || { echo "$2: the trusted comment names file:$field, not $(basename "$1")" >&2; return 1; }
}
# names_ok FILE SIG: sig_names, except for component and native archives: only cutex reads those
# signatures (it does not look at file:), and a published component or native signature is kept byte for
# byte (immutable), so an old one from a Windows signing pass must not stop a later run.
names_ok() { case "$1" in "${dir:-}"/components/* | "${dir:-}"/native/*) return 0 ;; esac; sig_names "$1" "$2"; }

# Both projects, one signing pass (see the header).
if [ "$project" = release ]; then
  [ -n "$desktop_run" ] && [ -n "$desktop_tag" ] && [ -n "$cutex_run" ] && [ -n "$cutex_tag" ] && [ -n "$key" ] \
    || { echo "release needs --desktop-run, --desktop-tag, --cutex-run, --cutex-tag and --key" >&2; exit 2; }
  [ -z "$repo_arg" ] || { echo "release signs two repositories: --repo is for the per-project commands" >&2; exit 2; }
  [ -z "$run$tag" ] || { echo "release takes --desktop-run/--desktop-tag and --cutex-run/--cutex-tag, not --run/--tag" >&2; exit 2; }
  [ -n "$sequence" ] || { echo "release needs --sequence for cutex (higher than every earlier release's)" >&2; exit 2; }
  [ -f "$key" ] || { echo "no secret key file $key" >&2; exit 2; }
  [ -f "$pubkey_file" ] || { echo "missing $pubkey_file" >&2; exit 2; }
  base="${dir:-.}"
  ddir="$base/signed-cutex-desktop-$desktop_tag" cdir="$base/signed-cutex-$cutex_tag"
  common=(--key "$key" --owner "$owner")
  [ -z "$pubkey_arg" ] || common+=(--pubkey "$pubkey_arg")
  cargs=(--sequence "$sequence")
  [ -z "$native_run" ] || cargs+=(--native-run "$native_run")
  [ -z "$meta" ] || cargs+=(--meta "$meta")
  [ -z "$release" ] || cargs+=(--release "$release")
  [ -z "$prev_caps" ] || cargs+=(--previous-capabilities "$prev_caps")
  up=()
  [ "$upload" != 1 ] || up=(--upload)
  self="$here/sign-and-upload.sh"
  echo "=== prepare cutex-desktop $desktop_tag"
  bash "$self" cutex-desktop --run "$desktop_run" --tag "$desktop_tag" --dir "$ddir" "${common[@]}" --prepare-only
  echo "=== prepare cutex $cutex_tag"
  CUTEX_NATIVE_GH_TOKEN="$native_gh_token" bash "$self" cutex --run "$cutex_run" --tag "$cutex_tag" --dir "$cdir" "${common[@]}" "${cargs[@]}" --prepare-only
  caches=() files=()
  while IFS=$'\t' read -r c f; do caches+=("$c"); files+=("$f"); done < <(cat "$ddir/unsigned" "$cdir/unsigned")
  if [ ${#files[@]} -gt 0 ]; then
    echo "=== signing ${#files[@]} files of both projects with $key (one passphrase prompt)"
    minisign_sign "${files[@]}"
    pub="$(sed -n 2p "$pubkey_file")"
    for i in "${!files[@]}"; do
      minisign -V -q -P "$pub" -m "${files[$i]}" || { echo "${files[$i]}: the new signature does not verify with $pubkey_file" >&2; exit 1; }
      sig_names "${files[$i]}" "${files[$i]}.minisig" || exit 1
      cp "${files[$i]}.minisig" "${caches[$i]}"
    done
  else
    echo "=== every file already has a verified signature: no passphrase needed"
  fi
  echo "=== cutex-desktop $desktop_tag (published and verified before anything of cutex is uploaded)"
  bash "$self" cutex-desktop --run "$desktop_run" --tag "$desktop_tag" --dir "$ddir" "${common[@]}" --signed-only ${up[@]+"${up[@]}"}
  echo "=== cutex $cutex_tag (channel-release last)"
  CUTEX_NATIVE_GH_TOKEN="$native_gh_token" bash "$self" cutex --run "$cutex_run" --tag "$cutex_tag" --dir "$cdir" "${common[@]}" "${cargs[@]}" --signed-only ${up[@]+"${up[@]}"}
  echo "release done: cutex-desktop $desktop_tag, then cutex $cutex_tag"
  exit 0
fi
case "$project" in cutex | cute-codex | cutex-desktop) ;; *) echo "unknown project $project" >&2; exit 2 ;; esac
[ -n "$run" ] && [ -n "$tag" ] && [ -n "$key" ] || { echo "--run, --tag and --key are required" >&2; exit 2; }
[ -f "$key" ] || { echo "no secret key file $key" >&2; exit 2; }
[ "$project" != cutex ] || [ -n "$sequence" ] || { echo "cutex needs --sequence (higher than every earlier release's)" >&2; exit 2; }
[ -f "$pubkey_file" ] || { echo "missing $pubkey_file" >&2; exit 2; }
case "$project" in cutex) repo_name=tethys-une-core ;; cutex-desktop) repo_name=tethys-une ;; *) repo_name="$project" ;; esac
lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }
official_owner=0
[ "$(lower "$owner")" != senxiu-official ] || official_owner=1
if [ -n "$repo_arg" ]; then
  [[ "$repo_arg" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "bad --repo $repo_arg" >&2; exit 2; }
  # In the official organisation a project publishes only to its own public repository: never to the
  # archived stubs (cutex, cutex-desktop), another project's repository or any other one. --repo is for
  # rehearsal organisations.
  if [ "$official_owner" = 1 ] && [ "$(lower "$repo_arg")" != "$repo_name" ]; then
    echo "--repo $repo_arg: in $owner, $project publishes only to $repo_name (--repo is for rehearsal organisations)" >&2
    exit 2
  fi
  repo_name="$repo_arg"
fi
repo="$owner/$repo_name"
runtime_gate=""
dir="${dir:-./signed-$project-$tag}"
# A rerun with the same --dir (e.g. after a mistyped passphrase) reuses the downloaded artifacts once they
# check against the run's SHA256SUMS again; everything after the download is redone from scratch.
if [ -e "$dir" ]; then
  [ -f "$dir/artifacts/SHA256SUMS/SHA256SUMS" ] || { echo "$dir exists without a finished download; delete it or pick another --dir" >&2; exit 2; }
  echo "reusing the downloads in $dir"
  rm -rf "${dir:?}/release" "${dir:?}/channel" "${dir:?}/native" "${dir:?}/components" "${dir:?}/published" "${dir:?}/previous" "${dir:?}/capabilities" "${dir:?}/unsigned"
fi
mkdir -p "$dir"
dir="$(cd "$dir" && pwd -P)"

# 1. Download and check against the run's combined sums.
fetch() { # repo run dest [token: GH_TOKEN for this download only]
  if [ -f "$3/SHA256SUMS/SHA256SUMS" ]; then
    echo "run $2 of $1: already downloaded in $3 (checking it again)"
  elif [ -n "${4:-}" ]; then
    GH_TOKEN="$4" gh run download "$2" -R "$1" -D "$3"
  else
    gh run download "$2" -R "$1" -D "$3" || {
      [ "$1" = "$repo" ] || echo "could not download run $2 of $1: a token in GH_TOKEN scoped to $repo (GITHUB_TOKEN) may not read another repo's artifacts; set CUTEX_NATIVE_GH_TOKEN to one with Actions read on $1" >&2
      exit 1
    }
  fi
  [ -f "$3/SHA256SUMS/SHA256SUMS" ] || { echo "run $2 of $1 has no SHA256SUMS artifact (did the sums job run?)" >&2; exit 1; }
  local n=0 name hash path
  while read -r hash name; do
    name="${name#\*}"
    path="$(find "$3" -type f -name "$name" ! -path "*/SHA256SUMS/*" | head -n 1)"
    [ -n "$path" ] || { echo "$name is in SHA256SUMS but not in the artifacts (an interrupted download? delete $3 and rerun)" >&2; exit 1; }
    [ "$(sha256sum "$path" | cut -d' ' -f1)" = "$hash" ] || { echo "$name does not match SHA256SUMS" >&2; exit 1; }
    n=$((n + 1))
  done < "$3/SHA256SUMS/SHA256SUMS"
  echo "run $2 of $1: $n files match SHA256SUMS"
}
fetch "$repo" "$run" "$dir/artifacts"
out="$dir/release"
mkdir -p "$out"
case "$project" in
  cutex) ;; # the archives the manifest names, below
  cute-codex) find "$dir/artifacts" -type f -name 'native-*.tar.gz' -exec cp {} "$out/" \; ;;
  cutex-desktop) find "$dir/artifacts" -type f \( -name 'cutex-desktop-*.tar.gz' -o -name 'cutex-desktop-*.zip' \) -exec cp {} "$out/" \; ;;
esac

# Read-only release queries (they run without --upload too).
# release_assets TAG: the asset names, one per line; exit 3 when the release does not exist.
release_assets() {
  local err out_assets
  if out_assets="$(gh release view "$1" -R "$repo" --json assets -q '.assets[].name' 2> "$dir/gh-view.err")"; then
    printf '%s\n' "$out_assets" | sed '/^$/d'
    return 0
  fi
  err="$(cat "$dir/gh-view.err")"
  case "$err" in *"release not found"* | *"Not Found"*) return 3 ;; esac
  echo "gh release view $1 failed: $err" >&2
  exit 1
}

# 2. cutex: the backend-update documents.
label="" native_version=""
if [ "$project" = cutex ]; then
  # The published channel pointer: the new sequence must be higher than its sequence.
  previous=""
  rc=0; release_assets channel-release > "$dir/channel-assets" || rc=$?
  if [ "$rc" = 0 ] && grep -qx channel.json "$dir/channel-assets"; then
    mkdir -p "$dir/previous"
    gh release download channel-release -R "$repo" -p channel.json -p channel.json.minisig -D "$dir/previous" --clobber
    minisign -V -q -P "$(sed -n 2p "$pubkey_file")" -m "$dir/previous/channel.json" \
      || { echo "the published channel.json does not verify with $pubkey_file" >&2; exit 1; }
    previous="$dir/previous/channel.json"
    echo "published channel: sequence $(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["sequence"])' "$previous")"
  elif [ "$sequence" = next ]; then
    echo "--sequence next: no published channel.json in $repo; give a number" >&2
    exit 2
  fi
  # The committed release metadata (see the header).
  default_meta_dir="$here/projects/cutex/release-meta"
  [ ! -d "$here/release-meta" ] || default_meta_dir="$here/release-meta" # the public repo's .github/ci/release-meta
  meta_dir="${CUTEX_RELEASE_META_DIR-$default_meta_dir}"
  this_label="$release"
  if [ -z "$this_label" ]; then
    this_label="$(python3 -c '
import json, sys
from pathlib import Path
labels = {json.loads(p.read_text(encoding="utf-8")).get("release") for p in Path(sys.argv[1]).rglob("BUILD-INFO-*.json")
          if not p.name.startswith("BUILD-INFO-component-")}
print(labels.pop() if len(labels) == 1 else "")' "$dir/artifacts")"
  fi
  if [ -n "$meta_dir" ] && [ -n "$this_label" ] && [ -f "$meta_dir/$this_label.json" ]; then
    if [ -z "$meta" ]; then
      meta="$meta_dir/$this_label.json"
      echo "release metadata for $this_label: $meta (mode $(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("mode", "-"))' "$meta"))"
    elif ! cmp -s "$meta" "$meta_dir/$this_label.json"; then
      echo "note: --meta $meta differs from the committed $meta_dir/$this_label.json"
    fi
  fi
  margs=(manifest --cutex-dir "$dir/artifacts" --sequence "$sequence" --out "$out")
  [ -z "$previous" ] || margs+=(--previous "$previous")
  # The previous release's capabilities (see the header).
  if [ -z "$prev_caps" ] && [ -n "$previous" ]; then
    prev_label="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["release"])' "$previous")"
    rc=0; release_assets "cutex-$prev_label" > "$dir/previous/cutex-assets" || rc=$?
    if [ "$rc" = 0 ] && grep -qx capabilities.json "$dir/previous/cutex-assets"; then
      gh release download "cutex-$prev_label" -R "$repo" -p capabilities.json -p capabilities.json.minisig -D "$dir/previous" --clobber
      minisign -V -q -P "$(sed -n 2p "$pubkey_file")" -m "$dir/previous/capabilities.json" \
        || { echo "the published cutex-$prev_label/capabilities.json does not verify with $pubkey_file" >&2; exit 1; }
      prev_caps="$dir/previous/capabilities.json"
    elif [ -n "$meta_dir" ] && [ -f "$meta_dir/capabilities-$prev_label.json" ]; then
      prev_caps="$meta_dir/capabilities-$prev_label.json"
      echo "cutex-$prev_label has no capabilities.json: using the committed $prev_caps"
    else
      echo "cutex-$prev_label has no capabilities.json: pass --previous-capabilities (the index.json of" >&2
      echo "  \`cutex management schema export --out DIR\` run with the $prev_label binary)" >&2
      exit 2
    fi
  fi
  [ -z "$prev_caps" ] || margs+=(--previous-capabilities "$prev_caps")
  if [ -n "$(find "$dir/artifacts" -type f -name 'BUILD-INFO-component-*.json' | head -n 1)" ]; then
    margs+=(--component-dir "$dir/artifacts")
  fi
  if [ -n "$native_run" ]; then
    fetch "$owner/cute-codex" "$native_run" "$dir/native-artifacts" "$native_gh_token"
    margs+=(--native-dir "$dir/native-artifacts")
    mkdir -p "$dir/native"
    find "$dir/native-artifacts" -type f -name 'native-*.tar.gz' -exec cp {} "$dir/native/" \;
  fi
  [ -z "$meta" ] || margs+=(--meta "$meta")
  [ -z "$release" ] || margs+=(--release "$release")
  # The same publishedAt on every run in this dir: a rerun rebuilds a byte-identical manifest (signature reuse).
  [ -s "$dir/published-at" ] || date -u +%Y-%m-%dT%H:%M:%SZ > "$dir/published-at"
  margs+=(--published-at "$(cat "$dir/published-at")")
  echo "publishedAt $(cat "$dir/published-at") (the first run in $dir; delete $dir/published-at for a new one)"
  python3 "$here/upgrade-manifest.py" "${margs[@]}"
  # The fallback channel belongs to the official desktop distribution. Forks
  # may ship different runtimes and must not inherit our channel or assets.
  # Official organisation and the official backend repository (tethys-une-core since the 0.3.0
  # rename; with --owner senxiu-official no other repository gets this far).
  if [ "$official_owner" = 1 ] && [ "$(lower "$repo")" = senxiu-official/tethys-une-core ]; then
    runtime_gate="$here/runtime-coverage.py"
    [ -f "$runtime_gate" ] || runtime_gate="$here/projects/cutex/ci/runtime-coverage.py"
    python3 "$runtime_gate" "$out/manifest.json" --public-key "$pubkey_file"
  fi
  mkdir -p "$dir/channel"
  python3 "$here/upgrade-manifest.py" channel --manifest "$out/manifest.json" --out "$dir/channel"
  label="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["cutex"]["release"])' "$out/manifest.json")"
  native_version="$(python3 -c 'import json,sys; m=json.load(open(sys.argv[1])); print(m.get("native", {}).get("version", ""))' "$out/manifest.json")"
  mkdir -p "$dir/capabilities"
  python3 - "$dir/artifacts" "$dir/capabilities/capabilities.json" <<'PY'
import json, sys
from pathlib import Path
out = {}
for p in sorted(Path(sys.argv[1]).rglob("BUILD-INFO-*.json")):
    if p.name.startswith("BUILD-INFO-component-"):
        continue
    info = json.loads(p.read_text(encoding="utf-8"))
    out[info["platform"]] = sorted(info["capabilities"])
Path(sys.argv[2]).write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
PY
  # Exactly the archives the manifest names (never a glob: component archives share the download).
  python3 -c 'import json,sys; [print(a["name"]) for a in json.load(open(sys.argv[1]))["cutex"]["artifacts"].values()]' "$out/manifest.json" \
    | while read -r name; do
        path="$(find "$dir/artifacts" -type f -name "$name" | head -n 1)"
        [ -n "$path" ] || { echo "$name is in the manifest but not in the artifacts" >&2; exit 1; }
        cp "$path" "$out/"
      done
  # The bootstrap launchers (build-cutex.sh, cutex since 0.3.0): all platforms of the manifest or none.
  # They are signed and uploaded with the archives; the launcher fetches its own .minisig from cutex-<label>.
  python3 -c 'import json,sys; [print(p) for p in json.load(open(sys.argv[1]))["cutex"]["artifacts"]]' "$out/manifest.json" \
    > "$dir/platforms"
  launchers=0 missing=""
  while read -r platform; do
    name="cutex-bootstrap-$platform"
    case "$platform" in windows-*) name="$name.exe" ;; esac
    path="$(find "$dir/artifacts" -type f -name "$name" ! -path "*/SHA256SUMS/*" | head -n 1)"
    if [ -n "$path" ]; then cp "$path" "$out/"; launchers=$((launchers + 1)); else missing="$missing $name"; fi
  done < "$dir/platforms"
  if [ "$launchers" -gt 0 ] && [ -n "$missing" ]; then
    echo "the run built bootstrap launchers but not:$missing" >&2
    exit 1
  fi
  echo "bootstrap launchers: $launchers"
  # 0.3.x announces the bootstrap launchers (CHANGELOG, README, the desktop's download links): none is an error.
  case "$label" in
    0.3.*) [ "$launchers" -gt 0 ] || { echo "cutex $label must ship the bootstrap launchers (cutex-bootstrap-<platform>)" >&2; exit 1; } ;;
  esac
  # Components: "<tag> <archive name> <sha256>" per platform.
  python3 -c '
import json, sys
for name, c in json.load(open(sys.argv[1])).get("components", {}).items():
    for platform, a in c["artifacts"].items():
        print(a["tag"], a["name"], a["sha256"])
        if name == "antigravity-runtime" and c["version"] == "antigravity-r11":
            print(a["tag"], f"component-antigravity-r11-{platform}.tar.gz", a["sha256"])' "$out/manifest.json" > "$dir/component-assets"
  # Check each component version against what is already published; collect what is still to upload.
  : > "$dir/component-uploads"
  if [ -s "$dir/component-assets" ]; then
    mkdir -p "$dir/components" "$dir/published"
    while read -r ctag cname csha; do
      case "$cname" in
        component-antigravity-r11-*.tar.gz)
          path="$dir/components/component-antigravity-runtime-${cname#component-}" ;;
        *) path="$(find "$dir/artifacts" -type f -name "$cname" | head -n 1)" ;;
      esac
      [ -n "$path" ] || { echo "$cname is in the manifest but not in the artifacts" >&2; exit 1; }
      cp "$path" "$dir/components/$cname"
      [ "$(sha256sum "$dir/components/$cname" | cut -d' ' -f1)" = "$csha" ] || {
        echo "$ctag/$cname differs from the manifest" >&2; exit 1; }
      # 0.3.0: bytes fixed before the run (dsh/kimi rebuilt from the r361 inputs; claude-r83 originals;
      # job-service 0.1.5 as published with 0.2.10).
      case "$cname" in
        component-dsh-runtime-dsh-r11-*.tar.gz) want=987a6f15026fecdbcff868ab672f3a6c07c3caf855adc23dee1cb31d2be1fe12 ;;
        component-kimi-runtime-kimi-r15-*.tar.gz) want=402e8fad3be19831ffa81a10fb7a7c8e2222eec3cb33ffb9b4e2d02a173e2fd0 ;;
        component-claude-runtime-claude-r83-linux-x64.tar.gz) want=6b013f1709f2e9799c0ea42bfade18ec86ec1e0ff91312d3fabcbdc67b5cf527 ;;
        component-claude-runtime-claude-r83-windows-x64.tar.gz) want=4551664a23faf5c7b1289e172aafbad5ffa5571142d082c910143c1973ed4e72 ;;
        component-job-service-0.1.5-linux-x64.tar.gz) want=03c3e4c7f28cb6bff5ddb8707673390a68aae3936b39318970c523efab52d200 ;;
        *) want="" ;;
      esac
      [ -z "$want" ] || [ "$csha" = "$want" ] || {
        echo "$ctag/$cname is $csha, expected the pinned $want" >&2; exit 1; }
      rc=0; release_assets "$ctag" > "$dir/published/$ctag.assets" || rc=$?
      case "$path" in
        "$dir/artifacts/retained-components/"*)
          # These were not built in this run. Require the original release and
          # its detached signature, and never generate a replacement signature.
          if [ "$rc" != 0 ] || ! grep -qxF "$cname" "$dir/published/$ctag.assets" \
            || ! grep -qxF "$cname.minisig" "$dir/published/$ctag.assets"; then
            echo "Missing original published archive or signature for $ctag/$cname" >&2
            exit 1
          fi
          ;;
      esac
      if [ "$rc" = 0 ] && grep -qxF "$cname" "$dir/published/$ctag.assets"; then
        mkdir -p "$dir/published/$ctag"
        gh release download "$ctag" -R "$repo" -p "$cname" -D "$dir/published/$ctag" --clobber
        got="$(sha256sum "$dir/published/$ctag/$cname" | cut -d' ' -f1)"
        if [ "$got" != "$csha" ]; then
          echo "$ctag/$cname is already published with sha256 $got, but this run built $csha:" >&2
          echo "  a component version is immutable; bump components/<name>/component.json's version or make the build reproduce it" >&2
          exit 1
        fi
        echo "$ctag/$cname: already published, identical (not uploaded again)"
        if grep -qxF "$cname.minisig" "$dir/published/$ctag.assets"; then
          gh release download "$ctag" -R "$repo" -p "$cname.minisig" -D "$dir/published/$ctag" --clobber
          minisign -V -q -P "$(sed -n 2p "$pubkey_file")" -m "$dir/published/$ctag/$cname" \
            || { echo "the published $ctag/$cname.minisig does not verify with $pubkey_file" >&2; exit 1; }
          case "$path" in
            "$dir/artifacts/retained-components/"*) cmp "$path.minisig" "$dir/published/$ctag/$cname.minisig" ;;
          esac
          # Preserve the published detached signature after both its payload hash and signature verify.
          # A fresh randomized signature would fail immutable release-asset verification on upload.
          mkdir -p "$dir/signatures"
          cp "$dir/published/$ctag/$cname.minisig" "$dir/signatures/$csha-$cname.minisig"
        else
          echo "$ctag $cname.minisig" >> "$dir/component-uploads"
        fi
      else
        echo "$ctag $cname" >> "$dir/component-uploads"
        echo "$ctag $cname.minisig" >> "$dir/component-uploads"
      fi
    done < "$dir/component-assets"
  fi
fi

# 3. SHA256SUMS of the published files; reuse the kept signatures of byte-identical files (see the header),
# then one signing pass for the rest (one passphrase prompt, none if nothing is left) and a verify pass.
(cd "$out" && find . -maxdepth 1 -type f ! -name SHA256SUMS ! -name '*.minisig' -printf '%f\n' | LC_ALL=C sort | xargs sha256sum > SHA256SUMS)
to_sign=("$out"/*)
[ "$project" != cutex ] || to_sign+=("$dir/channel/channel.json" "$dir/capabilities/capabilities.json")
[ -z "$native_version" ] || to_sign+=("$dir"/native/*)
[ ! -d "$dir/components" ] || to_sign+=("$dir"/components/*)
pub="$(sed -n 2p "$pubkey_file")"
mkdir -p "$dir/signatures"
sig_cache() { printf '%s/signatures/%s-%s.minisig' "$dir" "$(sha256sum < "$1" | cut -d' ' -f1)" "$(basename "$1")"; }
need=() reused=0
for f in "${to_sign[@]}"; do
  c="$(sig_cache "$f")"
  if [ -f "$c" ] && minisign -V -q -P "$pub" -m "$f" -x "$c" > /dev/null 2>&1 && names_ok "$f" "$c" 2> /dev/null; then
    cp "$c" "$f.minisig"
    reused=$((reused + 1))
  else
    need+=("$f")
  fi
done
echo "signatures: $reused of ${#to_sign[@]} reused (byte-identical, verified with $pubkey_file), ${#need[@]} to sign"
if [ "$prepare_only" = 1 ]; then
  : > "$dir/unsigned"
  for f in ${need[@]+"${need[@]}"}; do printf '%s\t%s\n' "$(sig_cache "$f")" "$f" >> "$dir/unsigned"; done
  echo "prepared: $dir/unsigned"
  exit 0
fi
if [ ${#need[@]} -gt 0 ]; then
  if [ "$signed_only" = 1 ]; then
    echo "${#need[@]} files have no kept signature (changed since the signing pass?): ${need[*]}" >&2
    exit 1
  fi
  echo "signing ${#need[@]} files with $key"
  minisign_sign "${need[@]}"
fi
for f in "${to_sign[@]}"; do
  minisign -V -q -P "$pub" -m "$f"
  names_ok "$f" "$f.minisig" || exit 1
  cp "$f.minisig" "$(sig_cache "$f")"
done
echo "all signatures verify with $(sed -n 1p "$pubkey_file" | sed 's/.*key //')"
if [ -n "${runtime_gate:-}" ]; then
  python3 "$runtime_gate" "$out/manifest.json" --public-key "$pubkey_file"
fi

# 4. Upload (or print). Every release except channel-release is created as a draft (the Release workflow
# creates the --tag release as a draft too); a draft is published only after all its assets are uploaded
# and verified (downloaded again: byte-identical, signatures valid), so nobody sees a half-uploaded
# release. channel-release is updated last, after everything it points at is public.
do_gh() { if [ "$upload" = 1 ]; then (set -x; gh "$@"); else printf 'gh'; printf ' %q' "$@"; printf '\n'; fi; }
ensure_release() { # tag title notes [draft: 1 (default) | 0]: create the release only when it is absent
  local state commit draft=()
  state="$(release_state "$1")" || exit 1
  [ "$state" = absent ] || return 0
  [ "${4:-1}" = 0 ] || draft=(--draft)
  commit="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["cutex"]["commit"])' "$out/manifest.json")"
  do_gh release create "$1" -R "$repo" --target "$commit" ${draft[@]+"${draft[@]}"} --title "$2" --notes "$3" --latest=false
}
verify_release() { # tag file...: each file is on the release, byte-identical (a .minisig: verifies the local file)
  local t="$1" f n tmp
  shift
  tmp="$dir/verify/$t"
  rm -rf "$tmp"
  mkdir -p "$tmp"
  for f in "$@"; do
    n="$(basename "$f")"
    gh release download "$t" -R "$repo" -p "$n" -D "$tmp" --clobber || { echo "$t: $n is not on the release after the upload" >&2; exit 1; }
    case "$n" in
      *.minisig) minisign -V -q -P "$pub" -m "${f%.minisig}" -x "$tmp/$n" || { echo "$t/$n does not verify ${f%.minisig}" >&2; exit 1; }
                 names_ok "${f%.minisig}" "$tmp/$n" || exit 1 ;;
      *) [ "$(sha256sum < "$tmp/$n")" = "$(sha256sum < "$f")" ] || { echo "$t/$n differs from the local signed file" >&2; exit 1; } ;;
    esac
  done
  echo "$t: $# assets verified"
}
finish_release() { # tag latest(true|false) file...: verify, then publish the draft
  local t="$1" latest="$2"
  shift 2
  if [ "$upload" != 1 ]; then
    echo "# verify the $# assets of $t, then if it is a draft:"
    do_gh release edit "$t" -R "$repo" --draft=false "--latest=$latest"
    return
  fi
  verify_release "$t" "$@"
  local state
  state="$(release_state "$t")" || exit 1
  case "$state" in
    draft) do_gh release edit "$t" -R "$repo" --draft=false "--latest=$latest" ;;
    published) echo "$t: already published (left as it is)" ;;
    *) echo "$t: no such release after the upload" >&2; exit 1 ;;
  esac
}
if ! gh release view "$tag" -R "$repo" > /dev/null 2>&1; then
  msg="$repo has no release $tag: push the tag and let the Release workflow create it (as a draft)"
  if [ "$upload" = 1 ]; then echo "$msg" >&2; exit 1; fi
  echo "note: $msg"
fi
# release_state TAG: prints draft, published or absent (a read; also in a dry run). Any other failure
# (an API error, a rate limit, the network) fails, and every caller stops the run: an unreadable state
# must never count as "not published", or a published release would be uploaded again (--clobber).
release_state() {
  local out rc=0
  out="$(gh release view "$1" -R "$repo" --json isDraft -q .isDraft 2> "$dir/gh-state.err")" || rc=$?
  if [ "$rc" = 0 ]; then
    case "$out" in
      true) echo draft; return 0 ;;
      false) echo published; return 0 ;;
    esac
  elif grep -q "release not found" "$dir/gh-state.err"; then
    echo absent
    return 0
  fi
  echo "cannot read the state of release $1 in $repo (stopped; rerun when GitHub answers): $(head -c 300 "$dir/gh-state.err")" >&2
  return 1
}
if [ "$project" = cutex ]; then
  case "$phase" in
    stage)
      state="$(release_state "$tag")" || exit 1
      if [ "$state" = published ]; then
        echo "--phase stage keeps $tag a draft, but $repo already published it" >&2
        exit 1
      fi ;;
    open)
      state="$(release_state "cutex-$label")" || exit 1
      if [ "$state" != published ]; then
        echo "--phase open needs cutex-$label published by --phase stage first" >&2
        exit 1
      fi ;;
  esac
fi
# publish_set TAG LATEST FILE...: a draft (or a release still to create) gets the files uploaded,
# verified and then published; a published release is only verified: its assets are never uploaded again.
# With --upload the release exists here (ensure_release, or the Release workflow's draft): absent is an
# error. A dry run prints the commands for a release still to create.
publish_set() {
  local t="$1" latest="$2" state
  shift 2
  state="$(release_state "$t")" || exit 1
  case "$state" in
    published)
      verify_release "$t" "$@"
      echo "$t: already published; verified, nothing uploaded"
      return ;;
    absent)
      [ "$upload" != 1 ] || { echo "$t: no such release in $repo" >&2; exit 1; } ;;
  esac
  do_gh release upload "$t" -R "$repo" --clobber "$@"
  finish_release "$t" "$latest" "$@"
}
[ "$upload" = 1 ] || echo "--- not uploaded; the commands would be:"
# Backend order (CHANNEL contract 5.3): everything the manifest names (natives, components) is public
# before any release that carries a manifest (cutex-<label> with the archives and bootstrap launchers,
# then the human release); channel-release is last. A client that builds the cutex-<label> URL itself
# (fixed version, empty cache) therefore never sees a manifest whose files are not public yet.
if [ "$project" = cutex ]; then
  if [ -n "$native_version" ]; then
    ensure_release "native-$native_version" "cute-codex native $native_version (backend update files)" "cute-codex native files for cutex's in-app backend updates."
    # An existing native identity is immutable: verify present assets, then
    # upload only missing names. Keep the original public signatures and IDs.
    rc=0; release_assets "native-$native_version" > "$dir/native-assets" || rc=$?
    [ "$rc" = 0 ] || [ "$rc" = 3 ] || exit "$rc"
    native_present=() native_missing=()
    for f in "$dir"/native/*; do
      if grep -qxF "$(basename "$f")" "$dir/native-assets"; then
        native_present+=("$f")
      else
        native_missing+=("$f")
      fi
    done
    if [ ${#native_present[@]} -gt 0 ]; then
      verify_release "native-$native_version" "${native_present[@]}"
    fi
    if [ ${#native_missing[@]} -gt 0 ]; then
      do_gh release upload "native-$native_version" -R "$repo" "${native_missing[@]}"
    fi
    finish_release "native-$native_version" false "$dir"/native/*
  fi
  # Components before the channel flips: never --clobber (a published version is immutable). Every
  # component tag the manifest names is verified and, if still a draft (e.g. an earlier run stopped
  # before publishing), published.
  for ctag in $(cut -d' ' -f1 "$dir/component-assets" | sort -u); do
    files=()
    while read -r t f; do [ "$t" != "$ctag" ] || files+=("$dir/components/$f"); done < "$dir/component-uploads"
    if [ ${#files[@]} -gt 0 ]; then
      ensure_release "$ctag" "cutex component ${ctag#component-} (backend update files)" "Signed archive of an optional cutex component, installed by cutex on hosts that ask for it."
      do_gh release upload "$ctag" -R "$repo" "${files[@]}"
    fi
    files=()
    while read -r t f _; do [ "$t" != "$ctag" ] || files+=("$dir/components/$f" "$dir/components/$f.minisig"); done < "$dir/component-assets"
    finish_release "$ctag" false "${files[@]}"
  done
  cutex_files=("$out"/manifest.json "$out"/manifest.json.minisig "$out"/cutex-*.tar.gz "$out"/cutex-*.tar.gz.minisig
    "$dir/capabilities/capabilities.json" "$dir/capabilities/capabilities.json.minisig")
  for f in "$out"/cutex-bootstrap-*; do [ ! -f "$f" ] || cutex_files+=("$f"); done
  series_name=""
  case "$label" in 0.3.*) series_name=" Everflow" ;; 0.2.*) series_name=" Beautiful World" ;; 0.1.*) series_name=" First Take" ;; esac
  ensure_release "cutex-$label" "cutex $label$series_name (backend update files)" "Signed files for cutex's in-app backend updates. To install by hand, use the $tag release."
  publish_set "cutex-$label" false "${cutex_files[@]}"
  if [ "$upload" = 1 ] && [ -n "$runtime_gate" ]; then
    # Anonymous readback of published assets before the human release and the update pointer.
    python3 "$runtime_gate" "$out/manifest.json" --public-key "$pubkey_file" --readback "cutex-$label" --repo "$repo"
  fi
  if [ "$phase" = stage ]; then
    echo "stage done: native, components and cutex-$label published (not latest); $tag stays a draft and"
    echo "channel-release is unchanged. Check the published files, then run --phase open with the same signed bytes."
    # The pointer open will publish is already signed (signing covers every file before any upload): the
    # pre-release check may serve exactly these bytes from a local mirror; open uploads them unchanged.
    echo "channel.json for open (signed, not uploaded): sha256 $(sha256sum < "$dir/channel/channel.json" | cut -c1-64)," \
      "channel.json.minisig sha256 $(sha256sum < "$dir/channel/channel.json.minisig" | cut -c1-64)"
    echo "done: $dir"
    exit 0
  fi
fi
publish_set "$tag" true "$out"/*
if [ "$project" = cutex ]; then
  ensure_release channel-release "channel: release" "Pointer to the current cutex release for in-app backend updates." 0
  do_gh release upload channel-release -R "$repo" --clobber "$dir/channel/channel.json" "$dir/channel/channel.json.minisig"
  [ "$upload" != 1 ] || verify_release channel-release "$dir/channel/channel.json" "$dir/channel/channel.json.minisig"
fi
echo "done: $dir"
