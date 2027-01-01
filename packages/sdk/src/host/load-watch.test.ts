import { describe, expect, it } from 'vitest';
import { ASSET_LIMITS } from './asset-sandbox-core.js';
import { AssetSandbox, InputSet } from './asset-sandbox.js';
import { engineStopped, loadQuickJs, PluginFault, QuickJsGuest } from './quickjs-guest.js';

/* The time limit of a load holds whatever the code does (PLUGINLOAD-26). On the real clock, since
 * that is what stops it: each says only that it ended, which without the limit takes minutes or years. */

/* two more ways for a file never to end */
const LONG_SEARCH = `const long = 'ab'.repeat(2_000_000); let found = 0;
    for (let i = 0; i < 9_000; i++) found += long.indexOf('bb');`;
const LONG_MATCH = `/^(a+)+$/.test('a'.repeat(40) + 'b');`;

type Engine = Awaited<ReturnType<typeof loadQuickJs>>;
const LIMITS = { memoryBytes: 32 * 1024 * 1024, stackBytes: 512 * 1024, loadMs: 200, callMs: 200 };

const guest = (engine: Engine, code: string, lines: string[] = []) =>
    new QuickJsGuest(engine, {
        name: 'demo',
        code,
        file: 'live.js',
        limits: LIMITS,
        apiGlobal: '__gs',
        host: {},
        log: line => lines.push(line),
    });
function faultOf(run: () => unknown): { message: string; kind: string } {
    try {
        run();
    } catch (error) {
        if (error instanceof PluginFault) return { message: error.message, kind: error.kind };
        throw error;
    }
    throw new Error('nothing stopped it');
}
const fine = `globalThis.__gs = { describe: () => 'said' };`;

describe('PLUGINLOAD-26: a load ends at its time whatever its code does', () => {
    it.each([
        ['one long search after another', LONG_SEARCH],
        ['one match that never ends', LONG_MATCH],
    ])(
        'PLUGINLOAD-26: as the file runs (%s), in the words of any slow load',
        async (_kind, slow) => {
            const engine = await loadQuickJs();
            const looping = faultOf(() => guest(engine, 'while (true) {}'));
            expect(engineStopped(engine)).toBe(false);
            expect(faultOf(() => guest(engine, `${fine} ${slow}`))).toEqual(looping);
            expect(looping).toEqual({ message: 'demo: loading: interrupted', kind: 'over-time' });
            expect(engineStopped(engine)).toBe(true);
        },
    );

    it('PLUGINLOAD-26: in a call of the load, and the guest is off and can be let go', async () => {
        const engine = await loadQuickJs();
        const lines: string[] = [];
        const sandbox = guest(
            engine,
            `globalThis.__gs = { describe: () => { ${LONG_MATCH} } };`,
            lines,
        );
        expect(faultOf(() => sandbox.call('describe', [], 'load'))).toEqual({
            message: 'demo: describe: interrupted',
            kind: 'over-time',
        });
        expect(sandbox.switchedOffFor?.kind).toBe('over-time');
        expect(lines).toHaveLength(1);
        expect(() => sandbox.call('describe', [])).toThrow('switched off');
        sandbox.dispose();
    });

    it('PLUGINLOAD-26: nothing runs again in an engine stopped halfway', async () => {
        const engine = await loadQuickJs();
        const before = guest(engine, fine);
        expect(before.call('describe', [])).toBe('said');
        faultOf(() => guest(engine, LONG_MATCH));
        expect(() => before.call('describe', [])).toThrow('its engine was stopped');
        expect(before.switchedOff).toBe(true);
        expect(faultOf(() => guest(engine, fine)).message).toMatch('its engine was stopped');
        before.dispose();
        /* and another engine is not touched by it */
        expect(guest(await loadQuickJs(), fine).call('describe', [])).toBe('said');
    });

    it('PLUGINLOAD-26: asset code that lists its games has the time of a load, not of a build', async () => {
        let clock = 0;
        const sandbox = new AssetSandbox(await loadQuickJs(), {
            name: 'demo',
            code: 'globalThis.__gsAssets = { games: () => { while (true) {} } };',
            inputs: new InputSet([]),
            log: () => {},
            now: () => (clock += 1000),
        });
        const started = clock;
        expect(() => sandbox.games()).toThrow('demo: games: interrupted');
        expect(clock - started).toBeLessThan(2 * ASSET_LIMITS.loadMs);
    });
});
