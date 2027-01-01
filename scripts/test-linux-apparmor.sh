#!/usr/bin/env bash
# Tests scripts/lib/linux-apparmor.sh against stub sysctl / /etc/apparmor.d / policy dirs (no sudo).
#   bash scripts/test-linux-apparmor.sh
set -euo pipefail
. "$(dirname -- "${BASH_SOURCE[0]}")/lib/linux-apparmor.sh"

t="$(mktemp -d)"
trap 'rm -rf "$t"' EXIT
fails=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fails=$((fails + 1)); fi; }
reset() {
  rm -rf "$t/etc" "$t/policy" "$t/out" "$t/base"
  mkdir -p "$t/etc/abi" "$t/policy" "$t/base"
  export CUTEX_TEST_APPARMOR_SYSCTL="$t/sysctl" CUTEX_TEST_APPARMOR_ETC="$t/etc" CUTEX_TEST_APPARMOR_POLICY="$t/policy"
}
base="$t/base"
legacy="$(realpath -m "$base")/releases/*/cutex"
attach="$(realpath -m "$base")/releases/*/{cutex,tethys-une}"
run() { rc=0; msg="$(apparmor_userns_check "$base" "$t/out")" || rc=$?; }

reset; echo 0 > "$t/sysctl"; run
check "restriction off: nothing to do" '[ $rc = 0 ] && [ -z "$msg" ] && [ ! -e "$t/out" ]'

reset; rm -f "$t/sysctl"; run
check "no sysctl (older kernel): nothing to do" '[ $rc = 0 ] && [ ! -e "$t/out" ]'

reset; echo 1 > "$t/sysctl"; run
check "restricted, no profile: generated" '[ $rc = 1 ] && [ -f "$t/out" ]'
check "profile attaches the releases glob" 'grep -qF "profile cutex-desktop \"$attach\" flags=(unconfined) {" "$t/out"'
check "profile allows userns" 'grep -qx "  userns," "$t/out" && grep -qF "abi <abi/4.0>," "$t/out" && grep -qF "include if exists <local/cutex-desktop>" "$t/out"'
check "prints install command" 'grep -qF "sudo install -m 644 $t/out $t/etc/cutex-desktop" <<<"$msg"'
check "prints load command" 'grep -qF "sudo apparmor_parser -r $t/etc/cutex-desktop" <<<"$msg"'

reset; echo 1 > "$t/sysctl"; run; cp "$t/out" "$t/etc/cutex-desktop"; rm "$t/out"; run
check "present, not loaded: parser command only" '[ $rc = 1 ] && [ ! -e "$t/out" ] && grep -qF "sudo apparmor_parser -r $t/etc/cutex-desktop" <<<"$msg" && ! grep -q "sudo install" <<<"$msg"'
mkdir "$t/policy/cutex-desktop.4"; run
check "no active attachment: cannot verify" '[ $rc = 1 ] && ! grep -q "sudo install" <<<"$msg"'
echo '<unknown>' > "$t/policy/cutex-desktop.4/attach"; run
check "unknown with unique loaded name and dual disk profile: explain fallback and reload" '[ $rc = 0 ] && [ ! -e "$t/out" ] && grep -qF "<unknown>" <<<"$msg" && grep -qF "apparmor_parser -r $t/etc/cutex-desktop" <<<"$msg" && ! grep -q "sudo install" <<<"$msg"'
ln -s cutex-desktop.4 "$t/policy/cutex-desktop.6"; run
check "unknown with a linked active entry: stop" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg"'
rm "$t/policy/cutex-desktop.6"
mkdir "$t/policy/cutex-desktop.5"; run
check "unknown with duplicate loaded names: stop" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg"'
rmdir "$t/policy/cutex-desktop.5"
: > "$t/policy/cutex-desktop.4/attach"; run
check "empty attachment is not the unknown marker" '[ $rc = 1 ] && ! grep -q "sudo install" <<<"$msg"'
echo '<unknown> extra' > "$t/policy/cutex-desktop.4/attach"; run
check "only the exact unknown marker gets the fallback" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg"'
echo "/elsewhere$attach" > "$t/policy/cutex-desktop.4/attach"; run
check "another install active: no replacement instructions" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg"'
echo "$legacy" > "$t/policy/cutex-desktop.4/attach"; run
check "old name still loaded: reload required" '[ $rc = 1 ] && grep -q "apparmor_parser" <<<"$msg"'
echo "$attach" > "$t/policy/cutex-desktop.4/attach"; run
check "present and loaded: nothing to do" '[ $rc = 0 ] && [ ! -e "$t/out" ] && grep -q "allows user namespaces" <<<"$msg"'

reset; echo 1 > "$t/sysctl"
printf 'abi <abi/5.0>,\ninclude <tunables/global>\nprofile cutex-desktop %s flags=(unconfined) {\n  userns,\n}\n' "$attach" > "$t/etc/cutex-desktop"
mkdir "$t/policy/cutex-desktop.1"; echo "$attach" > "$t/policy/cutex-desktop.1/attach"; run
check "hand-written unquoted profile (abi 5.0) is recognised" '[ $rc = 0 ] && [ ! -e "$t/out" ]'

echo '<unknown>' > "$t/policy/cutex-desktop.1/attach"; run
check "unknown with unique custom dual profile: no overwrite" '[ $rc = 0 ] && ! grep -q sudo <<<"$msg" && [ ! -e "$t/out" ]'
apparmor_profile_text cutex-desktop "/other$attach" > "$t/etc/second"; run
check "unknown with same profile name for another root on disk: stop" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg"'
cp "$t/etc/cutex-desktop" "$t/etc/second"; run
check "unknown with duplicate disk files: stop" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg"'
cat "$t/etc/second" >> "$t/etc/cutex-desktop"; rm "$t/etc/second"; run
check "unknown with duplicate declarations in one file: stop" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg"'
printf 'profile cutex-desktop "%s" flags=(unconfined) {\n  # userns,\n}\n' "$attach" > "$t/etc/cutex-desktop"; run
check "unknown needs a real userns rule" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg"'
printf 'profile other "/other" {\n  userns,\n}\n' >> "$t/etc/cutex-desktop"; run
check "unknown cannot borrow userns from another declaration" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg"'
apparmor_profile_text cutex-desktop "$attach" > "$t/etc/cutex-desktop"
mv "$t/policy/cutex-desktop.1" "$t/policy/other.1"; run
check "unknown needs a matching loaded name" '[ $rc = 1 ] && grep -q "apparmor_parser" <<<"$msg"'

reset; echo 1 > "$t/sysctl"
printf 'profile cutex-desktop /elsewhere%s flags=(unconfined) {\n  userns,\n}\n' "$attach" > "$t/etc/cutex-desktop"
mkdir "$t/policy/cutex-desktop.1"; run
check "a profile for another base does not count; new name" '[ $rc = 1 ] && grep -qE "^profile cutex-desktop-[0-9a-f]{8} " "$t/out" && grep -qF "$t/etc/cutex-desktop-" <<<"$msg"'

reset; echo 1 > "$t/sysctl"
apparmor_profile_text cutex-desktop "$legacy" > "$t/etc/cutex-desktop"; run
check "managed single name: reuse profile, only attachment changes" '[ $rc = 1 ] && cmp -s "$t/out" <(apparmor_profile_text cutex-desktop "$attach") && cmp -s "$t/etc/cutex-desktop" <(apparmor_profile_text cutex-desktop "$legacy")'

mkdir "$t/policy/cutex-desktop.1"; echo '<unknown>' > "$t/policy/cutex-desktop.1/attach"; run
check "unknown with managed legacy profile: propose migration" '[ $rc = 1 ] && grep -qF "sudo install -m 644 $t/out $t/etc/cutex-desktop" <<<"$msg" && grep -q "apparmor_parser" <<<"$msg" && cmp -s "$t/out" <(apparmor_profile_text cutex-desktop "$attach") && cmp -s "$t/etc/cutex-desktop" <(apparmor_profile_text cutex-desktop "$legacy")'
echo '# manual' >> "$t/etc/cutex-desktop"; run
check "unknown with edited legacy profile: preserve" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg" && grep -q "# manual" "$t/etc/cutex-desktop"'

reset; echo 1 > "$t/sysctl"
mkdir "$t/policy/cutex-desktop.1"; echo '<unknown>' > "$t/policy/cutex-desktop.1/attach"; run
check "unknown with no disk file: cannot identify active installation" '[ $rc = 1 ] && [ ! -e "$t/out" ] && ! grep -q sudo <<<"$msg"'

hash="cutex-desktop-$(printf '%s' "$base" | sha256sum | cut -c1-8)"
reset; echo 1 > "$t/sysctl"
apparmor_profile_text "$hash" "$legacy" > "$t/etc/$hash"; run
check "managed hashed name remains stable even after first install removed" '[ $rc = 1 ] && cmp -s "$t/out" <(apparmor_profile_text "$hash" "$attach")'
mkdir "$t/policy/$hash.3"; echo '<unknown>' > "$t/policy/$hash.3/attach"
apparmor_profile_text "$hash" "$attach" > "$t/etc/$hash"; run
check "unknown with matching hashed installation" '[ $rc = 0 ] && grep -qF "apparmor_parser -r $t/etc/$hash" <<<"$msg"'
apparmor_profile_text "$hash" "$legacy" > "$t/etc/$hash"
echo '# local edit' >> "$t/etc/$hash"; run
check "preserve edited profile" '[ $rc = 1 ] && ! grep -q sudo <<<"$msg" && grep -q "local edit" "$t/etc/$hash"'
reset; echo 1 > "$t/sysctl"
touch "$t/etc/cutex-desktop" "$t/etc/$hash"; run
check "both names taken: no overwrite instructions" '[ $rc = 1 ] && [ ! -e "$t/out" ] && ! grep -q sudo <<<"$msg"'
reset; echo 1 > "$t/sysctl"
echo keep > "$t/foreign"; ln -s "$t/foreign" "$t/out"; run
check "do not follow output symlinks" '[ $rc = 1 ] && [ "$(cat "$t/foreign")" = keep ] && ! grep -q sudo <<<"$msg"'
reset; echo 1 > "$t/sysctl"; echo keep > "$t/out"; run
check "preserve unrecognized generated-file path" '[ $rc = 1 ] && [ "$(cat "$t/out")" = keep ] && ! grep -q sudo <<<"$msg"'
reset; echo 1 > "$t/sysctl"; run; run
check "regenerate unchanged proposal" '[ $rc = 1 ] && grep -q "sudo install" <<<"$msg"'
reset; echo 1 > "$t/sysctl"
real="$t/安装 根"
mkdir "$real"; ln -s "$real" "$t/link"
rc=0; msg="$(bash "$(dirname -- "$0")/lib/linux-apparmor.sh" "$t/link")" || rc=$?
check "standalone helper resolves symlinks and quotes Unicode paths" '[ $rc = 1 ] && grep -qF "$real/releases/*/{cutex,tethys-une}" "$real/apparmor-cutex-desktop" && grep -qF "$(printf %q "$real/apparmor-cutex-desktop")" <<<"$msg"'

for invalid in 'a\b' 'a*b' 'a"b' 'a[b' 'a{b' 'a@b' $'a\nb'; do
  reset; echo 1 > "$t/sysctl"; base="$t/$invalid"; mkdir -p "$base"; run
  check "reject nonliteral base $(printf %q "$invalid")" '[ $rc = 1 ] && [ ! -e "$t/out" ] && ! grep -q sudo <<<"$msg"'
done
reset; echo 1 > "$t/sysctl"; base="$t/base,x"; mkdir -p "$base"; run
check "glob characters in base: no profile, note" '[ $rc = 1 ] && [ ! -e "$t/out" ] && grep -q "no profile was generated" <<<"$msg"'

[ "$fails" = 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
