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
 *
 * Whose game: the maintainer's rule is that his play comes first, so a game pauses everything
 * unless it is proved to be an agent's own `gs-game headless` run (decided by the lead,
 * 2026-12-23, #290): it runs under the gamescope gs-game recorded, and that record names a live
 * gamescope with the start time gs-game wrote beside it. A name, arguments or environment prove
 * nothing; an unproved record (no start time, another one: a reused pid) is the player's.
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

const GAMESCOPES = new Set(['gamescope', 'gamescope-wl']);

/*
 * The record's gamescope as gs-game starts one: the start time it wrote, its own session (setsid),
 * and the headless backend. The player's session gamescope fails the last two, so a record
 * forged with its pid and start time proves nothing (the security review, 2026-12-23).
 */
const isHeadlessScope = (scope, record) =>
    record.start !== undefined &&
    scope.start === record.start &&
    scope.sid === scope.pid &&
    scope.argv.some((a, i) => a === '--backend' && scope.argv[i + 1] === 'headless');

/**
 * The games running, by whose they are: `player`, the first game not proved an agent's headless
 * run, and `headless`, the first that is (each "<what> (pid n)", or undefined). `processes` are
 * { pid, ppid, comm, sid, start, exe, argv }; every one descended from `ours` (the runners' pids) is
 * left out; `records` are gs-game's { pid, start } (readHeadlessRecords).
 */
export function classifyGames(processes, ours, records) {
    const byPid = new Map(processes.map(p => [p.pid, p]));
    const under = (pid, set) => {
        for (let p = pid, hops = 0; p > 1 && hops < 1000; p = byPid.get(p)?.ppid ?? 0, hops++)
            if (set.has(p)) return true;
        return false;
    };
    const proven = new Set();
    let player;
    for (const r of records) {
        const scope = byPid.get(r.pid);
        /* an ended one, or its pid reused by something that isn't gamescope: no game there */
        if (scope === undefined || !GAMESCOPES.has(scope.comm)) continue;
        if (isHeadlessScope(scope, r)) proven.add(r.pid);
        else player ??= `a headless game whose record proves nothing (pid ${r.pid})`;
    }
    let headless = proven.size > 0 ? `an agent's headless game (pid ${[...proven][0]})` : undefined;
    for (const p of processes) {
        const game = gameOf(p);
        if (game === undefined || under(p.pid, ours)) continue;
        /* under the gamescope, or in its session: a process can't join another's session */
        if (under(p.pid, proven) || proven.has(p.sid))
            headless ??= `${game} (pid ${p.pid}), an agent's headless run`;
        else player ??= `${game} (pid ${p.pid})`;
    }
    return { player, headless };
}

/** The first game among `processes` that isn't a runner's (classifyGames, with no records). */
export function findGame(processes, ours) {
    return classifyGames(processes, ours, []).player;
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
    const { comm, sid, start } = statFields(stat);
    return {
        pid,
        ppid: ppidOf(stat),
        comm,
        sid,
        start,
        exe,
        argv: cmdline.split('\0').filter(Boolean),
    };
}

/** The parent pid in a /proc/<pid>/stat line. */
export function ppidOf(stat) {
    /* the command name (field 2) may hold spaces and brackets: count from its closing one */
    const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
    if (!Number.isInteger(ppid)) throw new Error(`a /proc stat line with no parent: ${stat}`);
    return ppid;
}

/**
 * A /proc/<pid>/stat line's name (field 2, which may hold spaces and brackets) and start time
 * (field 22, clock ticks since boot, as a string: what gs-game records beside a gamescope's pid).
 */
export function statFields(stat) {
    const close = stat.lastIndexOf(')');
    const after = stat.slice(close + 2).split(' ');
    /* field 6, the session: a gs-game gamescope leads its own (setsid), so what it started and
     * left behind (a launcher that forked and exited) is still in it */
    const sid = Number(after[3]);
    const start = after[19];
    if (close < 0 || start === undefined || !/^\d+$/.test(start) || !Number.isInteger(sid))
        throw new Error(`a /proc stat line with no session or start time: ${stat}`);
    return { comm: stat.slice(stat.indexOf('(') + 1, close), sid, start };
}

/**
 * gs-game's records of its headless gamescopes in `dir` (the player's ~/.cache/gameslate/headless):
 * `<appid>.pid` and the start time beside it in `<appid>.start` (undefined when that's missing or
 * malformed, which proves nothing).
 */
export function readHeadlessRecords(dir) {
    if (!fs.existsSync(dir)) return [];
    const records = [];
    for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith('.pid')) continue;
        const pid = Number(readIfThere(`${dir}/${name}`)?.trim());
        if (!Number.isInteger(pid) || pid <= 1) continue;
        const start = readIfThere(`${dir}/${name.replace(/\.pid$/, '.start')}`)?.trim();
        records.push({
            pid,
            start: start !== undefined && /^\d+$/.test(start) ? start : undefined,
        });
    }
    return records;
}

/* a record's text, or undefined when it's gone or isn't a small plain file: a link or a FIFO
 * there would otherwise be followed, or block the runner and its pauses */
function readIfThere(file) {
    let fd;
    try {
        fd = fs.openSync(
            file,
            fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
        );
    } catch (e) {
        /* Recovered: gs-game stopped that game and removed its files after the listing; a link
         * (ELOOP) is no record */
        if (e?.code === 'ENOENT' || e?.code === 'ELOOP') return undefined;
        throw e;
    }
    try {
        const stat = fs.fstatSync(fd);
        return stat.isFile() && stat.size <= 64 ? fs.readFileSync(fd, 'utf8') : undefined;
    } finally {
        fs.closeSync(fd);
    }
}

/**
 * The pids of every check runner on the PC, the shared one's and a developer's own
 * (`<home>/gameslate-runner*`): what runs under any of them is a check, never a game.
 */
export function runnerPids(processes, home) {
    const prefix = `${home}/gameslate-runner`;
    const suffix = '/lib/remote-check-runner.mjs';
    return processes
        .filter(p => {
            const script = p.argv[1] ?? '';
            if (!script.startsWith(prefix) || !script.endsWith(suffix)) return false;
            return /^(-[a-z0-9]+)?$/.test(script.slice(prefix.length, -suffix.length));
        })
        .map(p => p.pid);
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
