#!/usr/bin/env bash
set -euo pipefail

# Idempotent installer for ChimeraOS / SteamOS / immutable Linux hosts (lives 100% in $HOME).
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The PC (user@host) is the first argument, else GAMESLATE_PC from the environment or the
# git-ignored .env.local (see .env.local.example).
if [ -z "${1:-}" ] && [ -z "${GAMESLATE_PC:-}" ] && [ -f "$ROOT_DIR/.env.local" ]; then
  GAMESLATE_PC="$(sed -n 's/^GAMESLATE_PC=//p' "$ROOT_DIR/.env.local")"
fi
HOST="${1:-${GAMESLATE_PC:?pass the gaming PC as user@host, or set GAMESLATE_PC (see .env.local.example)}}"
NODE_VER="v22.14.0"
# node-v22.14.0-linux-x64.tar.xz's line in nodejs.org's SHASUMS256.txt (its signature checked
# against nodejs/release-keys); change it with NODE_VER (security audit 2026-12-12, L8)
NODE_SHA256="69b09dba5c8dcb05c4e4273a4340db1005abeafe3927efda2bc5b249e80437ec"

echo "==> Syncing GameSlate bundle and web SPA to $HOST..."
# the unit's sandbox needs the folders it may write to exist before it starts (226/NAMESPACE)
ssh "$HOST" 'mkdir -p ~/.local/share/gameslate/web ~/.local/bin ~/.config/systemd/user ~/.local/share/gameslate/installed ~/.local/share/gameslate/local-assets ~/.local/share/gameslate/downloads'

scp "$ROOT_DIR/dist/gameslate.mjs" "$HOST:~/.local/share/gameslate/gameslate.mjs"
# the developer tool `gameslate drive` (gs-game calls it): the gaming PC is the developer's test
# machine, so it gets the file no player build ships (PRINCIPLES-14, #337)
scp "$ROOT_DIR/dist/gameslate-drive.mjs" "$HOST:~/.local/share/gameslate/gameslate-drive.mjs"
scp "$ROOT_DIR/tools/harness/remote-agent.py" "$HOST:~/.local/share/gameslate/harness-agent.py"
scp -r "$ROOT_DIR/packages/web/dist/"* "$HOST:~/.local/share/gameslate/web/"
scp "$ROOT_DIR/deploy/gameslate.service" "$HOST:~/.config/systemd/user/gameslate.service"
scp "$ROOT_DIR/deploy/gameslate" "$HOST:~/.local/bin/gameslate"
# the entry in Steam (STEAMENTRY-01), and the command of the one it replaced (PAIRING-19)
scp "$ROOT_DIR/deploy/gs-steam-entry" "$ROOT_DIR/deploy/gs-steam-entry.mjs" "$ROOT_DIR/deploy/gs-reset-pairing" "$HOST:~/.local/bin/"

echo "==> Configuring Node runtime, GameSlate CLI, Steam wrappers (PD + SoH + 2S2H + TS2), and systemd service on $HOST..."
ssh "$HOST" "NODE_VER='$NODE_VER' NODE_SHA256='$NODE_SHA256' bash -s" <<'REMOTE'
set -euo pipefail

rm -rf /tmp/inspect_soh /tmp/inspect_2ship

if [ ! -x "$HOME/.local/share/gameslate/node/bin/node" ]; then
  cd /tmp
  curl -fsSLO "https://nodejs.org/dist/${NODE_VER}/node-${NODE_VER}-linux-x64.tar.xz"
  # a mismatch stops the install (set -e) before anything is unpacked
  echo "${NODE_SHA256}  node-${NODE_VER}-linux-x64.tar.xz" | sha256sum -c - || {
    rm -f "node-${NODE_VER}-linux-x64.tar.xz"
    echo "node-${NODE_VER}-linux-x64.tar.xz doesn't match its pinned sha256" >&2
    exit 1
  }
  rm -rf "$HOME/.local/share/gameslate/node"
  mkdir -p "$HOME/.local/share/gameslate/node"
  tar -xJf "node-${NODE_VER}-linux-x64.tar.xz" --strip-components=1 -C "$HOME/.local/share/gameslate/node"
  rm -f "node-${NODE_VER}-linux-x64.tar.xz"
fi

chmod +x "$HOME/.local/bin/gameslate"
chmod +x "$HOME/.local/bin/gs-steam-entry" "$HOME/.local/bin/gs-reset-pairing"
# the entry in Steam (STEAMENTRY-01): ChimeraOS adds it at Steam's next start, so nothing restarts
# Steam here; `gs-steam-entry shortcut remove` takes it out again. Where Steam is open and the entry
# can't be added yet, it says so and the install goes on
"$HOME/.local/bin/gs-steam-entry" shortcut add || true

install_elf_wrapper() {
  local dir="$1"
  local bin_name="$2"
  if [ -d "$dir" ]; then
    cd "$dir"
    if [ ! -f "${bin_name}.bin" ] && [ -f "$bin_name" ] && python3 -c "import sys; sys.exit(0 if open('${bin_name}','rb').read(4)==b'\x7fELF' else 1)"; then
      mv "$bin_name" "${bin_name}.bin"
      echo "Moved ELF binary ${dir}/${bin_name} -> ${bin_name}.bin"
    fi
    if [ -f "${bin_name}.bin" ] && python3 -c "import sys; sys.exit(0 if open('${bin_name}.bin','rb').read(4)==b'\x7fELF' else 1)"; then
      cat <<INNER > "$bin_name"
#!/usr/bin/env bash
cd "\$(dirname "\$0")"
if [ -x "\$HOME/.local/bin/gameslate" ] && [ -z "\${GAMESLATE_WRAPPED:-}" ]; then
  export GAMESLATE_WRAPPED=1
  exec "\$HOME/.local/bin/gameslate" run -- "./${bin_name}.bin" "\$@"
else
  exec "./${bin_name}.bin" "\$@"
fi
INNER
      chmod +x "$bin_name"
      echo "Installed GameSlate Steam wrapper at ${dir}/${bin_name}"
    fi
  fi
}

install_elf_wrapper "$HOME/Games/PerfectDark" "pd.pal.x86_64"
install_elf_wrapper "$HOME/Games/ShipOfHarkinan" "soh.appimage"
install_elf_wrapper "$HOME/Games/2Ship2Harkinan" "2ship.appimage"

install_script_wrapper() {
  local script_path="$1"
  if [ -f "$script_path" ] && ! grep -q "GAMESLATE_WRAPPED" "$script_path"; then
    python3 - "$script_path" <<'PY'
import sys
p = sys.argv[1]
txt = open(p, "r", encoding="utf-8").read()
hook = (
    '\nif [ -x "$HOME/.local/bin/gameslate" ] && [ -z "${GAMESLATE_WRAPPED:-}" ]; then\n'
    '  export GAMESLATE_WRAPPED=1\n'
    '  exec "$HOME/.local/bin/gameslate" run -- "$0" "$@"\n'
    'fi\n'
)
if "set -euo pipefail" in txt:
    txt = txt.replace("set -euo pipefail\n", "set -euo pipefail\n" + hook, 1)
else:
    lines = txt.splitlines(keepends=True)
    txt = lines[0] + hook + "".join(lines[1:])
open(p, "w", encoding="utf-8").write(txt)
PY
    chmod +x "$script_path"
    echo "Installed GameSlate Steam wrapper hook into ${script_path}"
  fi
}

install_script_wrapper "$HOME/Games/TimeSplitters2/launch-ts2.sh"

systemctl --user daemon-reload
systemctl --user enable gameslate.service
systemctl --user restart gameslate.service
sleep 1
systemctl --user status gameslate.service --no-pager | head -n 15
# `gameslate status` asks the running copy (PAIRING-20): a first start makes its certificates
# and loads its plugins before it answers, so it is asked for up to a minute
answered=0
for _ in $(seq 1 60); do
  if "$HOME/.local/bin/gameslate" status > /tmp/gameslate-status.$$ 2>&1; then answered=1; break; fi
  sleep 1
done
cat /tmp/gameslate-status.$$
rm -f /tmp/gameslate-status.$$
[ "$answered" = 1 ]
# GameSlate's page is not opened from here: this runs over SSH, so it prints the link, and the
# first device to open GameSlate becomes its primary device (PAIRING-52; its decision is
# `gameslate install-open`'s, which opens nothing in an SSH session)
# a GameSlate that stopped answering after the status above doesn't fail the whole install
"$HOME/.local/bin/gameslate" install-open || echo "GameSlate couldn't say whether to open its page: open http://localhost:4310/ on this PC, or the link above."
REMOTE
