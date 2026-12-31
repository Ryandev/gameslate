import { gameOpener, osFor, programOpener, type Os } from '@mabelguide/sources';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeOpener } from '../testing/fake-opener.js';
import type { PinnedSource } from '../config/build-pins.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { windowsHost } from '../game-folders/windows-rule.js';
import type { ProblemLog } from '../problems/problem-log.js';
import { ImageHashes } from '../pack/image-hashes.js';
import type { MabelDaemon } from '../server.js';
import { fakeDisk } from '../testing/fake-windows-disk.js';
import { gameRig, GAME_BUILD } from '../testing/windows-game-rig.js';
import { startOwnReaders } from './own-readers.js';
import type * as processAttach from './process-attach.js';
import { runProcessAttach } from './process-attach.js';
import { ProgramAttach } from './program-attach.js';
import type { WindowsProgram } from './windows-programs.js';

/* The PC-game reader as the daemon starts it (WINGAME-05, 08, 12): over the OS's own openers, with
 * the list it is given, told when an answer goes and which plugins are on. koffi isn't loaded:
 * the OS is `osFor('win32')` with the made-up kernel32 of `gameRig`, and the loop is not run. */

vi.mock('./process-attach.js', async importOriginal => ({
    ...(await importOriginal<typeof processAttach>()),
    runProcessAttach: vi.fn(() => () => {}),
}));
vi.mock('./emulator-access.js', () => ({
    osEmulators: vi.fn(() => ({ list: () => [], open: () => null })),
}));

const entry = {
    pluginId: 'a',
    gameId: 'g',
    exeName: 'soh.exe',
    buildId: GAME_BUILD,
    sha256: 'c'.repeat(64),
} as WindowsProgram;

function start() {
    const game = gameRig();
    const windows: Os = {
        ...osFor('win32'),
        bind: () => {},
        processes: { ...osFor('win32').processes, list: () => game.processes },
        games: { programs: programOpener(game.k32), games: gameOpener(game.k32) },
    };
    const onUnread = vi.fn();
    const daemon = {
        onWrapperMessage: vi.fn(),
        setDiscStatus: vi.fn(),
        onUnread,
        onAnswersChanged: vi.fn(),
        consent: {},
        readingNow: {},
    } as unknown as MabelDaemon;
    const pc = vi.fn(() =>
        gameFolderRoots(
            'C:\\Users\\Bob',
            () => {},
            windowsHost({}, fakeDisk({ folders: ['C:\\Users\\Bob\\Games\\SoH'] })),
        ),
    );
    const readers = startOwnReaders(
        daemon,
        {
            hashes: new ImageHashes({ file: null, log: () => {} }),
            opener: new FakeOpener(),
            problems: { add: vi.fn() } as unknown as ProblemLog,
            log: () => {},
            games: () => [],
            pc,
            problem: () => null,
            programs: [entry],
        },
        windows,
    );
    const loop = vi.mocked(runProcessAttach).mock.calls.at(-1);
    return { readers, onUnread, pc, game, loop };
}

describe('WINGAME-05: the PC-game reader the daemon starts', () => {
    afterEach(() => vi.clearAllMocks());

    it('WINGAME-05: it looks for the programs it is given, through the OS’s own openers', async () => {
        const { loop, pc, game } = start();
        const attach = loop?.[0];
        expect(attach).toBeInstanceOf(ProgramAttach);
        await (attach as ProgramAttach).tick();
        /* a listed program's identification asks for this PC's folders; none listed asks nothing */
        expect(pc).toHaveBeenCalled();
        expect(game.log.opened.length).toBeGreaterThan(0);
    });

    it('WINGAME-08: an answer taken away reaches it, by the daemon’s onUnread', () => {
        const { loop, onUnread } = start();
        const attach = loop?.[0] as ProgramAttach;
        const unread = vi.spyOn(attach, 'unread');
        for (const [told] of onUnread.mock.calls as [(gameId: string) => void][]) told('g');
        expect(unread).toHaveBeenCalledWith('g');
    });

    it('WINGAME-12: the plugins switched on reach it, and its loop is the reader’s stop', () => {
        const { loop, readers } = start();
        const attach = loop?.[0] as ProgramAttach;
        const set = vi.spyOn(attach, 'setPlugins');
        const sources: PinnedSource[] = [];
        readers[1]?.setPlugins(sources);
        expect(set).toHaveBeenCalledWith(sources);
    });
});
