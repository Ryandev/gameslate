import { guard } from '@gameslate/sdk';
import createDebug from 'debug';
import { currentOs, processesOf } from '@gameslate/sources';
import type { PluginControl } from '../plugins/control.js';
import { programGone, seenProgram, seenRun } from '../plugins/found-folders.js';
import { ConsentDesk, type ConsentDeskDeps, type ExeRead } from './consent-desk.js';
import type { ReadingNow } from './reading-now.js';
import { ReadingBlocks } from './reading-blocks.js';
import { ReadingConsents } from './reading-consents.js';

const log = createDebug('gameslate:consent');
const REFUSED = new Set(['EACCES', 'EPERM']);
const GONE = new Set(['ENOENT', 'ESRCH']);

/** The program's real path, read by the daemon itself (SETTINGS-368): `refused` where the OS won't
 * say (an installed service's sandbox), `gone` where the process has left. Any other failure is a
 * bug and throws. A refusal is journaled once per process id, with no path and no OS text. */
export function exePathReader(exePath: (pid: number) => string): (pid: number) => ExeRead {
    const told = new Set<number>();
    return pid => {
        try {
            return { kind: 'path', path: exePath(pid) };
        } catch (e) {
            const code = e instanceof Error && 'code' in e ? String(e.code) : '';
            if (GONE.has(code)) {
                /* Recovered: the process exited before its path was read, so the prompt names no file */
                return { kind: 'gone' };
            }
            if (REFUSED.has(code)) {
                /* Recovered: the OS won't say which file this is, so the question says that instead of naming one */
                if (!told.has(pid)) {
                    told.add(pid);
                    log('the program file of process %d is refused to the daemon', pid);
                }
                return { kind: 'refused' };
            }
            throw e;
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
        /** the look at a process's file; the OS's own unless a test gives one */
        exePathOf?: (pid: number) => ExeRead;
    },
): ConsentDesk {
    const { control, say, reading, unread, exePathOf = exePathOrNull } = hooks;
    return new ConsentDesk({
        consents: new ReadingConsents(configDir, line => console.error(line)),
        blocks: new ReadingBlocks(configDir, line => console.error(line)),
        plugins: () => control()?.manifests() ?? null,
        pc: () => control()?.pcFolders() ?? null,
        exePathOf,
        programSeen: (gameId, pid) => {
            const c = control();
            if (c) seenProgram(c, { gameId, pid }, line => console.error(line));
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
        ...readingHooks(reading, unread),
    });
}
