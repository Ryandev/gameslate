import { describe, expect, it, vi } from 'vitest';
import type * as Sources from '@gameslate/sources';
import type { PinnedSource } from '../config/build-pins.js';
import type { IpcMessage } from '../config/boundaries.js';
import { ImageHashes } from '../pack/image-hashes.js';
import type * as ProcessMatch from './process-match.js';
import { WrappedGame, WrapperProblems } from './launch-wrapper.js';

/* the wrapper's gate (SETTINGS-74, 75), with the process table and the matching faked, so it runs
 * on any OS */

const closed: string[] = [];
const ram = { gone: false };
const session = {
    gone: () => ram.gone,
    poll: () => ({ position: 1 }),
    close: () => closed.push('closed'),
};
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return {
        ...actual,
        currentOs: () => actual.osFor('linux'),
        processesOf: () => ({
            listPids: () => [],
            parentPid: () => null,
            isRunning: () => true,
            exePath: () => '/games/game',
            openMemory: () => ({ pid: 7 }),
        }),
        openPluginSession: () => session,
    };
});
const SOURCE = { gameId: 'g', stateSchemaVersion: 1, capabilities: [] } as unknown as PinnedSource;
vi.mock('./process-match.js', async importOriginal => {
    const actual = await importOriginal<typeof ProcessMatch>();
    return { ...actual, matchPluginForPid: () => ({ kind: 'matched', match: { plugin: SOURCE } }) };
});

function wrapped(refused: () => boolean, problem: () => string | null = () => null) {
    const sent: IpcMessage[] = [];
    const link = { send: (m: IpcMessage) => !!sent.push(m) };
    const game = new WrappedGame(
        {
            plugins: [SOURCE],
            providers: new Map(),
            hashes: new ImageHashes({ file: null, log: () => {} }),
            problems: new WrapperProblems(),
            gate: { refused, titleOf: () => 'Game', problem },
        },
        link as never,
    );
    return { game, sent };
}

describe("the launch wrapper's gate", () => {
    it('SETTINGS-74: a blocked game is never opened, and the player is told', () => {
        closed.length = 0;
        const { game, sent } = wrapped(() => true);
        game.tick(100);
        game.tick(100);
        expect(sent).toEqual([
            { type: 'bridge:unsupported', detail: 'Not read: Game is blocked in Settings.' },
        ]);
        expect(closed).toEqual([]);
    });

    it('SETTINGS-74: a block made while the game is read stops it at the next poll, sending no more state', () => {
        closed.length = 0;
        let blocked = false;
        const { game, sent } = wrapped(() => blocked);
        game.tick(100);
        game.tick(100);
        expect(sent.map(m => m.type)).toEqual(['bridge:reading', 'bridge:state']);
        blocked = true;
        game.tick(100);
        expect(closed).toEqual(['closed']);
        expect(sent.map(m => m.type)).toEqual(['bridge:reading', 'bridge:state', 'bridge:stopped']);
    });

    it('SETTINGS-856: a console whose RAM is gone ends the session with no more state, and is looked for again', () => {
        closed.length = 0;
        const { game, sent } = wrapped(() => false);
        game.tick(100);
        game.tick(100);
        ram.gone = true;
        try {
            game.tick(100);
        } finally {
            ram.gone = false;
        }
        expect(closed).toEqual(['closed']);
        game.tick(100);
        game.tick(100);
        expect(sent.map(m => m.type)).toEqual([
            'bridge:reading',
            'bridge:state',
            'bridge:stopped',
            'bridge:reading',
            'bridge:state',
        ]);
    });

    it('SETTINGS-75: a game blocked again after being allowed is told once more', () => {
        closed.length = 0;
        let blocked = true;
        const { game, sent } = wrapped(() => blocked);
        game.tick(100);
        game.tick(100);
        blocked = false;
        game.tick(100);
        blocked = true;
        game.tick(100);
        game.tick(100);
        expect(sent.filter(m => m.type === 'bridge:unsupported')).toHaveLength(2);
    });

    it('SETTINGS-78: with the block file damaged, the notice says that, not that the game is blocked', () => {
        const { game, sent } = wrapped(
            () => true,
            () => "Can't read what you blocked GameSlate from reading: damaged",
        );
        game.tick(100);
        expect(sent).toEqual([
            {
                type: 'bridge:unsupported',
                detail: "Not read: Game. Can't read what you blocked GameSlate from reading: damaged.",
            },
        ]);
    });
});
