/*
 * The gaming PC's games come first: a check on the PC (`remote-check-runner.mjs`) doesn't start
 * while a game runs, and pauses (SIGSTOP of its process group) when one starts, until it ends
 * (SIGCONT). The game itself is never signalled: only the check's own group is, by the pid the
 * runner started. Decided by the maintainer, 2026-12-23 ("checks pausing whenever a game runs").
 *
 * A game is known by its executable (the emulators and native ports the PC runs, as gs-game
 * knows them) or by Steam's launcher (`reaper SteamLaunch AppId=<id>`, which every Steam game and
 * every non-Steam shortcut runs under). Processes under a runner (its checks, and their tests'
 * fakes) are not games.
 */
import fs from 'node:fs';

/*
 * base names, lower case, of an executable or a first argument (Xenia runs as a Windows exe
 * under Proton, so its argv[0] is a Windows path). RetroArch renames its process (the Dolphin
 * core's is "Video thread", gs-game, 2026-12-14), so the exe link is read, not the name.
 */
export const GAME_EXECUTABLES = new Set([
    'retroarch',
    'rpcs3',
    'xenia_canary',
    'xenia_canary.exe',
    'pd.x86_64',
    'soh.elf',
    '2s2h.elf',
]);

const baseName = file => file.split(/[\\/]/).pop().toLowerCase();

/** What game a process is (a short description), or undefined when it's none. */
export function gameOf({ exe, argv }) {
    if (argv.includes('SteamLaunch')) {
        const app = argv.find(a => a.startsWith('AppId='));
        if (app !== undefined) return `a Steam game (${app})`;
    }
    for (const file of [exe, argv[0]])
        if (file && GAME_EXECUTABLES.has(baseName(file))) return baseName(file);
    return undefined;
}

/**
 * The first running game among `processes` ({ pid, ppid, exe, argv }), as "<what> (pid n)",
 * leaving out every process descended from one of `ours` (the runners' pids).
 */
export function findGame(processes, ours) {
    const parent = new Map(processes.map(p => [p.pid, p.ppid]));
    const underOurs = pid => {
        for (let p = pid, hops = 0; p > 1 && hops < 1000; p = parent.get(p) ?? 0, hops++)
            if (ours.has(p)) return true;
        return false;
    };
    for (const p of processes) {
        const game = gameOf(p);
        if (game !== undefined && !underOurs(p.pid)) return `${game} (pid ${p.pid})`;
    }
    return undefined;
}

/*
 * One process from /proc, or undefined when it ended while being read. Another user's exe link
 * can't be read (EACCES): its arguments still tell.
 */
function readProcess(pid) {
    let stat, cmdline;
    try {
        stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
        cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    } catch (e) {
        /* Recovered: it ended between the listing and the read, so it's no game */
        if (e?.code === 'ENOENT' || e?.code === 'ESRCH') return undefined;
        throw e;
    }
    let exe = '';
    try {
        exe = fs.readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/, '');
    } catch (e) {
        /* Recovered: a kernel thread has no exe and another user's can't be read; the arguments
         * still tell */
        if (!['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(e?.code)) throw e;
    }
    return { pid, ppid: ppidOf(stat), exe, argv: cmdline.split('\0').filter(Boolean) };
}

/** The parent pid in a /proc/<pid>/stat line. */
export function ppidOf(stat) {
    /* the command name (field 2) may hold spaces and brackets: count from its closing one */
    const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
    if (!Number.isInteger(ppid)) throw new Error(`a /proc stat line with no parent: ${stat}`);
    return ppid;
}

/*
 * A game `gs-game headless` started (it records its gamescope's pid in `dir`, the player's
 * ~/.cache/gameslate/headless), as "a headless game (pid n)", else undefined: a native port
 * the executable list doesn't know still runs under one (the fail-loud review, 2026-12-23).
 * `commOf(pid)` is the process's name, undefined once it has ended.
 */
export function findHeadlessGame(dir, commOf = readComm) {
    if (!fs.existsSync(dir)) return undefined;
    for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith('.pid')) continue;
        let text;
        try {
            text = fs.readFileSync(`${dir}/${name}`, 'utf8');
        } catch (e) {
            /* Recovered: gs-game stopped that game and removed its file after the listing */
            if (e?.code === 'ENOENT') continue;
            throw e;
        }
        const pid = Number(text.trim());
        /* a reused pid isn't gamescope; a running gamescope renames itself gamescope-wl */
        const comm = Number.isInteger(pid) && pid > 0 ? commOf(pid) : undefined;
        if (comm === 'gamescope' || comm === 'gamescope-wl') return `a headless game (pid ${pid})`;
    }
    return undefined;
}

function readComm(pid) {
    try {
        return fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim();
    } catch (e) {
        /* Recovered: the process has ended, so it's no game */
        if (e?.code === 'ENOENT' || e?.code === 'ESRCH') return undefined;
        throw e;
    }
}

/** Every process on the machine, from /proc. */
export function listProcesses() {
    const processes = [];
    for (const name of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue;
        const p = readProcess(Number(name));
        if (p !== undefined) processes.push(p);
    }
    return processes;
}

/* a paused check says so this often, which also finds a closed connection (EPIPE) */
export const PAUSED_REPEAT_MS = 60_000;

/**
 * Pauses and resumes one check by its process group as games come and go. `tick()` runs once a
 * poll; `deps`: `findGame()` (undefined when none), `signalGroup(signal)`, `now()` (monotonic ms),
 * `log(line)`. `pausedMs()` is the time spent paused so far, so a budget can leave it out.
 */
export function gameWatch(deps) {
    let pausedAt;
    let saidAt = 0;
    let pausedTotal = 0;
    let paused = false;
    return {
        tick() {
            const game = deps.findGame();
            if (game !== undefined && !paused) {
                deps.signalGroup('SIGSTOP');
                paused = true;
                pausedAt = saidAt = deps.now();
                deps.log(`remote check: paused, ${game} is running`);
            } else if (game !== undefined && deps.now() - saidAt >= PAUSED_REPEAT_MS) {
                saidAt = deps.now();
                deps.log(
                    `remote check: still paused (${Math.round((saidAt - pausedAt) / 60_000)} min), ${game} is running`,
                );
            } else if (game === undefined && paused) {
                deps.signalGroup('SIGCONT');
                paused = false;
                pausedTotal += deps.now() - pausedAt;
                deps.log(
                    `remote check: resumed after ${Math.round((deps.now() - pausedAt) / 1000)} s paused`,
                );
            }
        },
        isPaused: () => paused,
        wasPaused: () => paused || pausedTotal > 0,
        pausedMs: () => pausedTotal + (paused ? deps.now() - pausedAt : 0),
    };
}
