import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeOpener } from '../testing/fake-opener.js';
import type { IpcMessage } from '../config/boundaries.js';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { WrappedGame, WrapperProblems } from './launch-wrapper.js';
import { UnclaimedConsoles } from './unclaimed-console.js';
import type { PluginMatch } from './process-match.js';
import type * as Sources from '@mabelguide/sources';
import type * as ProcessMatch from './process-match.js';

/*
 * WrappedGame.scan: the walk over the wrapped process and its descendants (SHELL-33, SHELL-37).
 * The process table and the matcher are faked, so the walk itself is what runs.
 */

const table = vi.hoisted(() => ({
    children: new Map<number, number[]>(),
    matches: new Map<number, unknown>(),
    /* processes whose path the system refuses (SETTINGS-530) */
    refused: new Set<number>(),
    /* processes whose read failed with another system code (EIO, EMFILE) */
    unreadable: new Set<number>(),
    opened: [] as number[],
    /* every call that matters to the order of the open, in order (PLUGINLOAD-04) */
    calls: [] as string[],
    /* a process's start time, by id: another one is another process */
    startTimes: new Map<number, string>(),
}));

vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    const processes = {
        listPids: () => [...table.children.values()].flat(),
        parentPid: (pid: number) =>
            [...table.children].find(([, kids]) => kids.includes(pid))?.[0] ?? null,
        openMemory: (pid: number) => {
            table.opened.push(pid);
            table.calls.push('openMemory');
            return { read: () => null, close: () => {} };
        },
        exePath: (pid: number) => `/games/p${pid}`,
        isRunning: () => true,
        stat: (pid: number) => ({ ppid: 1, startTime: table.startTimes.get(pid) ?? '1' }),
    };
    return {
        ...actual,
        currentOs: () => actual.osFor('linux'),
        processesOf: () => processes,
        openPluginSession: () => {
            table.calls.push('createSession');
            return { poll: () => null, gone: () => false, close: () => {} };
        },
    };
});

vi.mock('./process-match.js', async importOriginal => ({
    ...(await importOriginal<typeof ProcessMatch>()),
    matchPluginForPid: (pid: number) =>
        table.unreadable.has(pid)
            ? { kind: 'unreadable' }
            : table.refused.has(pid)
              ? { kind: 'path-refused', code: 'EACCES' }
              : { kind: 'matched', match: table.matches.get(pid) ?? {} },
    buildIdOf: () => 'abc',
}));

const LINE = 'soh.elf (buildId abc not in verified offset table)';
const FOUND = { gameId: 'g', buildId: 'abc' };
const PLUGIN = { gameId: 'g', pluginId: 'p' } as PinnedSource;
const UNSUPPORTED: PluginMatch = { unsupportedDetail: LINE, unsupportedVersion: FOUND };

function wrapped(
    daemonAway: () => boolean = () => false,
    opener: FakeOpener = new FakeOpener(),
    blocked: () => boolean = () => false,
) {
    const sent: IpcMessage[] = [];
    const link = { send: (m: IpcMessage) => !daemonAway() && (sent.push(m), true) };
    const game = new WrappedGame(
        {
            plugins: [],
            providers: new Map(),
            hashes: new ImageHashes({ file: null, log: () => {} }),
            problems: new WrapperProblems(),
            opener,
            gate: {
                refused: () => {
                    table.calls.push('gate');
                    return blocked();
                },
                titleOf: id => id,
            },
        },
        link as never,
    );
    return { game, sent, types: () => sent.map(m => m.type) };
}

describe('WrappedGame.scan', () => {
    beforeEach(() => {
        table.children = new Map([[1, [11, 12]]]);
        table.matches = new Map();
        table.refused = new Set();
        table.unreadable = new Set();
        table.opened = [];
        table.calls = [];
        table.startTimes = new Map();
    });

    it('SETTINGS-530, 531: a process unreadable for another system code is skipped like a refused one: not looked at by the unclaimed-console check, never opened, and the walk goes on', async () => {
        const check = vi.spyOn(UnclaimedConsoles.prototype, 'check').mockImplementation(() => {});
        table.unreadable.add(11);
        table.matches.set(12, { plugin: PLUGIN });
        const { game, types } = wrapped();
        await game.tick(1);
        expect(check.mock.calls.map(([pid]) => pid)).not.toContain(11);
        expect(table.opened).toEqual([12]);
        expect(types()).toEqual(['bridge:reading']);
        check.mockRestore();
    });

    it('SETTINGS-531: a process whose path is refused is not looked at by the unclaimed-console check, which opens memory; an unmatched one is', async () => {
        const check = vi.spyOn(UnclaimedConsoles.prototype, 'check').mockImplementation(() => {});
        table.matches.set(11, {});
        table.refused.add(12);
        const { game } = wrapped();
        await game.tick(1);
        const looked = check.mock.calls.map(([pid]) => pid);
        expect(looked).toContain(11);
        expect(looked).not.toContain(12);
        expect(table.opened).toEqual([]);
        check.mockRestore();
    });

    it("SETTINGS-531: a refused process is never opened, though the walk goes on to the rest of the wrapper's tree", async () => {
        table.refused.add(11);
        table.matches.set(12, { plugin: PLUGIN });
        const { game, types } = wrapped();
        await game.tick(1);
        expect(table.opened).toEqual([12]);
        expect(types()).toEqual(['bridge:reading']);
    });

    it('SHELL-37: a game found but not read is said with its game and build id', async () => {
        table.matches.set(11, UNSUPPORTED);
        const { game, sent } = wrapped();
        await game.tick(1);
        expect(sent).toEqual([{ type: 'bridge:unsupported', detail: LINE, version: FOUND }]);
    });

    it('SHELL-33: an unsupported process found before the supported one is never said', async () => {
        table.matches.set(11, UNSUPPORTED);
        table.matches.set(12, { plugin: PLUGIN });
        const { game, types } = wrapped();
        await game.tick(1);
        expect(types()).toEqual(['bridge:reading']);
    });

    it('SHELL-33: when the game is gone and its launcher lives, the line is taken back once, and again only if said again', async () => {
        table.matches.set(11, UNSUPPORTED);
        const { game, sent, types } = wrapped();
        await game.tick(1);
        await game.tick(1);
        expect(types()).toEqual(['bridge:unsupported', 'bridge:unsupported']);
        table.matches.delete(11);
        await game.tick(1);
        await game.tick(1);
        expect(sent.slice(2)).toEqual([{ type: 'bridge:unsupported-gone', detail: LINE }]);
        table.matches.set(11, UNSUPPORTED);
        await game.tick(1);
        expect(types().at(-1)).toBe('bridge:unsupported');
    });

    it('SHELL-33: a game read after one found but not read takes the earlier notice back', async () => {
        table.matches.set(11, UNSUPPORTED);
        const { game, types } = wrapped();
        await game.tick(1);
        table.matches.set(12, { plugin: PLUGIN });
        await game.tick(1);
        expect(types()).toEqual([
            'bridge:unsupported',
            'bridge:reading',
            'bridge:unsupported-gone',
        ]);
    });

    it('SHELL-33: a notice taken back while the daemon is away is taken back again once it is there', async () => {
        let away = false;
        table.matches.set(11, UNSUPPORTED);
        const { game, types } = wrapped(() => away);
        await game.tick(1);
        table.matches.delete(11);
        away = true;
        await game.tick(1);
        away = false;
        await game.tick(1);
        expect(types()).toEqual(['bridge:unsupported', 'bridge:unsupported-gone']);
    });
});

describe('PLUGINLOAD-04: the launch wrapper opens the plugin before the game’s memory', () => {
    beforeEach(() => {
        table.children = new Map([[1, [11]]]);
        table.matches = new Map([[11, { plugin: PLUGIN }]]);
        table.refused = new Set();
        table.unreadable = new Set();
        table.opened = [];
        table.calls = [];
        table.startTimes = new Map();
    });

    it('PLUGINLOAD-04: the calls come in the order gate, open, gate, openMemory, createSession, and the plugin asked for is the matched one’s', async () => {
        const opener = new FakeOpener(() => table.calls.push('open'));
        const { game, types } = wrapped(undefined, opener);
        await game.tick(1);
        expect(table.calls).toEqual(['gate', 'open', 'gate', 'openMemory', 'createSession']);
        expect(opener.asked).toEqual(['p']);
        expect(types()).toEqual(['bridge:reading']);
    });

    it('PLUGINLOAD-04: a game the player blocks during the open is never opened for reading', async () => {
        let blocked = false;
        const opener = new FakeOpener(() => (blocked = true));
        const { game, types } = wrapped(undefined, opener, () => blocked);
        await game.tick(1);
        expect(opener.asked).toEqual(['p']);
        expect(table.opened).toEqual([]);
        expect(table.calls).not.toContain('createSession');
        expect(types()).not.toContain('bridge:reading');
    });

    it('PLUGINLOAD-04: a process that is another one by the time the open ends (its start time moved) is never opened for reading', async () => {
        const opener = new FakeOpener(() => table.startTimes.set(11, '2'));
        const { game } = wrapped(undefined, opener);
        await game.tick(1);
        expect(opener.asked).toEqual(['p']);
        expect(table.opened).toEqual([]);
    });

    it('PLUGINLOAD-04, PLUGINLOAD-05: a program that only matches the facts, or none, opens no plugin; a blocked game opens none', async () => {
        const opener = new FakeOpener();
        table.matches = new Map([[11, UNSUPPORTED]]);
        await wrapped(undefined, opener).game.tick(1);
        table.matches = new Map();
        await wrapped(undefined, opener).game.tick(1);
        table.matches = new Map([[11, { plugin: PLUGIN }]]);
        await wrapped(undefined, opener, () => true).game.tick(1);
        expect(opener.asked).toEqual([]);
        expect(table.opened).toEqual([]);
    });

    it('PLUGINLOAD-04: a plugin that cannot be opened is not read, and the next tick asks again', async () => {
        const opener = new FakeOpener(undefined, true);
        const { game } = wrapped(undefined, opener);
        await game.tick(1);
        await game.tick(1);
        expect(opener.asked).toEqual(['p', 'p']);
        expect(table.opened).toEqual([]);
    });

    it('PLUGINLOAD-04: a tick that comes while the open is awaited does not ask again', async () => {
        let finish: () => void = () => {};
        const slow = new FakeOpener();
        const open = slow.open.bind(slow);
        slow.open = async id => {
            await new Promise<void>(resolve => (finish = resolve));
            return open(id);
        };
        const { game } = wrapped(undefined, slow);
        const first = game.tick(1);
        await game.tick(1);
        finish();
        await first;
        expect(slow.asked).toEqual(['p']);
        expect(table.opened).toEqual([11]);
    });
});
