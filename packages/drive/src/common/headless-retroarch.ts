import fs from 'node:fs';
import path from 'node:path';
import { inside, ProfileWriter, realPathSoFar } from './profile-writer.js';
import { PAD_PORT } from './retroarch-pad.js';
import { guard } from '@gameslate/sdk';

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
 *   GameCube's memory card and the Dolphin core's settings live there), copied on first use;
 * - for a core that keeps saves in the system folder (SYSTEM_SAVES: Flycast's VMUs in `dc/`),
 *   moves the system folder too, to the profile's own one holding a copy of that subfolder.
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

/** Cores that keep the player's saves in RetroArch's system folder rather than its save folder,
 * and the subfolder they keep them in: Flycast reads and writes its VMUs at
 * `<system>/dc/vmu_save_A1.bin` (flyinghead/flycast, shell/libretro/oslib.cpp's getVmuPath, unless
 * its per-content VMU option is on), beside its BIOS and flash. A headless run of one gets the
 * profile's own system folder with a copy of that subfolder, so it never writes the player's VMU.
 * Why: until 2026-12-15 headless Dreamcast runs used the player's own VMU, which held their save. */
export const SYSTEM_SAVES: Readonly<Record<string, string>> = { flycast: 'dc' };
/* (a key names a core by its file's start: flycast2021_libretro.so is Flycast too) */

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
    const cases = Object.entries(SYSTEM_SAVES)
        .map(([core, sub]) => `  ${shellQuote(core)}*) sys_sub=${shellQuote(sub)} ;;`)
        .concat('  *) sys_sub="" ;;')
        .join('\n');
    return `#!/usr/bin/env bash
# GameSlate's headless RetroArch (packages/drive/src/common/headless-retroarch.ts writes it):
# the real one with one more --appendconfig file, and saves in the profile's own copy.
set -euo pipefail
ROOT=${shellQuote(root)}
REAL=${shellQuote(realRetroarch)}
first=""
core=""
args=()
while [ $# -gt 0 ]; do
  # the core as getopt takes it: -L <path>, -L<path>, --libretro <path> or --libretro=<path>
  case "$1" in
    --libretro=*) core="\${1#--libretro=}" ;;
    -L?*) core="\${1#-L}" ;;
    --libretro|-L) [ $# -lt 2 ] || core="$2" ;;
  esac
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
# a copy of $1 at $2 holding no link: the emulator would write through one into the player's files
copy_own() {
  rm -rf "$2.part"
  cp -a --reflink=auto "$1" "$2.part"
  if [ -n "$(find "$2.part" -type l -print -quit)" ]; then
    rm -rf "$2.part"
    fail "$1 holds a link, which the profile's copy would keep"
  fi
  mv "$2.part" "$2"
}
[ -n "$core" ] || fail "no core (-L or --libretro), so where it keeps saves can't be told"
core=$(basename "$core" _libretro.so)
# a setting's last value in a RetroArch config, quoted or not
cfg_value() { sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*\\"\\{0,1\\}\\([^\\"]*\\)\\"\\{0,1\\}[[:space:]]*\\$/\\1/p" "$2" | tail -n1; }
[ -n "$first" ] || fail "no --appendconfig, so where the launcher puts saves can't be told"
saves=$(cfg_value savefile_directory "$first")
[ -n "$saves" ] && [ -d "$saves" ] || fail "no savefile_directory folder in $first"
own="$ROOT/saves/$(basename "$saves")"
if [ ! -d "$own" ]; then
  mkdir -p "$ROOT/saves"
  copy_own "$saves" "$own"
fi
own_sys=""
case "$core" in
${cases}
esac
if [ -n "$sys_sub" ]; then
  sys=$(cfg_value system_directory "$first")
  [ -n "$sys" ] && [ -d "$sys/$sys_sub" ] || fail "no system_directory holding $sys_sub/ in $first, so where the core keeps its saves can't be told"
  own_sys="$ROOT/system/$(basename "$(readlink -f "$sys")")"
  if [ ! -d "$own_sys/$sys_sub" ]; then
    mkdir -p "$own_sys"
    copy_own "$sys/$sys_sub" "$own_sys/$sys_sub"
  fi
fi
mkdir -p "$ROOT/screenshots"
{ cat "$ROOT/headless.cfg"; printf 'savefile_directory = "%s"\\nsavestate_directory = "%s"\\nscreenshot_directory = "%s"\\n' "$own" "$own" "$ROOT/screenshots"; [ -z "$own_sys" ] || printf 'system_directory = "%s"\\n' "$own_sys"; } > "$ROOT/run.cfg"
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
            /* Recovered: not in this PATH entry: the next one */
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
            guard(
                !inside(r, p) && !inside(p, r),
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
