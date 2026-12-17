import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { monotonicMs } from '@gameslate/sources';
import type { BizhawkHost } from './bizhawk-run.js';
import type { RemoteRunFolder } from './remote-run.js';
import { windowsBizhawkHost } from './windows-bizhawk-host.js';
import { nodeRunFiles } from './run-files.js';

/*
 * `drive tas --host pc`: BizHawk on the gaming PC instead of Windows (docs/emulator-driving.md,
 * "BizHawk on the gaming PC"). The Linux build runs under Mono in the PC's `gs-bizhawk` podman
 * image, inside a headless gamescope. The run folder is written here, under a mirror of the PC's
 * `~/.local/share/gameslate-dev/`, copied there with rsync, and copied back as BizHawk writes it,
 * so it's watched and filed as a Windows run is. PS1 only: the N64's BizHawk runs there under
 * Proton, where GLideN64 draws the 3D scene black.
 */

/** Runs a program to its end; its stdout. Tests swap in a fake that records the calls. */
export type Exec = (file: string, args: readonly string[], input?: string) => string;

/** Where BizHawk's files live on the PC, from the ssh login's home. */
export const PC_ROOT = '.local/share/gameslate-dev';
/** The same folder inside the container. */
export const CONTAINER_ROOT = '/gs';
const IMAGE = 'localhost/gs-bizhawk';
/* the container's home, for Mono's and BizHawk's own files */
const CONTAINER_HOME = `${CONTAINER_ROOT}/emulators/mono-home`;
/* a dropped Wi-Fi link fails a call in seconds instead of hanging the run's watch */
const SSH_OPTIONS = [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'ServerAliveInterval=5',
    '-o',
    'ServerAliveCountMax=3',
];
/* every call ends by then; a push carries a whole disc over Wi-Fi */
const CALL_TIMEOUT_MS = 30 * 60 * 1000;
/* a pull that fails is tried again this often, this far apart, before the run is lost sight of */
const PULL_ATTEMPTS = 3;
const PULL_RETRY_MS = 2000;
/* rsync's "some files vanished before they could be transferred": BizHawk replaces files as it writes */
const RSYNC_VANISHED = 24;
/* a launch that died at once (one Proton launch in five, the spike) is seen this long after */
export const LAUNCH_CHECK_MS = 10_000;
const LAUNCH_ATTEMPTS = 2;
/* the run's copies of the movie, the game and a kept state, and its script: never fetched back */
const RUN_INPUTS = ['movie.bk2', 'rom.*', 'resume.state', 'snapshots.lua'];

/** `--host`: where BizHawk runs, Windows unless `pc`. */
export function bizhawkHostFlag(flag: string | undefined): 'windows' | 'pc' {
    if (flag === undefined || flag === 'windows') return 'windows';
    if (flag === 'pc') return 'pc';
    throw new Error(`--host ${flag}: windows (the default) or pc`);
}

/**
 * The BizHawk host `--host` names: Windows, or the gaming PC that `GAMESLATE_PC` names (read by
 * `findEnv`, from the environment or .env.local).
 */
export function bizhawkHostFor(
    flag: string | undefined,
    findEnv: (name: string) => string | undefined,
): BizhawkHost {
    if (bizhawkHostFlag(flag) === 'windows') return windowsBizhawkHost;
    const target = findEnv('GAMESLATE_PC');
    if (target === undefined)
        throw new Error(
            'GAMESLATE_PC is not set (the gaming PC as an ssh target, for --host pc). ' +
                'Set it in the environment or in .env.local (copy .env.local.example)',
        );
    return pcBizhawkHost(target);
}

/* a path relative to a root, of plain names only, so it can go into a remote shell unquoted-safe */
const PLAIN_PATH = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

function plainRelative(rel: string, what: string): string {
    if (!PLAIN_PATH.test(rel) || rel.split('/').includes('..'))
        throw new Error(`${what} isn't a plain path under the PC's run root`);
    return rel;
}

/** A path under the local mirror, relative to it. */
export function mirrorRelative(mirror: string, local: string): string {
    return plainRelative(path.relative(mirror, local), local);
}

/** A path as the container sees it. */
export function fromContainer(containerPath: string): string {
    const prefix = `${CONTAINER_ROOT}/`;
    if (!containerPath.startsWith(prefix))
        throw new Error(`${containerPath} isn't under ${CONTAINER_ROOT}`);
    return plainRelative(containerPath.slice(prefix.length), containerPath);
}

/** A POSIX single-quoted string. */
export const shQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/*
 * The command gamescope runs: BizHawk under Mono in the image, on gamescope's own display. Its
 * container is named by the gamescope's session (setsid makes the gamescope its leader), so the
 * one PID the run records stops both. `$0` is BizHawk's folder, `$@` its arguments.
 */
const INNER =
    'SID=$(ps -o sid= -p $$ | tr -d " "); N=${DISPLAY#:}; ' +
    'exec podman run --rm --pull never --name "gs-bizhawk-$SID" --userns keep-id --network none ' +
    `-e HOME=${CONTAINER_HOME} -e "DISPLAY=$DISPLAY" -v "/tmp/.X11-unix/X$N:/tmp/.X11-unix/X$N" ` +
    `-v "$HOME/${PC_ROOT}:${CONTAINER_ROOT}" -w "$0" ${IMAGE} ` +
    './EmuHawkMono.sh --mono-no-redirect --chromeless "$@"';

/**
 * The script (run by `sh -s` over ssh) that starts BizHawk on the run and prints the PID of
 * its gamescope, also kept in the run folder. It refuses a PC without the BizHawk or the image,
 * and empties BizHawk's save RAM, as a Windows run does (common/bizhawk-install.ts).
 */
export function pcStartScript(run: {
    bizhawkDir: string;
    runDir: string;
    args: readonly string[];
}): string {
    const bizhawk = plainRelative(run.bizhawkDir, 'BizHawk');
    const runDir = plainRelative(run.runDir, 'the run');
    const launch = [
        `${CONTAINER_ROOT}/${bizhawk}`,
        ...run.args.map(a => {
            if (!/^[A-Za-z0-9._/=-]+$/.test(a))
                throw new Error(`BizHawk argument ${a} isn't plain`);
            return a;
        }),
    ]
        .map(shQuote)
        .join(' ');
    return `set -eu
cd "$HOME/${PC_ROOT}"
if [ ! -f ${bizhawk}/EmuHawkMono.sh ]; then
  echo "no Linux BizHawk in ~/${PC_ROOT}/${bizhawk} on the PC: unpack its linux-x64 release there (docs/emulator-driving.md)" >&2
  exit 3
fi
if ! podman image exists ${IMAGE}; then
  echo "no ${IMAGE} image on the PC: build it (docs/emulator-driving.md)" >&2
  exit 3
fi
find ${bizhawk} -path '*/SaveRAM/*' -delete
mkdir -p ${fromContainer(CONTAINER_HOME)}
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
inner=${shQuote(INNER)}
setsid nohup gamescope --backend headless -W 640 -H 480 -- sh -c "$inner" ${launch} > ${runDir}/gamescope.log 2>&1 < /dev/null &
echo $! > ${runDir}/gamescope.pid
echo $!
`;
}

/*
 * Prints `<sid> <comm> [headless]` for `pid`: ours is a gamescope leading its own session and
 * started with `--backend headless`. The player's session compositor is a gamescope leading its
 * own session too, so a PID reused by it (a --collect hours later) fails on the backend.
 */
const describePid = (pid: number) => `set -- $(ps -o sid=,comm= -p ${pid} || true)
case "$(tr '\\0' ' ' < /proc/${pid}/cmdline 2> /dev/null)" in *"--backend headless"*) mode=headless;; *) mode=;; esac
`;

/** The script that says whether `pid` is still our gamescope, and whether the run's script has logged. */
export const pcStatusScript = (pid: number, runDir?: string) =>
    `${describePid(pid)}echo "\${1:-} \${2:-} $mode"\n${runDir ? `if [ -e "$HOME/${PC_ROOT}/${plainRelative(runDir, 'the run')}/log.txt" ]; then echo log; fi\n` : ''}`;

/** From pcStatusScript's output: is our gamescope alive. */
export function gamescopeAlive(out: string, pid: number): boolean {
    const [sid, comm, mode] = (out.split('\n')[0] ?? '').trim().split(/\s+/);
    return sid === String(pid) && (comm ?? '').startsWith('gamescope') && mode === 'headless';
}

/**
 * Stops exactly the run's tree: its container, by the name the gamescope's session gave it,
 * then the gamescope, only while the PID is still ours (as gamescopeAlive reads it).
 */
export const pcKillScript = (pid: number) => `export XDG_RUNTIME_DIR="/run/user/$(id -u)"
podman rm -f -t 5 gs-bizhawk-${pid} > /dev/null 2>&1 || true
${describePid(pid)}if [ "\${1:-}" = ${pid} ] && [ "$mode" = headless ]; then case "\${2:-}" in gamescope*) kill ${pid};; esac; fi
`;

/** The PIDs of every EmuHawk on the PC (the player's own included: refused beside, never stopped). */
export const PC_RUNNING_SCRIPT = "pgrep -f 'EmuHawk[.]exe' || true\n";

const rsyncSsh = ['-e', `ssh ${SSH_OPTIONS.join(' ')}`];

/** rsync's arguments copying the run folder, BizHawk's config and its firmware to the PC. */
export function pushArgs(
    target: string,
    mirror: string,
    paths: { outDir: string; bizhawkDir: string; firmware: boolean },
): string[] {
    const bizhawk = mirrorRelative(mirror, paths.bizhawkDir);
    const sources = [
        `${bizhawk}/config.ini`,
        ...(paths.firmware ? [`${bizhawk}/Firmware`] : []),
        mirrorRelative(mirror, paths.outDir),
    ].map(rel => `${mirror}/./${rel}`);
    /* the player's disc and BIOS: readable by the PC's user alone, as the spike's folders */
    return [
        '-a',
        '--relative',
        '--chmod=D700,F600',
        ...rsyncSsh,
        ...sources,
        `${target}:${PC_ROOT}/`,
    ];
}

/* the run's log and done marker, which BizHawk writes after the files they name */
const MARKERS = ['log.txt', 'done.txt'];

/**
 * rsync's arguments copying what the run wrote on the PC back into its local folder, as two
 * passes: the log and done.txt first, then the rest. A file the log names was whole before the
 * log said so, so the second pass copies it whole; in one pass, sorted, `600.png` went before
 * `log.txt` and could be copied half written while the log already named it.
 */
export function pullArgs(target: string, mirror: string, outDir: string): string[][] {
    const rel = mirrorRelative(mirror, outDir);
    const from = `${target}:${PC_ROOT}/${rel}/`;
    /* files only: a link BizHawk's side wrote would be filed as what it points at here */
    const files = ['-a', '--no-links', '--no-devices', '--no-specials', ...rsyncSsh];
    return [
        [...files, ...MARKERS.map(f => `--include=${f}`), '--exclude=*', from, `${outDir}/`],
        [...files, ...[...RUN_INPUTS, ...MARKERS].map(f => `--exclude=${f}`), from, `${outDir}/`],
    ];
}

/** Whether a failed run of a program exited with this status. */
const exitedWith = (e: unknown, status: number) =>
    e instanceof Error && 'status' in e && e.status === status;

const execRunner: Exec = (file, args, input) =>
    execFileSync(file, args, {
        encoding: 'utf8',
        input,
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: CALL_TIMEOUT_MS,
    });

const sleepSync = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Where the run folders are written here before they're copied to the PC: never in a repo. */
export const pcMirror = () => path.join(os.homedir(), '.cache', 'gameslate', 'pc-bizhawk');

/** How the host reaches the PC: its runners, and the local mirror of its run root. */
interface PcLink {
    target: string;
    exec: Exec;
    mirror: string;
    wait: (ms: number) => void;
    ssh: (script: string) => string;
}

/* the launch, checked LAUNCH_CHECK_MS later and made once more if it exited at once; the gamescope's PID */
function startOnPc(
    pc: PcLink,
    run: { exe: string; args: readonly string[]; workingDir: string; outDir?: string },
): number {
    if (run.outDir === undefined) throw new Error('a run on the PC needs its run folder');
    if (path.posix.basename(run.exe) !== 'EmuHawk.exe')
        throw new Error(`${run.exe} isn't BizHawk's EmuHawk.exe`);
    const runDir = mirrorRelative(pc.mirror, run.outDir);
    const bizhawkDir = fromContainer(run.workingDir);
    const script = pcStartScript({ bizhawkDir, runDir, args: run.args });
    for (let attempt = 1; ; attempt++) {
        const out = pc.ssh(script).trim();
        const pid = Number(out);
        if (!Number.isInteger(pid) || pid <= 0)
            throw new Error(`couldn't start BizHawk on the PC: ${out}`);
        pc.wait(LAUNCH_CHECK_MS);
        let now: string;
        try {
            now = pc.ssh(pcStatusScript(pid, runDir));
        } catch {
            /* unknown (the check's ssh failed): it was launched, and the run watches it from here */
            return pid;
        }
        /* gone with no log: exited at once, which a second launch has always got past */
        const started = gamescopeAlive(now, pid) || /^log$/m.test(now);
        if (started || attempt >= LAUNCH_ATTEMPTS) return pid;
    }
}

/* the run folder on the PC: copied there, back (retried) and deleted */
function pcRunFolder(pc: PcLink): RemoteRunFolder {
    const rsync = (args: readonly string[]) => {
        try {
            pc.exec('rsync', args);
        } catch (e) {
            if (!exitedWith(e, RSYNC_VANISHED)) throw e;
        }
    };
    return {
        push: (outDir, bizhawkDir) => {
            const firmware = fs.existsSync(path.join(bizhawkDir, 'Firmware'));
            pc.exec('rsync', pushArgs(pc.target, pc.mirror, { outDir, bizhawkDir, firmware }));
        },
        pull: outDir => {
            for (let attempt = 1; ; attempt++) {
                try {
                    for (const args of pullArgs(pc.target, pc.mirror, outDir)) rsync(args);
                    return;
                } catch (e) {
                    if (attempt >= PULL_ATTEMPTS) throw e;
                    pc.wait(PULL_RETRY_MS);
                }
            }
        },
        remove: outDir => {
            const rel = mirrorRelative(pc.mirror, outDir);
            pc.ssh(`rm -rf -- "$HOME/${PC_ROOT}/${rel}"\n`);
        },
        machine: 'PC',
        stopHint: pid => `on the PC, podman rm -f gs-bizhawk-${pid}; kill ${pid}`,
    };
}

/* pgrep's PIDs, one a line */
function parsePids(out: string): number[] {
    return out
        .split('\n')
        .filter(line => line.trim() !== '')
        .map(line => {
            const pid = Number(line.trim());
            if (!Number.isInteger(pid) || pid <= 0)
                throw new Error(`pgrep printed "${line}", not a PID`);
            return pid;
        });
}

/** A BizhawkHost on the gaming PC `target` (an ssh target, `GAMESLATE_PC`). */
export function pcBizhawkHost(
    target: string,
    deps: { exec?: Exec; mirror?: string; wait?: (ms: number) => void } = {},
): BizhawkHost {
    const exec = deps.exec ?? execRunner;
    const mirror = deps.mirror ?? pcMirror();
    const ssh = (script: string) => exec('ssh', [...SSH_OPTIONS, target, 'sh -s'], script);
    const pc: PcLink = { target, exec, mirror, wait: deps.wait ?? sleepSync, ssh };
    const noDownload = () => {
        throw new Error("the PC's BizHawk is installed by hand (docs/emulator-driving.md)");
    };
    return {
        gameslateDir: () => {
            fs.mkdirSync(mirror, { recursive: true, mode: 0o700 });
            return mirror;
        },
        windowsPath: p => `${CONTAINER_ROOT}/${mirrorRelative(mirror, p)}`,
        release: noDownload,
        install: noDownload,
        start: (exe, args, workingDir, outDir) => startOnPc(pc, { exe, args, workingDir, outDir }),
        alive: pid => gamescopeAlive(ssh(pcStatusScript(pid)), pid),
        kill: pid => {
            ssh(pcKillScript(pid));
        },
        running: () => parsePids(ssh(PC_RUNNING_SCRIPT)),
        sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
        now: monotonicMs,
        files: nodeRunFiles,
        remote: pcRunFolder(pc),
    };
}
