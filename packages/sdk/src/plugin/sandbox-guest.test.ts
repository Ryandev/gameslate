import { afterEach, describe, expect, it } from 'vitest';
import type { GamePlugin } from './contract.js';
import { exposeToHost } from './sandbox-guest.js';

/* The guest side of the sandbox, run directly: which source starts a session. */

const source = (buildIds: string[], started: string[], name: string): GamePlugin => ({
    gameId: 'oot',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map(buildIds.map(b => [b, { region: b }])),
    executableHints: [],
    createSession: () => {
        started.push(name);
        return { poll: () => null, close: () => undefined };
    },
});

const info = (buildId: string | null) =>
    JSON.stringify({ buildId, commandLine: [], moduleBase: '0' });

afterEach(() => {
    globalThis.__gs = undefined;
    globalThis.__gsHost = undefined;
});

describe('exposeToHost', () => {
    it('starts the source that verified the build when a game has several', () => {
        const started: string[] = [];
        exposeToHost({
            id: 'zelda',
            packs: [],
            sources: [source(['pc-build'], started, 'pc'), source(['CZLE.2'], started, 'n64')],
        });
        globalThis.__gsHost = {
            read: () => undefined,
            isValidRange: () => false,
            resolveSymbol: () => null,
            refreshMappings: () => undefined,
            scan: () => null,
        };
        globalThis.__gs?.createSession('oot', 1, info('CZLE.2'));
        globalThis.__gs?.createSession('oot', 2, info('pc-build'));
        expect(started).toEqual(['n64', 'pc']);
        /* review fix: no verified build means no source, not the first one's offsets */
        expect(() => globalThis.__gs?.createSession('oot', 3, info(null))).toThrow(
            /verified build \(none\)/,
        );
        expect(() => globalThis.__gs?.createSession('oot', 4, info('other'))).toThrow(
            /verified build other/,
        );
    });

    it('forwards memory.log to __gsHost.log when present', () => {
        const logged: Array<[number, string]> = [];
        exposeToHost({
            id: 'ys',
            packs: [],
            sources: [
                {
                    gameId: 'ys',
                    stateSchemaVersion: 2,
                    capabilities: [],
                    supportedBuildIds: new Map([['NYSE.0', { region: 'us' }]]),
                    executableHints: [],
                    createSession: mem => ({
                        poll: () => {
                            mem.log?.('unknown mode 0x7f');
                            return null;
                        },
                        close: () => undefined,
                    }),
                },
            ],
        });
        globalThis.__gsHost = {
            read: () => undefined,
            isValidRange: () => false,
            resolveSymbol: () => null,
            refreshMappings: () => undefined,
            scan: () => null,
            log: (h, msg) => logged.push([h, msg]),
        };
        globalThis.__gs?.createSession('ys', 9, info('NYSE.0'));
        globalThis.__gs?.poll(9);
        expect(logged).toEqual([[9, 'unknown mode 0x7f']]);
    });
});
