import fs from 'node:fs';
import path from 'node:path';
import { inside, ProfileWriter, realPathSoFar } from './profile-writer.js';
import { PAD_PORT } from './retroarch-pad.js';

/** network_cmd_port's default, where gs-game shot sends SCREENSHOT. */
export const RETROARCH_CMD_PORT = 55355;

/*
 * RetroArch for headless runs on the gaming PC (docs/emulator-driving.md, "Headless runs on the
 * gaming PC"). ChimeraOS's launcher starts `retroarch --appendconfig "<its cfg>|<core cfg>" …`
 * from PATH; gs-game headless puts this profile's `bin/` first on PATH, so `retroarch` there
 * adds one more file to the end of that list (later files win) and runs the real one. That file:
 *
 * - turns on the network RetroPad for player 1, which is how a headless run presses buttons
 *   (headless-buttons.ts), so the player's keyboard binds are neither read nor changed;
 * - keeps the network commands on (gs-game shot's SCREENSHOT);
 * - turns config_save_on_exit off, so RetroArch never writes the player's retroarch.cfg;
 * - takes screenshots into the profile's screenshots/ (gs-game shot reads them there), with no
 *   notice or flash drawn over the next one;
 * - moves the save folder to the profile's own copy of the one the launcher chose (the
 *   GameCube's memory card and the Dolphin core's settings live there), copied on first use.
 *
 * Nothing else changes: the player's own launch never sees the profile.
 */

export const HEADLESS_CFG = [
    'network_remote_enable = "true"',
    'network_remote_enable_user_p1 = "true"',
    `network_remote_base_port = "${PAD_PORT}"`,
    'network_cmd_enable = "true"',
    `network_cmd_port = "${RETROARCH_CMD_PORT}"`,
    'config_save_on_exit = "false"',
    /* RetroArch's own lists in the player's config folder: a headless load adds nothing to them */
    'history_list_enable = "false"',
    'content_runtime_log = "false"',
    'content_runtime_log_aggregate = "false"',
    /* gs-game shot's screenshots would otherwise each carry the last one's "Screenshot saved"
     * notice and white flash over the game (flash "2" is RetroArch's "off") */
    'notification_show_screenshot = "false"',
    'notification_show_screenshot_flash = "2"',
    '',
].join('\n');

/* the file the shim appends last: a RetroArch whose --appendconfig list doesn't end with it
 * didn't start through the profile (an absolute path, a Flatpak) */
const RUN_CFG = 'run.cfg';

/** Whether a RetroArch with these arguments started through the profile at `root`. */
export function startedThroughProfile(args: readonly string[], root: string): boolean {
    const i = args.lastIndexOf('--appendconfig');
    const list = i < 0 ? undefined : args[i + 1];
    return list?.split('|').at(-1) === path.join(path.resolve(root), RUN_CFG);
}

/* a bash word holding `s` exactly */
const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** The `retroarch` the profile puts first on PATH, for the real one at `realRetroarch`. */
export function retroarchShim(root: string, realRetroarch: string): string {
    return `#!/usr/bin/env bash
# GameSlate's headless RetroArch (packages/drive/src/common/headless-retroarch.ts writes it):
# the real one with one more --appendconfig file, and saves in the profile's own copy.
set -euo pipefail
ROOT=${shellQuote(root)}
REAL=${shellQuote(realRetroarch)}
first=""
args=()
while [ $# -gt 0 ]; do
  if [ "$1" = --appendconfig ] && [ $# -ge 2 ]; then
    first="\${2%%|*}"
    args+=(--appendconfig "$2|$ROOT/run.cfg")
    shift 2
  else
    args+=("$1")
    shift
  fi
done
fail() { echo "gameslate headless retroarch: $*; not starting" >&2; exit 1; }
[ -n "$first" ] || fail "no --appendconfig, so where the launcher puts saves can't be told"
saves=$(sed -n 's/^[[:space:]]*savefile_directory[[:space:]]*=[[:space:]]*"\\{0,1\\}\\([^"]*\\)"\\{0,1\\}[[:space:]]*$/\\1/p' "$first" | tail -n1)
[ -n "$saves" ] && [ -d "$saves" ] || fail "no savefile_directory folder in $first"
own="$ROOT/saves/$(basename "$saves")"
if [ ! -d "$own" ]; then
  mkdir -p "$ROOT/saves"
  rm -rf "$own.part"
  cp -a --reflink=auto "$saves" "$own.part"
  mv "$own.part" "$own"
fi
mkdir -p "$ROOT/screenshots"
{ cat "$ROOT/headless.cfg"; printf 'savefile_directory = "%s"\\nsavestate_directory = "%s"\\nscreenshot_directory = "%s"\\n' "$own" "$own" "$ROOT/screenshots"; } > "$ROOT/run.cfg"
exec "$REAL" "\${args[@]}"
`;
}

/** The real RetroArch on PATH: the first `retroarch` that isn't in `skipDir`; undefined on a PC
 * with none (then no game runs in it, and the profile isn't needed). */
export function findRetroarch(pathVar: string, skipDir: string): string | undefined {
    for (const dir of pathVar.split(':')) {
        if (!dir || path.resolve(dir) === path.resolve(skipDir)) continue;
        const exe = path.join(dir, 'retroarch');
        try {
            fs.accessSync(exe, fs.constants.X_OK);
            return exe;
        } catch {
            /* not in this PATH entry: the next one */
        }
    }
    return undefined;
}

/**
 * Writes the profile at `root` (its shim and config, each run: they're small and this keeps them
 * in step with the code) and returns the folder to put first on PATH. Throws when `root` overlaps
 * the player's RetroArch settings.
 */
export function ensureRetroarchProfile(
    root: string,
    playerConfig: string,
    realRetroarch: string,
): string {
    for (const r of [root, realPathSoFar(root)])
        for (const p of [playerConfig, realPathSoFar(playerConfig)])
            if (inside(r, p) || inside(p, r))
                throw new Error(
                    `the headless profile ${root} overlaps the player's ${playerConfig}`,
                );
    const out = new ProfileWriter(root);
    out.write('headless.cfg', HEADLESS_CFG);
    out.write(
        path.join('bin', 'retroarch'),
        retroarchShim(path.resolve(root), realRetroarch),
        0o755,
    );
    return path.join(path.resolve(root), 'bin');
}
