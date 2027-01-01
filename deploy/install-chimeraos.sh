#!/usr/bin/env bash
set -euo pipefail

# Idempotent installer for ChimeraOS / SteamOS / immutable Linux hosts (lives 100% in $HOME).
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The PC (user@host) is the first argument, else MABEL_PC from the environment or the
# git-ignored .env.local (see .env.local.example).
if [ -z "${1:-}" ] && [ -z "${MABEL_PC:-}" ] && [ -f "$ROOT_DIR/.env.local" ]; then
  MABEL_PC="$(sed -n 's/^MABEL_PC=//p' "$ROOT_DIR/.env.local")"
fi
HOST="${1:-${MABEL_PC:?pass the gaming PC as user@host, or set MABEL_PC (see .env.local.example)}}"
NODE_VER="v22.14.0"
# node-v22.14.0-linux-x64.tar.xz's line in nodejs.org's SHASUMS256.txt (its signature checked
# against nodejs/release-keys); change it with NODE_VER (security audit 2026-12-12, L8)
NODE_SHA256="69b09dba5c8dcb05c4e4273a4340db1005abeafe3927efda2bc5b249e80437ec"

echo "==> Syncing Mabel bundle and web SPA to $HOST..."
# the unit's sandbox needs the folders it may write to exist before it starts (226/NAMESPACE)
ssh "$HOST" 'mkdir -p ~/.local/share/mabel/web ~/.local/bin ~/.config/systemd/user ~/.local/share/mabel/installed ~/.local/share/mabel/local-assets ~/.local/share/mabel/downloads'

# not a release, so it never updates itself: the record of one goes (LINUXINSTALL-69)
ssh "$HOST" 'rm -f ~/.local/share/mabel/.mabel-version'
scp "$ROOT_DIR/dist/mabel.mjs" "$HOST:~/.local/share/mabel/mabel.mjs"
# the developer tool `mabel drive` (gs-game calls it): the gaming PC is the developer's test
# machine, so it gets the file no player build ships (PRINCIPLES-14, #337)
scp "$ROOT_DIR/dist/mabel-drive.mjs" "$HOST:~/.local/share/mabel/mabel-drive.mjs"
scp "$ROOT_DIR/tools/harness/remote-agent.py" "$HOST:~/.local/share/mabel/harness-agent.py"
scp -r "$ROOT_DIR/packages/web/dist/"* "$HOST:~/.local/share/mabel/web/"
scp "$ROOT_DIR/deploy/mabel.service" "$HOST:~/.config/systemd/user/mabel.service"
scp "$ROOT_DIR/deploy/mabel" "$HOST:~/.local/bin/mabel"
# the entry in Steam (STEAMENTRY-01), and the command of the one it replaced (PAIRING-19)
scp "$ROOT_DIR/deploy/gs-steam-entry" "$ROOT_DIR/deploy/gs-steam-entry.mjs" "$ROOT_DIR/deploy/gs-reset-pairing" "$HOST:~/.local/bin/"

echo "==> Configuring Node runtime, Mabel CLI, Steam wrappers (PD + SoH + 2S2H + TS2), and systemd service on $HOST..."
ssh "$HOST" "NODE_VER='$NODE_VER' NODE_SHA256='$NODE_SHA256' bash -s" <<'REMOTE'
set -euo pipefail

rm -rf /tmp/inspect_soh /tmp/inspect_2ship

if [ ! -x "$HOME/.local/share/mabel/node/bin/node" ]; then
  cd /tmp
  curl -fsSLO "https://nodejs.org/dist/${NODE_VER}/node-${NODE_VER}-linux-x64.tar.xz"
  # a mismatch stops the install (set -e) before anything is unpacked
  echo "${NODE_SHA256}  node-${NODE_VER}-linux-x64.tar.xz" | sha256sum -c - || {
    rm -f "node-${NODE_VER}-linux-x64.tar.xz"
    echo "node-${NODE_VER}-linux-x64.tar.xz doesn't match its pinned sha256" >&2
    exit 1
  }
  rm -rf "$HOME/.local/share/mabel/node"
  mkdir -p "$HOME/.local/share/mabel/node"
  tar -xJf "node-${NODE_VER}-linux-x64.tar.xz" --strip-components=1 -C "$HOME/.local/share/mabel/node"
  rm -f "node-${NODE_VER}-linux-x64.tar.xz"
fi

chmod +x "$HOME/.local/bin/mabel"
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
if [ -x "\$HOME/.local/bin/mabel" ] && [ -z "\${MABEL_WRAPPED:-}" ]; then
  export MABEL_WRAPPED=1
  exec "\$HOME/.local/bin/mabel" run -- "./${bin_name}.bin" "\$@"
else
  exec "./${bin_name}.bin" "\$@"
fi
INNER
      chmod +x "$bin_name"
      echo "Installed Mabel Steam wrapper at ${dir}/${bin_name}"
    fi
  fi
}

install_elf_wrapper "$HOME/Games/PerfectDark" "pd.pal.x86_64"
install_elf_wrapper "$HOME/Games/ShipOfHarkinan" "soh.appimage"
install_elf_wrapper "$HOME/Games/2Ship2Harkinan" "2ship.appimage"

install_script_wrapper() {
  local script_path="$1"
  if [ -f "$script_path" ] && ! grep -q "MABEL_WRAPPED" "$script_path"; then
    python3 - "$script_path" <<'PY'
import sys
p = sys.argv[1]
txt = open(p, "r", encoding="utf-8").read()
hook = (
    '\nif [ -x "$HOME/.local/bin/mabel" ] && [ -z "${MABEL_WRAPPED:-}" ]; then\n'
    '  export MABEL_WRAPPED=1\n'
    '  exec "$HOME/.local/bin/mabel" run -- "$0" "$@"\n'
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
    echo "Installed Mabel Steam wrapper hook into ${script_path}"
  fi
}

install_script_wrapper "$HOME/Games/TimeSplitters2/launch-ts2.sh"

systemctl --user daemon-reload
systemctl --user enable mabel.service
systemctl --user restart mabel.service
sleep 1
systemctl --user status mabel.service --no-pager | head -n 15
# `mabel status` asks the running copy (PAIRING-20): a first start makes its certificates
# and loads its plugins before it answers, so it is asked 180 times, a second apart
answered=0
for _ in $(seq 1 180); do
  if "$HOME/.local/bin/mabel" status > /tmp/mabel-status.$$ 2>&1; then answered=1; break; fi
  sleep 1
done
cat /tmp/mabel-status.$$
rm -f /tmp/mabel-status.$$
[ "$answered" = 1 ]
# Mabel's page is not opened from here: this runs over SSH, so it prints the link, and the
# first device to open Mabel becomes its primary device (PAIRING-52; its decision is
# `mabel install-open`'s, which opens nothing in an SSH session)
# a Mabel that stopped answering after the status above doesn't fail the whole install
"$HOME/.local/bin/mabel" install-open || echo "Mabel couldn't say whether to open its page: open http://localhost:4310/ on this PC, or the link above."
REMOTE
