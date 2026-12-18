import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageHashes } from './image-hashes.js';
import type * as netcmdAttach from './netcmd-attach.js';
import { runNetcmdAttach } from './netcmd-attach.js';
import { ownReaderFor, startOwnReaders } from './own-readers.js';
import type { ProblemLog } from './problem-log.js';
import type * as processAttach from './process-attach.js';
import { runProcessAttach, windowsEmulators } from './process-attach.js';
import type { GameSlateDaemon } from './server.js';

/* the loops are spied on, and koffi isn't loaded: which reader starts is the question */
vi.mock('./netcmd-attach.js', async importOriginal => ({
    ...(await importOriginal<typeof netcmdAttach>()),
    runNetcmdAttach: vi.fn(() => () => {}),
}));
vi.mock('./process-attach.js', async importOriginal => ({
    ...(await importOriginal<typeof processAttach>()),
    runProcessAttach: vi.fn(() => () => {}),
    windowsEmulators: vi.fn(() => ({ list: () => [], open: () => null })),
}));

const DISC = '/home/user/Games/PSX/game.cue';

function start(platform: NodeJS.Platform) {
    const daemon = { onWrapperMessage: vi.fn() } as unknown as GameSlateDaemon;
    const log = vi.fn();
    const readers = startOwnReaders(
        daemon,
        {
            hashes: new ImageHashes({ file: null, log: () => {} }),
            problems: { add: vi.fn() } as unknown as ProblemLog,
            log,
        },
        platform,
    );
    return { readers, log: log.mock.calls.flat().join('\n') };
}

describe('the reader the daemon runs for a named disc (WINMEM-12)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv('GAMESLATE_NETCMD_DISC', DISC);
        vi.stubEnv('GAMESLATE_NETCMD_PORT', undefined);
    });
    afterEach(() => vi.unstubAllEnvs());

    it.each([
        ['win32', 'process-memory'],
        ['linux', 'network-commands'],
        ['darwin', 'network-commands'],
    ] as const)('%s: %s', (platform, reader) => {
        expect(ownReaderFor(platform)).toBe(reader);
    });

    it("on Windows, only the emulator's memory: RetroArch's network commands never start", () => {
        const { readers, log } = start('win32');
        expect(readers).toHaveLength(1);
        expect(windowsEmulators).toHaveBeenCalledTimes(1);
        expect(runProcessAttach).toHaveBeenCalledTimes(1);
        expect(runNetcmdAttach).not.toHaveBeenCalled();
        expect(log).not.toMatch(/network commands|UDP/);
    });

    it('on Windows, a port setting means nothing: one that is no port stops nothing', () => {
        vi.stubEnv('GAMESLATE_NETCMD_PORT', 'abc');
        expect(start('win32').readers).toHaveLength(1);
        expect(() => start('linux')).toThrow("GAMESLATE_NETCMD_PORT=abc isn't a port");
    });

    it("on Linux, RetroArch's network commands, as before; no Windows reader", () => {
        const { readers, log } = start('linux');
        expect(readers).toHaveLength(1);
        expect(runNetcmdAttach).toHaveBeenCalledTimes(1);
        expect(runProcessAttach).not.toHaveBeenCalled();
        expect(windowsEmulators).not.toHaveBeenCalled();
        expect(log).toMatch(/through RetroArch's network commands \(UDP 55355\)/);
    });

    it('with no disc named, nothing starts on either', () => {
        vi.stubEnv('GAMESLATE_NETCMD_DISC', undefined);
        for (const platform of ['win32', 'linux'] as const)
            expect(start(platform).readers).toEqual([]);
        expect(runNetcmdAttach).not.toHaveBeenCalled();
        expect(runProcessAttach).not.toHaveBeenCalled();
    });
});
