import { beforeEach, describe, expect, it, vi } from 'vitest';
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
}));

vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    const processes = {
        listPids: () => [...table.children.values()].flat(),
        parentPid: (pid: number) =>
            [...table.children].find(([, kids]) => kids.includes(pid))?.[0] ?? null,
        openMemory: (pid: number) => {
            table.opened.push(pid);
            return { read: () => null, close: () => {} };
        },
        exePath: (pid: number) => `/games/p${pid}`,
        isRunning: () => true,
    };
    return {
        ...actual,
        currentOs: () => actual.osFor('linux'),
        processesOf: () => processes,
        openPluginSession: () => ({ poll: () => null, gone: () => false, close: () => {} }),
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
const PLUGIN = { gameId: 'g' } as PinnedSource;
const UNSUPPORTED: PluginMatch = { unsupportedDetail: LINE, unsupportedVersion: FOUND };

function wrapped(daemonAway: () => boolean = () => false) {
    const sent: IpcMessage[] = [];
    const link = { send: (m: IpcMessage) => !daemonAway() && (sent.push(m), true) };
    const game = new WrappedGame(
        {
            plugins: [],
            providers: new Map(),
            hashes: new ImageHashes({ file: null, log: () => {} }),
            problems: new WrapperProblems(),
            gate: { refused: () => false, titleOf: id => id },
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
    });

    it('SETTINGS-530, 531: a process unreadable for another system code is skipped like a refused one: not looked at by the unclaimed-console check, never opened, and the walk goes on', () => {
        const check = vi.spyOn(UnclaimedConsoles.prototype, 'check').mockImplementation(() => {});
        table.unreadable.add(11);
        table.matches.set(12, { plugin: PLUGIN });
        const { game, types } = wrapped();
        game.tick(1);
        expect(check.mock.calls.map(([pid]) => pid)).not.toContain(11);
        expect(table.opened).toEqual([12]);
        expect(types()).toEqual(['bridge:reading']);
        check.mockRestore();
    });

    it('SETTINGS-531: a process whose path is refused is not looked at by the unclaimed-console check, which opens memory; an unmatched one is', () => {
        const check = vi.spyOn(UnclaimedConsoles.prototype, 'check').mockImplementation(() => {});
        table.matches.set(11, {});
        table.refused.add(12);
        const { game } = wrapped();
        game.tick(1);
        const looked = check.mock.calls.map(([pid]) => pid);
        expect(looked).toContain(11);
        expect(looked).not.toContain(12);
        expect(table.opened).toEqual([]);
        check.mockRestore();
    });

    it("SETTINGS-531: a refused process is never opened, though the walk goes on to the rest of the wrapper's tree", () => {
        table.refused.add(11);
        table.matches.set(12, { plugin: PLUGIN });
        const { game, types } = wrapped();
        game.tick(1);
        expect(table.opened).toEqual([12]);
        expect(types()).toEqual(['bridge:reading']);
    });

    it('SHELL-37: a game found but not read is said with its game and build id', () => {
        table.matches.set(11, UNSUPPORTED);
        const { game, sent } = wrapped();
        game.tick(1);
        expect(sent).toEqual([{ type: 'bridge:unsupported', detail: LINE, version: FOUND }]);
    });

    it('SHELL-33: an unsupported process found before the supported one is never said', () => {
        table.matches.set(11, UNSUPPORTED);
        table.matches.set(12, { plugin: PLUGIN });
        const { game, types } = wrapped();
        game.tick(1);
        expect(types()).toEqual(['bridge:reading']);
    });

    it('SHELL-33: when the game is gone and its launcher lives, the line is taken back once, and again only if said again', () => {
        table.matches.set(11, UNSUPPORTED);
        const { game, sent, types } = wrapped();
        game.tick(1);
        game.tick(1);
        expect(types()).toEqual(['bridge:unsupported', 'bridge:unsupported']);
        table.matches.delete(11);
        game.tick(1);
        game.tick(1);
        expect(sent.slice(2)).toEqual([{ type: 'bridge:unsupported-gone', detail: LINE }]);
        table.matches.set(11, UNSUPPORTED);
        game.tick(1);
        expect(types().at(-1)).toBe('bridge:unsupported');
    });

    it('SHELL-33: a game read after one found but not read takes the earlier notice back', () => {
        table.matches.set(11, UNSUPPORTED);
        const { game, types } = wrapped();
        game.tick(1);
        table.matches.set(12, { plugin: PLUGIN });
        game.tick(1);
        expect(types()).toEqual([
            'bridge:unsupported',
            'bridge:reading',
            'bridge:unsupported-gone',
        ]);
    });

    it('SHELL-33: a notice taken back while the daemon is away is taken back again once it is there', () => {
        let away = false;
        table.matches.set(11, UNSUPPORTED);
        const { game, types } = wrapped(() => away);
        game.tick(1);
        table.matches.delete(11);
        away = true;
        game.tick(1);
        away = false;
        game.tick(1);
        expect(types()).toEqual(['bridge:unsupported', 'bridge:unsupported-gone']);
    });
});
