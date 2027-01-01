#!/usr/bin/env bash
# Puts the Node the releases ship (deploy/linux/node-pin, LINUXINSTALL-60) on the gaming PC, over an older
# one too: put-node-on-pc.sh <user@host>. `yarn deploy:chimeraos` and install-chimeraos.sh run it before they
# copy a bundle that may need it. What fails leaves the Node that was there. No game may be running.
set -euo pipefail
HOST="${1:?pass the gaming PC as user@host}"
read -r NODE_VER NODE_FILE NODE_SHA256 < "$(dirname "${BASH_SOURCE[0]}")/linux/node-pin"

ssh "$HOST" "NODE_VER='$NODE_VER' NODE_FILE='$NODE_FILE' NODE_SHA256='$NODE_SHA256' bash -s" <<'PC'
set -euo pipefail
node_dir="$HOME/.local/share/mabel/node"
download="$node_dir.tar.gz"
says() { "$1/bin/node" --version 2>/dev/null || true; }

# a run cut off between the two moves below left none in place
if [ ! -d "$node_dir" ] && [ -d "$node_dir.old" ]; then mv "$node_dir.old" "$node_dir"; fi
[ "$(says "$node_dir")" != "$NODE_VER" ] || exit 0

trap 'rm -rf "$node_dir.new" "$download"' EXIT
mkdir -p "$(dirname "$node_dir")"
rm -rf "$node_dir.new"
curl -fsSL -o "$download" "https://nodejs.org/dist/$NODE_VER/$NODE_FILE"
echo "$NODE_SHA256  $download" | sha256sum -c - > /dev/null || {
  echo "$NODE_FILE doesn't match its pinned sha256; the Node in place stays" >&2
  exit 1
}
# unpacked beside the old one and started once, before the two change places
mkdir "$node_dir.new"
tar -xzf "$download" --strip-components=1 -C "$node_dir.new"
[ "$(says "$node_dir.new")" = "$NODE_VER" ] || {
  echo "$NODE_VER doesn't run on this PC; the Node in place stays" >&2
  exit 1
}
rm -rf "$node_dir.old"
if [ -d "$node_dir" ]; then mv "$node_dir" "$node_dir.old"; fi
mv "$node_dir.new" "$node_dir"
rm -rf "$node_dir.old"
echo "Node is $NODE_VER now."
PC
