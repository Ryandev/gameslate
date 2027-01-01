import { guard } from '@mabelguide/sdk';
import createDebug from 'debug';
import { currentOs, processesOf } from '@mabelguide/sources';
import type { PluginControl } from '../plugins/control.js';
import { programGone, seenProgram, seenRun } from '../plugins/found-folders.js';
import { ConsentDesk, type ConsentDeskDeps, type ExeRead } from './consent-desk.js';
import type { ReadingNow } from './reading-now.js';
import { ReadingBlocks } from './reading-blocks.js';
import { ReadingConsents } from './reading-consents.js';
import { readProcStat, wrapperOf, type KnownWrapper, type ReadProcStat } from './launch-descent.js';

const log = createDebug('mabel:consent');
const REFUSED = new Set(['EACCES', 'EPERM']);
const GONE = new Set(['ENOENT', 'ESRCH']);

/** How many process ids' refusals are remembered, so a long run can't grow the record without end. */
const MAX_TOLD = 256;

/** The program's real path, read by the daemon itself (SETTINGS-368): `gone` where the process has
 * left (ENOENT, ESRCH), `refused` for every other failure (an installed service's sandbox, an OS
 * layer that can't say, an I/O error). The question then says Mabel can't see the file, the
 * safe direction, and the consent desk never throws. A refusal is journaled once per process id,
 * with no path and no OS text (an errno's own code at most). */
export function exePathReader(exePath: (pid: number) => string): (pid: number) => ExeRead {
    const told = new Set<number>();
    const tell = (pid: number, say: () => void) => {
        if (told.has(pid)) return;
        /* a full record is emptied: a reused id may then be journaled twice, never missed */
        if (told.size >= MAX_TOLD) told.clear();
        told.add(pid);
        say();
    };
    return pid => {
        try {
            const path = exePath(pid);
            told.delete(pid);
            return { kind: 'path', path };
        } catch (e) {
            const code = e instanceof Error && 'code' in e ? String(e.code) : '';
            if (GONE.has(code)) {
                /* Recovered: the process exited before its path was read, so the prompt names no file */
                told.delete(pid);
                return { kind: 'gone' };
            }
            /* Recovered: the daemon can't see which file this is, so the question says that instead of naming one */
            if (REFUSED.has(code)) {
                tell(pid, () =>
                    log('the program file of process %d is refused to the daemon', pid),
                );
            } else {
                const shown = /^E[A-Z0-9]{2,12}$/.test(code) ? code : 'no errno';
                tell(pid, () =>
                    log('the program file of process %d could not be read (%s)', pid, shown),
                );
            }
            return { kind: 'refused' };
        }
    };
}

const exePathOrNull = exePathReader(pid => processesOf(currentOs()).exePath(pid));

/** `control`, once sure its routes answer the prompts `desk` asks (SETTINGS-107): wired without
 * it, the daemon would wait for an answer nobody can give. */
export function answeringAt(desk: ConsentDesk, control: PluginControl): PluginControl {
    guard(
        control.answersAt(desk),
        "the plugin routes can't answer this daemon's first-time prompts",
    );
    return control;
}

/** What the desk does when a program becomes readable or stops being: a launch wrapper's game is
 * listed at the yes. A PC game's is not: its reader lists it when the program's memory is open
 * (WINGAME-13), so a refused open or a plugin that doesn't start is never listed. */
export function readingHooks(
    reading: Pick<ReadingNow, 'begin' | 'end'>,
    unread: (gameId: string) => void,
): Pick<ConsentDeskDeps, 'readable' | 'unreadable'> {
    return {
        readable: ({ gameId, program, pid, buildId, run }) => {
            if (run === undefined)
                reading.begin(gameId, { program, pid, buildId, how: 'launch wrapper' });
        },
        unreadable: gameId => {
            reading.end(gameId);
            unread(gameId);
        },
    };
}

/** The daemon's first-time prompt: its files in `configDir`, its journal on stderr, the OS's own
 * look at each program; a program it lets be read is recorded in `reading`. */
export function daemonConsent(
    configDir: string,
    hooks: {
        control: () => PluginControl | null;
        say: (notice: string | null, onlyIf?: string) => void;
        reading: ReadingNow;
        /** a game that was read is read no more while it runs (SETTINGS-121) */
        unread: (gameId: string) => void;
        /** the answers, the blocks or the plugins changed (SETTINGS-120) */
        changed: () => void;
        /** the look at a process's file; the OS's own unless a test gives one */
        exePathOf?: (pid: number) => ExeRead;
        /** the launch wrappers connected now: a pid a wrapper names is the host's only if it
         * descends from one (SETTINGS-545) */
        wrappers: () => readonly KnownWrapper[];
        /** the OS's process table, unless a test gives one */
        readStat?: ReadProcStat;
    },
): ConsentDesk {
    const {
        control,
        say,
        reading,
        unread,
        changed,
        exePathOf = exePathOrNull,
        wrappers,
        readStat = readProcStat,
    } = hooks;
    /* a wrapper in another process namespace sends that namespace's pid, which on the host is some
     * other process: only a pid that descends from a known wrapper is looked at (SETTINGS-545) */
    const hostPid = (pid: number) => {
        try {
            /* a process already gone has no file to look at: the look says "gone" and the question keeps what it showed (SETTINGS-540) */
            return readStat(pid) === null || wrapperOf(pid, wrappers(), readStat) !== null;
        } catch {
            /* Recovered: a process record the kernel wouldn't write, or a walk too long, proves nothing: the pid is not looked at */
            return false;
        }
    };
    return new ConsentDesk({
        consents: new ReadingConsents(configDir, line => console.error(line)),
        blocks: new ReadingBlocks(configDir, line => console.error(line)),
        plugins: () => control()?.manifests() ?? null,
        pc: () => control()?.pcFolders() ?? null,
        exePathOf: pid => (hostPid(pid) ? exePathOf(pid) : { kind: 'refused' }),
        programSeen: (gameId, pid) => {
            const c = control();
            if (c && hostPid(pid)) seenProgram(c, { gameId, pid }, line => console.error(line));
        },
        runFolder: (gameId, exePath) => {
            const c = control();
            if (c) seenRun(c, { gameId, exePath }, line => console.error(line));
        },
        programGone: gameId => {
            const c = control();
            if (c) programGone(c, gameId);
        },
        log: line => console.error(line),
        say,
        changed,
        ...readingHooks(reading, unread),
    });
}
