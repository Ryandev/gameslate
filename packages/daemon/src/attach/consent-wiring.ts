import { guard } from '@gameslate/sdk';
import { currentOs, processesOf } from '@gameslate/sources';
import type { PluginControl } from '../plugins/control.js';
import { programGone, seenProgram, seenRun } from '../plugins/found-folders.js';
import { ConsentDesk, type ConsentDeskDeps } from './consent-desk.js';
import type { ReadingNow } from './reading-now.js';
import { ReadingBlocks } from './reading-blocks.js';
import { ReadingConsents } from './reading-consents.js';

/* the program's real path, read by the daemon itself; null when the process is gone */
function exePathOrNull(pid: number): string | null {
    try {
        return processesOf(currentOs()).exePath(pid);
    } catch (e) {
        /* Recovered: the process exited before its path was read, so the prompt names no file */
        void e;
        return null;
    }
}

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
    },
): ConsentDesk {
    const { control, say, reading, unread } = hooks;
    return new ConsentDesk({
        consents: new ReadingConsents(configDir, line => console.error(line)),
        blocks: new ReadingBlocks(configDir, line => console.error(line)),
        plugins: () => control()?.manifests() ?? null,
        pc: () => control()?.pcFolders() ?? null,
        exePathOf: exePathOrNull,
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
