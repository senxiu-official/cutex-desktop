#!/bin/bash
set -Eeuo pipefail
cd -- "$(dirname -- "$0")"
exec 9>worker.lock
flock -n 9

failure_template=failed.json
failed() {
  cp -- "$failure_template" receipt.new
  mv -f -- receipt.new receipt.json
}
trap failed ERR

check_target() {
  local pathname=$1 identity=$2
  if [[ ! -e "$pathname" && ! -L "$pathname" ]]; then return 0; fi
  local parent
  parent="$(dirname -- "$pathname")"
  [[ "$(realpath -e -- "$parent")" == "$parent" ]]
  [[ "$(stat -c '%d:%i' -- "$pathname")" == "$identity" ]]
}

clean_target() {
  local pathname=$1 identity=$2 mode=$3 index=$4 mounted
  if [[ -e "completed-$index" ]]; then return; fi
  check_target "$pathname" "$identity"
  if [[ "$mode" == dir && -d "$pathname" && ! -L "$pathname" ]]; then
    while IFS=' ' read -r _ _ _ _ mounted _; do
      mounted="$(printf '%b' "$mounted")"
      [[ "$mounted" != "$pathname" && "$mounted" != "$pathname/"* ]]
    done < /proc/self/mountinfo
    rm --one-file-system -rf -- "$pathname"
  else
    rm -f -- "$pathname"
  fi
  : > "completed-$index"
}

wait_for_app() {
  local pid=$1 start=$2 seconds=0 status
  while [[ -r "/proc/$pid/stat" ]]; do
    status="$(cat "/proc/$pid/stat" 2>/dev/null || true)"
    [[ -n "$status" ]] || break
    status="${status##*) }"
    read -r -a fields <<< "$status"
    [[ "${fields[19]:-}" == "$start" && "${fields[0]:-}" != Z ]] || break
    [[ "$seconds" -lt 60 ]]
    sleep 1
    seconds=$((seconds + 1))
  done
}

wait_for_backend() {
  local receipt=$1 seconds=0
  while ! grep -Eq '"status"[[:space:]]*:[[:space:]]*"completed"' "$receipt"; do
    if grep -Eq '"status"[[:space:]]*:[[:space:]]*"failed"' "$receipt"; then
      failure_template=backendCleanupFailed.json
      return 1
    fi
    if [[ "$seconds" -ge 1800 ]]; then
      failure_template=backendCleanupPending.json
      return 1
    fi
    sleep 1
    seconds=$((seconds + 1))
  done
}

check_app_stopped() {
  local base=$1 exe process
  for process in /proc/[0-9]*/exe; do
    exe="$(readlink -- "$process" 2>/dev/null)" || continue
    [[ "$exe" != "$base/"* ]]
  done
}

remove_empty_base() {
  local pathname=$1 identity=$2
  check_target "$pathname" "$identity"
  if [[ -d "$pathname" ]]; then
    shopt -s nullglob dotglob
    local children=("$pathname"/*)
    if (("${#children[@]}" == 0)); then rmdir -- "$pathname"; fi
  fi
}

refresh_menus() {
  if command -v update-desktop-database >/dev/null; then update-desktop-database "$1/applications" || true; fi
  if command -v gtk-update-icon-cache >/dev/null && [[ -e "$1/icons/hicolor/index.theme" ]]; then
    gtk-update-icon-cache "$1/icons/hicolor" || true
  fi
  if command -v kbuildsycoca6 >/dev/null; then kbuildsycoca6 || true
  elif command -v kbuildsycoca5 >/dev/null; then kbuildsycoca5 || true
  fi
}

if grep -Eq '"status"[[:space:]]*:[[:space:]]*"completed"' receipt.json; then exit 0; fi
source ./plan.sh
cp -- completed.json receipt.new
mv -f -- receipt.new receipt.json
