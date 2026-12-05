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
REGISTRY_DIR="$(cd "$ROOT_DIR/../gameslate-registry" && pwd)"
NODE_VER="v22.14.0"

echo "==> Syncing GameSlate bundle, web SPA, and bundled fallback registry to $HOST..."
ssh "$HOST" 'mkdir -p ~/.local/share/gameslate/web ~/.local/share/gameslate/registry/games/perfect-dark/maps ~/.local/share/gameslate/registry/games/ship-of-harkinian/maps ~/.local/share/gameslate/registry/games/2ship2harkinian/maps ~/.local/share/gameslate/registry/games/timesplitters-2/maps ~/.local/bin ~/.config/systemd/user'

scp "$ROOT_DIR/dist/gameslate.mjs" "$HOST:~/.local/share/gameslate/gameslate.mjs"
scp "$ROOT_DIR/tools/harness/remote-agent.py" "$HOST:~/.local/share/gameslate/harness-agent.py"
scp -r "$ROOT_DIR/packages/web/dist/"* "$HOST:~/.local/share/gameslate/web/"
scp -r "$REGISTRY_DIR/"* "$HOST:~/.local/share/gameslate/registry/"
scp "$ROOT_DIR/deploy/gameslate.service" "$HOST:~/.config/systemd/user/gameslate.service"

echo "==> Configuring Node runtime, GameSlate CLI, Steam wrappers (PD + SoH + 2S2H + TS2), and systemd service on $HOST..."
ssh "$HOST" "NODE_VER='$NODE_VER' bash -s" <<'REMOTE'
set -euo pipefail

rm -rf /tmp/inspect_soh /tmp/inspect_2ship

if [ ! -x "$HOME/.local/share/gameslate/node/bin/node" ]; then
  cd /tmp
  curl -fsSLO "https://nodejs.org/dist/${NODE_VER}/node-${NODE_VER}-linux-x64.tar.xz"
  rm -rf "$HOME/.local/share/gameslate/node"
  mkdir -p "$HOME/.local/share/gameslate/node"
  tar -xJf "node-${NODE_VER}-linux-x64.tar.xz" --strip-components=1 -C "$HOME/.local/share/gameslate/node"
  rm -f "node-${NODE_VER}-linux-x64.tar.xz"
fi

cat <<'WRAP' > "$HOME/.local/bin/gameslate"
#!/usr/bin/env bash
export GAMESLATE_WEB_DIR="$HOME/.local/share/gameslate/web"
export GAMESLATE_REGISTRY_DIR="$HOME/.local/share/gameslate/registry"
exec "$HOME/.local/share/gameslate/node/bin/node" "$HOME/.local/share/gameslate/gameslate.mjs" "$@"
WRAP
chmod +x "$HOME/.local/bin/gameslate"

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
"$HOME/.local/bin/gameslate" status
REMOTE
