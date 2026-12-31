import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeOpener } from '../testing/fake-opener.js';
import { osFor, type Os } from '@mabelguide/sources';
import { ImageHashes } from '../pack/image-hashes.js';
import type * as netcmdAttach from './netcmd-attach.js';
import { NetcmdAttach, runNetcmdAttach } from './netcmd-attach.js';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import type { PinnedSource } from '../config/build-pins.js';
import { DiscSearch, type DiscLook } from '../game-folders/disc-search.js';
import { readerSources } from './block-watch.js';
import type { DirectAttach } from './direct-attach.js';
import {
    DISC_SEARCH_MS,
    namedDiscSource,
    ownReaderDeps,
    ownReaderFor,
    searchedDiscSource,
    startOwnReaders,
} from './own-readers.js';
import type { ProblemLog } from '../problems/problem-log.js';
import type * as processAttach from './process-attach.js';
import type * as emulatorAccess from './emulator-access.js';
import { osEmulators } from './emulator-access.js';
import { ProcessAttach, runProcessAttach } from './process-attach.js';
import type { MabelDaemon } from '../server.js';

/* the loops are spied on, and koffi isn't loaded: which reader starts is the question */
vi.mock('./netcmd-attach.js', async importOriginal => ({
    ...(await importOriginal<typeof netcmdAttach>()),
    runNetcmdAttach: vi.fn(() => () => {}),
}));
vi.mock('./process-attach.js', async importOriginal => ({
    ...(await importOriginal<typeof processAttach>()),
    runProcessAttach: vi.fn(() => () => {}),
}));
vi.mock('./emulator-access.js', () => ({
    osEmulators: vi.fn(() => ({ list: () => [], open: () => null })),
}));

/* koffi isn't loaded: the PC-game reader's access is a stand-in on an OS that has one */
vi.mock('./program-access.js', () => ({
    osPrograms: vi.fn((os: { games?: unknown }) =>
        os.games === undefined
            ? null
            : { list: () => [], identify: () => null, open: () => ({ refused: 'gone' }) },
    ),
}));

const DISC = '/home/user/Games/PSX/game.cue';

function start(platform: 'win32' | 'linux', os: Os = osFor(platform)) {
    const setDiscStatus = vi.fn();
    const onUnread = vi.fn();
    const onAnswersChanged = vi.fn();
    const daemon = {
        onWrapperMessage: vi.fn(),
        setDiscStatus,
        onUnread,
        onAnswersChanged,
        consent: {},
        readingNow: {},
    } as unknown as MabelDaemon;
    const log = vi.fn();
    const pc = vi.fn((): PcGameFolders => {
        throw new Error('searched');
    });
    const readers = startOwnReaders(
        daemon,
        {
            hashes: new ImageHashes({ file: null, log: () => {} }),
            opener: new FakeOpener(),
            problems: { add: vi.fn() } as unknown as ProblemLog,
            log,
            games: () => [],
            pc,
            problem: () => null,
        },
        os,
    );
    return {
        readers,
        log: log.mock.calls.flat().join('\n'),
        setDiscStatus,
        pc,
        onUnread,
        onAnswersChanged,
    };
}

describe('the reader the daemon runs for a named disc (WINMEM-12)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv('MABEL_NETCMD_DISC', DISC);
        vi.stubEnv('MABEL_NETCMD_PORT', undefined);
        vi.stubEnv('MABEL_DISC', undefined);
    });
    afterEach(() => vi.unstubAllEnvs());

    it.each([
        ['win32', 'process-memory'],
        ['linux', 'network-commands'],
    ] as const)('OSPROC-09: %s: %s', (platform, reader) => {
        expect(ownReaderFor(osFor(platform))).toBe(reader);
    });

    it("on Windows, the emulator's memory and a listed PC game's: RetroArch's network commands never start", () => {
        const given = osFor('win32');
        const { readers, log, onUnread } = start('win32', given);
        /* the emulator's reader and the PC-game reader, each told when an answer goes (SETTINGS-120) */
        expect(readers).toHaveLength(2);
        expect(onUnread).toHaveBeenCalledTimes(2);
        expect(osEmulators).toHaveBeenCalledTimes(1);
        /* the OS it was given, not whichever the process would pick (and with no koffi path) */
        expect(osEmulators).toHaveBeenCalledWith(given);
        expect(runProcessAttach).toHaveBeenCalledTimes(2);
        expect(runNetcmdAttach).not.toHaveBeenCalled();
        expect(log).not.toMatch(/network commands|UDP/);
    });

    it('OSPROC-07: a Windows zip without koffi.node stops Mabel as it starts the reader, naming the file', async () => {
        const actual = await vi.importActual<typeof emulatorAccess>('./emulator-access.js');
        vi.mocked(osEmulators).mockImplementationOnce(actual.osEmulators);
        const where = '/home/user/Mabel/app/koffi.node';
        expect(() => start('win32', osFor('win32', { koffiPath: where }))).toThrow(
            /app\/koffi\.node isn't there/,
        );
        expect(runProcessAttach).not.toHaveBeenCalled();
    });

    it('on Windows, a port setting means nothing: one that is no port stops nothing', () => {
        vi.stubEnv('MABEL_NETCMD_PORT', 'abc');
        expect(start('win32').readers).toHaveLength(2);
        expect(() => start('linux')).toThrow("MABEL_NETCMD_PORT=abc isn't a port");
    });

    it('SETTINGS-120: the emulator reader is told when the answers change, by the daemon’s onAnswersChanged', () => {
        const told = vi.spyOn(ProcessAttach.prototype, 'answersChanged');
        const { onAnswersChanged } = start('win32');
        expect(onAnswersChanged).toHaveBeenCalledTimes(1);
        (onAnswersChanged.mock.calls[0]?.[0] as () => void)();
        expect(told).toHaveBeenCalledTimes(1);
        told.mockRestore();
    });

    it("SETTINGS-120, SETTINGS-75: RetroArch's reader is handed the blocked games too, and told when an answer goes", () => {
        const setPlugins = vi.spyOn(NetcmdAttach.prototype, 'setPlugins');
        const unread = vi.spyOn(NetcmdAttach.prototype, 'unread');
        const { readers, onUnread } = start('linux');
        const read = { gameId: 'a' } as PinnedSource;
        const blocked = { gameId: 'b' } as PinnedSource;
        for (const reader of readers) reader.setPlugins([read], [blocked]);
        expect(setPlugins).toHaveBeenCalledWith([read], [blocked]);
        for (const [told] of onUnread.mock.calls as [(gameId: string) => void][]) told('a');
        expect(unread).toHaveBeenCalledWith('a');
        setPlugins.mockRestore();
        unread.mockRestore();
    });

    it('SETTINGS-120, SETTINGS-367: the readers are given the gate’s own reason a file can’t be used', () => {
        const deps = ownReaderDeps({
            hashes: new ImageHashes({ file: null, log: () => {} }),
            opener: new FakeOpener(),
            problems: { add: vi.fn() } as unknown as ProblemLog,
            log: () => {},
            control: () => ({ manifests: () => [], gate: () => ({ problem: () => 'damaged' }) }),
        });
        expect(deps.problem()).toBe('damaged');
    });

    it("on Linux, RetroArch's network commands, as before; no Windows reader", () => {
        const { readers, log } = start('linux');
        expect(readers).toHaveLength(1);
        expect(runNetcmdAttach).toHaveBeenCalledTimes(1);
        expect(runProcessAttach).not.toHaveBeenCalled();
        /* Linux has no PC-game reader: a PC game there is read through the launch wrapper */
        expect(osEmulators).not.toHaveBeenCalled();
        expect(log).toMatch(/through RetroArch's network commands \(UDP 55355\)/);
    });

    it('DISC-01: with no disc named, Windows starts its reader, which searches; Linux starts nothing', () => {
        vi.stubEnv('MABEL_NETCMD_DISC', undefined);
        expect(start('linux').readers).toEqual([]);
        expect(runNetcmdAttach).not.toHaveBeenCalled();
        const win = start('win32');
        expect(win.readers).toHaveLength(2);
        expect(runProcessAttach).toHaveBeenCalledTimes(2);
        /* the screens' status comes from the search, once the plugins have loaded: before, the
         * screens are told nothing and nothing is searched (the plugin control isn't there yet) */
        const read = win.setDiscStatus.mock.calls[0]?.[0] as () => unknown;
        expect(read()).toBeNull();
        expect(win.pc).not.toHaveBeenCalled();
        win.readers[0]?.setPlugins([]);
        expect(() => read()).toThrow('searched');
        expect(win.pc).toHaveBeenCalled();
    });

    it("SETTINGS-75: a blocked game's disc is still searched for, so it is never said to be missing", () => {
        vi.stubEnv('MABEL_NETCMD_DISC', undefined);
        const look = vi
            .spyOn(DiscSearch.prototype, 'look')
            .mockReturnValue({ kind: 'none', folders: [], notRead: [], reads: ['.cue'] });
        const given = vi.spyOn(ProcessAttach.prototype, 'setPlugins');
        const win = start('win32');
        win.pc.mockReturnValue({ homePath: '/home/user' } as PcGameFolders);
        const direct = { setPlugins: vi.fn(), setBlocked: vi.fn() } as unknown as DirectAttach;
        const read = { gameId: 'read' } as PinnedSource;
        const blocked = { gameId: 'blocked' } as PinnedSource;
        readerSources(direct, win.readers)([read], [blocked]);
        (win.setDiscStatus.mock.calls[0]?.[0] as () => unknown)();
        expect(look.mock.lastCall?.[1]).toEqual([read]);
        expect(look.mock.lastCall?.[3]).toEqual([blocked]);
        /* and the reader is told which it may read */
        expect(given).toHaveBeenLastCalledWith([read], [blocked]);
        look.mockRestore();
        given.mockRestore();
    });

    it('DISC-04: MABEL_DISC names the disc, and wins over the old name; nothing is searched', () => {
        vi.stubEnv('MABEL_DISC', '/home/user/Games/PSX/other.cue');
        const win = start('win32');
        const read = win.setDiscStatus.mock.calls[0]?.[0] as () => unknown;
        /* a file that isn't there is said as such (there: false), not read */
        expect(read()).toEqual({
            kind: 'named',
            file: 'other.cue',
            setting: 'MABEL_DISC',
            there: false,
        });
        expect(win.pc).not.toHaveBeenCalled();
        expect(win.log).not.toMatch(/old name/);
    });

    it('DISC-04: the old name is still read, and the log says once to rename it', () => {
        const win = start('win32');
        const read = win.setDiscStatus.mock.calls[0]?.[0] as () => unknown;
        expect(read()).toEqual({
            kind: 'named',
            file: 'game.cue',
            setting: 'MABEL_NETCMD_DISC',
            there: false,
        });
        expect(win.log.match(/MABEL_NETCMD_DISC, the setting's old name/g)).toHaveLength(1);
        expect(win.log).toMatch(/rename it MABEL_DISC/);
    });
});

describe('the disc found by itself (searchedDiscSource)', () => {
    const found = (file: string): DiscLook => ({
        kind: 'found',
        disc: {
            file,
            track: file.replace(/\.cue$/, '.bin'),
            gameId: 'game-a',
            title: 'Game A',
            folder: '/home/user/Games/PSX',
        },
    });
    const none: DiscLook = { kind: 'none', folders: ['~/Games/PSX'], notRead: [], reads: ['.cue'] };

    const noneStatus = {
        kind: 'none',
        folders: ['~/Games/PSX'],
        unreadable: [],
        otherVersions: [],
        otherForms: [],
        otherRegions: [],
        reads: ['.cue'],
        notNamed: 0,
    };

    function source(loaded = true) {
        let clock = 0;
        let result: DiscLook = none;
        const look = vi.fn(() => result);
        const lines: string[] = [];
        const discs = searchedDiscSource(
            {
                hashes: new ImageHashes({ file: null, log: () => {} }),
                opener: new FakeOpener(),
                problems: { add: vi.fn() } as unknown as ProblemLog,
                log: line => lines.push(line),
                games: () => [],
                pc: () => ({ homePath: '/home/user' }) as unknown as PcGameFolders,
                problem: () => null,
                now: () => clock,
            },
            { look },
        );
        if (loaded) discs.setPlugins([]);
        return {
            discs,
            look,
            lines,
            set: (r: DiscLook) => (result = r),
            at: (ms: number) => (clock = ms),
        };
    }

    it('DISC-01, 02, 03: searches at most every 10 s, so a disc put in later, or taken away, is seen without a restart', () => {
        const s = source();
        expect(s.discs.disc()).toEqual({
            notice: expect.stringMatching(/didn't find a game disc/),
            whenEmulatorRuns: true,
        });
        expect(s.discs.status()).toEqual(noneStatus);
        s.set(found('/home/user/Games/PSX/game.cue'));
        s.at(DISC_SEARCH_MS - 1);
        expect(s.discs.disc()).toEqual({
            notice: expect.stringMatching(/didn't find/),
            whenEmulatorRuns: true,
        });
        expect(s.look).toHaveBeenCalledTimes(1);
        s.at(DISC_SEARCH_MS);
        /* the reader is handed the data track the search checked, never the cue (DISC-06) */
        expect(s.discs.disc()).toEqual({ path: '/home/user/Games/PSX/game.bin' });
        expect(s.discs.status()).toEqual({
            kind: 'found',
            game: 'Game A',
            file: 'game.cue',
            folder: '~/Games/PSX',
        });
        expect(s.look).toHaveBeenCalledTimes(2);
        s.set(none);
        s.at(2 * DISC_SEARCH_MS);
        expect(s.discs.disc()).toEqual({
            notice: expect.stringMatching(/didn't find/),
            whenEmulatorRuns: true,
        });
        expect(s.look).toHaveBeenCalledTimes(3);
    });

    it("DISC-20, DISC-21: only the plain 'no disc' notices wait for an emulator; a disc found but unusable is said at once", () => {
        const s = source();
        const asked = (r: DiscLook) => {
            s.set(r);
            s.discs.setPlugins([]);
            return s.discs.disc();
        };
        expect(asked(none)).toEqual({
            notice: expect.stringMatching(/didn't find a game disc/),
            whenEmulatorRuns: true,
        });
        expect(asked({ kind: 'none', folders: [], notRead: [], reads: ['.cue'] })).toEqual({
            notice: expect.stringMatching(/no game folder/),
            whenEmulatorRuns: true,
        });
        expect(asked({ kind: 'cant-tell', reason: 'Not yet.' })).toEqual({
            notice: 'Not yet.',
            whenEmulatorRuns: true,
        });
        expect(
            asked({
                kind: 'none',
                folders: [],
                reads: ['.cue'],
                notRead: [{ name: 'A.cue', why: 'other-version' }],
            }),
        ).toEqual({ notice: expect.stringMatching(/It found A\.cue/) });
        expect(
            asked({
                kind: 'none',
                folders: [],
                reads: ['.cue'],
                notRead: [{ name: 'B.cue', why: 'unreadable' }],
            }),
        ).toEqual({ notice: expect.stringMatching(/It couldn't read B\.cue/) });
        /* DISC-03, DISC-20: a .chd is never opened, so it may be of any game: it waits for an
         * emulator like no disc at all */
        expect(
            asked({
                kind: 'none',
                folders: [],
                reads: ['.cue'],
                notRead: [{ name: 'C.chd', why: 'other-form', form: '.chd' }],
            }),
        ).toEqual({
            notice: expect.stringMatching(/C\.chd: this is a \.chd/),
            whenEmulatorRuns: true,
        });
        /* DISC-24: another region is a game known to be the player's: said at once */
        expect(
            asked({
                kind: 'none',
                folders: [],
                reads: ['.cue'],
                notRead: [{ name: 'D.bin', why: 'other-region', region: 'Europe', reads: 'US' }],
            }),
        ).toEqual({ notice: expect.stringMatching(/D\.bin: this is the European disc/) });
        expect(asked({ kind: 'several', files: ['a.cue', 'b.cue'] })).toEqual({
            notice: expect.stringMatching(/more than one game disc/),
        });
    });

    it('DISC-01: new plugins search again at once', () => {
        const s = source();
        s.discs.status();
        s.set(found('/home/user/Games/PSX/game.cue'));
        s.discs.setPlugins([]);
        expect(s.discs.disc()).toEqual({ path: '/home/user/Games/PSX/game.bin' });
        expect(s.look).toHaveBeenCalledTimes(2);
    });

    it('DISC-01: before the plugins load nothing is searched; the reader is told they are loading', () => {
        const s = source(false);
        expect(s.discs.status()).toBeNull();
        expect(s.discs.disc()).toEqual({ notice: 'Mabel is loading its plugins.' });
        expect(s.look).not.toHaveBeenCalled();
    });

    it('DISC-05: the log names the disc in full, only when what was found changes', () => {
        const s = source();
        s.discs.status();
        s.at(DISC_SEARCH_MS);
        s.discs.status();
        s.set(found('/home/user/Games/PSX/game.cue'));
        s.at(2 * DISC_SEARCH_MS);
        s.discs.status();
        s.at(3 * DISC_SEARCH_MS);
        s.discs.status();
        expect(s.look).toHaveBeenCalledTimes(4);
        expect(s.lines).toEqual([
            expect.stringMatching(/^ {2}Game disc: Mabel didn't find a game disc/),
            '  Game disc: /home/user/Games/PSX/game.cue',
        ]);
    });
});

describe('the disc the player names (namedDiscSource)', () => {
    it("DISC-04: is read while it's there; a name that leads nowhere is said, not read", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-named-'));
        try {
            const file = path.join(dir, 'Game.cue');
            const discs = namedDiscSource({ path: file, setting: 'MABEL_DISC' });
            expect(discs.disc()).toEqual({
                notice: "MABEL_DISC names Game.cue, which isn't there: Mabel reads no disc.",
            });
            fs.writeFileSync(file, 'FILE "Game.bin" BINARY\n');
            expect(discs.disc()).toEqual({ path: file });
            expect(discs.status()).toEqual({
                kind: 'named',
                file: 'Game.cue',
                setting: 'MABEL_DISC',
                there: true,
            });
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
