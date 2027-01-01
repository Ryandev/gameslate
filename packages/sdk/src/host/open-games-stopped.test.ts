import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { GameMemory } from '../plugin/index.js';
import { loadQuickJs } from './live-sandbox.js';
import { watched } from './load-watch.js';
import { OPEN_RETRY_MS, OpenGames } from './open-games.js';
import { PluginLimits } from './plugin-limits.js';
import { RESTART_WINDOW_MS } from './restart-budget.js';
import { byGamePlugin } from './testing/by-game-plugin.js';

/* What becomes of a plugin's open games when their engine is stopped (PLUGINLOAD-32, 37), on a clock the
 * test steps. The calls that never end themselves are in the daemon's hanging-reading.test.ts. */

/* as the watch leaves an engine whose call it ended: one that had worked on, or one that had not */
function stop(engine: QuickJSWASMModule, workMs = 0): void {
    const endless = () => /^(a+)+$/.test(`${'a'.repeat(40)}b`);
    expect(() =>
        watched(engine, { wallMs: 0, workMs }, endless, () => new Error('stopped')),
    ).toThrow('stopped');
}
const NO_MEMORY: GameMemory = {
    buildId: 'abc',
    commandLine: [],
    moduleBase: 0n,
    read: () => null,
    isValidRange: () => false,
    resolveSymbol: () => null,
    refreshMappings: () => undefined,
};
const settled = () => new Promise(resolve => setTimeout(resolve, 0));

async function gamesOn(
    opts: {
        stopsInOpen?: () => boolean;
        makeEngine?: () => Promise<QuickJSWASMModule>;
        limits?: PluginLimits;
        /** run each time the clock is read */
        atNow?: () => void;
    } = {},
) {
    const { dir, manifest } = byGamePlugin({ a: {}, b: {} });
    const made: QuickJSWASMModule[] = [await loadQuickJs()];
    const last = () => made[made.length - 1]!;
    const clock = { now: 0 };
    const lines: string[] = [];
    const games = new OpenGames(
        last(),
        { dir, manifest },
        {
            log: line => lines.push(line),
            now: () => {
                opts.atNow?.();
                return clock.now;
            },
            ...(opts.limits ? { limits: opts.limits } : {}),
            readFile: file => {
                if (opts.stopsInOpen?.()) stop(last());
                return fs.readFileSync(file);
            },
            makeEngine:
                opts.makeEngine ??
                (async () => {
                    made.push(await loadQuickJs());
                    return last();
                }),
        },
    );
    const ready = async (engines: number) => {
        while (made.length < engines) await settled();
        await settled();
    };
    return { games, made, last, clock, lines, ready };
}

describe('PLUGINLOAD-32: the open games of a plugin whose engine was stopped', () => {
    it('PLUGINLOAD-32: they open again in a new engine, and until it is there nobody is told "now"', async () => {
        const h = await gamesOn();
        const before = h.games.open('a');
        h.games.open('b');
        stop(h.last());
        expect(h.games.switchedOff('a')?.retryInMs).toBeGreaterThan(0);
        expect(h.games.attempt('a')).toMatchObject({ passing: true });
        expect(h.games.openIds()).toEqual([]);
        await h.ready(2);
        expect(h.games.switchedOff('a')).toBeNull();
        const after = h.games.open('a');
        expect(typeof after).toBe('object');
        expect(after).not.toBe(before);
        expect(typeof h.games.open('b')).toBe('object');
        expect(h.made).toHaveLength(2);
    });

    it('PLUGINLOAD-32: the second stop leaves the game off while it is read, and not the other game', async () => {
        const h = await gamesOn();
        const ended = h.games.holdWhileRead('a');
        for (const engines of [2, 3]) {
            expect(typeof h.games.open('a')).toBe('object');
            h.games.hold('a');
            stop(h.last());
            h.games.switchedOff('a');
            await h.ready(engines);
        }
        h.clock.now += 100 * OPEN_RETRY_MS;
        expect(h.games.switchedOff('a')).toEqual({ retryInMs: Infinity });
        expect(h.games.attempt('a')).toMatchObject({ passing: true });
        expect(h.games.switchedOff('b')).toBeNull();
        expect(typeof h.games.open('b')).toBe('object');
        ended();
        expect(h.games.switchedOff('a')).toBeNull();
        expect(typeof h.games.open('a')).toBe('object');
    });

    it('PLUGINLOAD-32: a stop as a game restarts is counted against that game, whichever is asked for next', async () => {
        const limits = new PluginLimits();
        let stopsAt: (() => void) | null = null;
        const h = await gamesOn({
            limits,
            atNow: () => {
                const stopNow = stopsAt;
                stopsAt = null;
                stopNow?.();
            },
        });
        for (const engines of [2, 3]) {
            h.games.open('b');
            const opened = h.games.open('a');
            if (typeof opened === 'string') throw new Error(opened);
            h.games.hold('a');
            limits.switchOff({ kind: 'over-time', at: h.clock.now, ranMs: 600 });
            h.clock.now += RESTART_WINDOW_MS;
            stopsAt = () => stop(h.last());
            expect(opened.live.sources[0]?.createSession(NO_MEMORY)).toBeNull();
            limits.clearSwitchOff();
            h.games.switchedOff('b');
            await h.ready(engines);
        }
        expect(h.games.switchedOff('b')).toBeNull();
        expect(h.games.switchedOff('a')).toEqual({ retryInMs: Infinity });
    });

    it('PLUGINLOAD-32: a stop of code that had hardly run is not counted, however many there are', async () => {
        const h = await gamesOn();
        for (const engines of [2, 3, 4]) {
            h.games.open('a');
            h.games.hold('a');
            stop(h.last(), 60_000);
            expect(h.games.switchedOff('a')?.retryInMs).toBeLessThan(Infinity);
            await h.ready(engines);
            expect(h.games.switchedOff('a')).toBeNull();
        }
        expect(h.lines.at(-1)).toContain('this PC was busy');
    });

    it('PLUGINLOAD-32: with no engine to restart it in, the log says so and the plugin stays off', async () => {
        const h = await gamesOn({ makeEngine: () => Promise.reject(new Error('no memory')) });
        h.games.open('a');
        stop(h.last());
        h.games.switchedOff('a');
        await settled();
        expect(h.games.switchedOff('a')).toEqual({ retryInMs: Infinity });
        expect(h.lines.join('\n')).toContain('no engine to restart it in: no memory');
    });
});

describe('PLUGINLOAD-37: an open that had its engine stopped', () => {
    it('PLUGINLOAD-37: is tried again after 1 minute, then 2, and costs no engine in between', async () => {
        let stopsInOpen = true;
        const h = await gamesOn({ stopsInOpen: () => stopsInOpen });
        for (const [engines, waitMs] of [
            [2, 60_000],
            [3, 120_000],
        ] as const) {
            expect(h.games.attempt('a')).toMatchObject({ passing: true });
            await h.ready(engines);
            h.clock.now += waitMs - 1;
            h.games.attempt('a');
            expect(h.made).toHaveLength(engines);
            h.clock.now += 1;
        }
        stopsInOpen = false;
        expect(typeof h.games.open('a')).toBe('object');
    });
});
