#!/bin/sh
# Run peixAIrada as a Linux login service (a systemd user unit) — launchd.sh's twin (2026-11-28). launchd.sh hands
# itself here on Linux, so every caller (make server, the updater's restart, the notes) names the one script:
#   scripts/launchd.sh install     # write ~/.config/systemd/user/peixairada.service, enable it, start it now
#   scripts/launchd.sh restart [--after N]   # restart the server after a change to it — the drawers stay; N s first
#   scripts/launchd.sh open        # where the key is: no tab can be opened with it from here (no osascript)
#   scripts/launchd.sh uninstall   # stop it and remove the unit
#   scripts/launchd.sh status      # is it running?
#   scripts/launchd.sh logs        # follow its journal
#   scripts/launchd.sh print       # show the unit that would be installed
# PORT, CHROME, this shell's PATH and its node are baked into the unit at install time, as into the Mac's plist — after
# switching Node versions or moving a CLI, install again. **KillMode=process is the line that matters**: systemd stops
# every process in a unit's cgroup, and each drawer's holder is the server's child — without it a restart would end
# every chat in a drawer.
set -eu
UNIT=peixairada.service
DIR=$(cd "$(dirname "$0")/.." && pwd -P)
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT_FILE="$UNIT_DIR/$UNIT"
PORT="${PORT:-7331}"
STATE_DIR=$(dirname "${STATE_FILE:-${XDG_STATE_HOME:-$HOME/.local/state}/peixairada/state.json}")
NODE=$(command -v node || true)
[ -n "$NODE" ] || { echo "node not found in PATH" >&2; exit 1; }
NODE="$(cd "$(dirname "$NODE")" && pwd -P)/$(basename "$NODE")"   # the real binary, not a version manager's shim
# the CLIs the server shells out to are wherever this shell finds them, then the system's: absolute entries, once each,
# none of npm's own (a shell under `npm start`, or a drawer of its server, has every node_modules/.bin up the folders)
AGENT_PATH=$(printf '%s' "$PATH:/usr/local/bin:/usr/bin:/bin" | awk -v RS=: -v ORS=: '/^\// && !/\/node_modules(\/|$)/ && !seen[$0]++' | sed -e 's/:$//')

# A value in a unit file: in double quotes, \ and " escaped, % doubled (a specifier's otherwise); a command's word also
# doubles $, which ExecStart expands.
quoted() { printf '"%s"' "$(printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/%/%%/g')"; }
word() { quoted "$(printf '%s' "$1" | sed -e 's/\$/$$/g')"; }

unit() {
  cat <<UNIT
[Unit]
Description=peixAIrada — one board for every Claude Code chat

[Service]
ExecStart=$(word "$NODE") $(word "$DIR/server.mjs")
WorkingDirectory=$(printf '%s' "$DIR" | sed -e 's/%/%%/g')
Environment=$(quoted "PORT=$PORT")
Environment=$(quoted "PATH=$AGENT_PATH")$(if [ -n "${CHROME:-}" ]; then printf '\nEnvironment=%s' "$(quoted "CHROME=$CHROME")"; fi)
Restart=always
RestartSec=2
# the drawers' holders are the server's children, in its cgroup: a stop or a restart ends the server alone
KillMode=process

[Install]
WantedBy=default.target
UNIT
}

need_systemd() {
  command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1 && return
  echo "no systemd user manager here — on WSL, [boot] systemd=true in /etc/wsl.conf and wsl --shutdown; else npm start" >&2
  exit 1
}

alive() { curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/api/alive"; }

# From a drawer, detached with every argument, as launchd.sh does: the script does not bet on outliving the server
case "${1:-}" in install|restart|uninstall)
  case " $* " in *" --detached "*) ;; *)
    if [ -n "${PEIXAIRADA_DRAWER:-}" ]; then
      OUT="${XDG_CACHE_HOME:-$HOME/.cache}/peixairada"; mkdir -p -m 700 "$OUT"; OUT="$OUT/peixairada-systemd.log"
      echo "› this terminal is a peixAIrada drawer: running detached so the change outlives it — log: $OUT"
      nohup "$0" "$@" --detached >"$OUT" 2>&1 </dev/null &
      exit 0
    fi;;
  esac;;
esac

case "${1:-}" in
  install)
    need_systemd
    mkdir -p "$UNIT_DIR"
    # the new unit checked before the old one goes, as the plist is: one systemd refuses must not leave no server.
    # verify exits 0 on a line it ignores (a bad KillMode is "ignoring"), so any word about the file is a failure
    unit > "$UNIT_FILE.new"
    CHECK=$(mktemp -d); cp "$UNIT_FILE.new" "$CHECK/$UNIT"
    if ! systemd-analyze --user verify "$CHECK/$UNIT" >"$CHECK/out" 2>&1 || grep -qF "$CHECK/$UNIT" "$CHECK/out"; then
      cat "$CHECK/out" >&2; rm -rf "$CHECK"
      echo "the unit does not verify — the service is left as it was: $UNIT_FILE.new" >&2; exit 1
    fi
    rm -rf "$CHECK"
    # a server started by hand holds the port: the service's waits for it (the boot retries a busy port), so say so
    if alive && ! systemctl --user is-active -q "$UNIT"; then
      echo "› something already answers on $PORT (npm start?): the service's server waits until it stops"
    fi
    mv "$UNIT_FILE.new" "$UNIT_FILE"
    systemctl --user daemon-reload
    systemctl --user enable -q "$UNIT"
    systemctl --user restart "$UNIT"   # a running one takes the new unit; a stopped one starts
    echo "installed $UNIT → http://127.0.0.1:$PORT   (logs: scripts/launchd.sh logs)"
    if [ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null || true)" != yes ]; then
      echo "› it runs while you are logged in; to start it at boot with no one logged in: loginctl enable-linger"
    fi;;
  restart)
    need_systemd
    AFTER=0; shift
    while [ $# -gt 0 ]; do case "$1" in --after) AFTER="${2:-0}"; shift; shift;; *) shift;; esac; done
    if [ "$AFTER" -gt 0 ] 2>/dev/null; then echo "› restarting in $AFTER s"; sleep "$AFTER"; fi
    systemctl --user restart "$UNIT" && echo "restarted $UNIT — the drawers hang off their holders and stay";;
  open)   # the tab with a ticket is osascript's alone: here the page is given the key by hand, once per browser
    echo "› open http://127.0.0.1:$PORT — the board's key is in $STATE_DIR/key"
    echo "  in the page's console: localStorage.setItem('peixairada-key', '<the key>'); location.reload()";;
  uninstall)
    need_systemd
    systemctl --user disable -q --now "$UNIT" 2>/dev/null || true
    rm -f "$UNIT_FILE"; systemctl --user daemon-reload
    echo "removed $UNIT — the drawers' holders are left running, as on the Mac";;
  status)
    need_systemd
    systemctl --user --no-pager -n 0 status "$UNIT" 2>/dev/null || { [ -f "$UNIT_FILE" ] || echo "$UNIT is not installed"; };;
  logs) journalctl --user -u "$UNIT" -n 50 -f;;
  print) unit;;
  *) sed -n '2,10p' "$0"; exit 1;;
esac
