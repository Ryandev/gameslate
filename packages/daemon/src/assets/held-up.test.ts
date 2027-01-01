import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type * as Host from '@mabelguide/sdk/host';
import { PluginFault, loadQuickJs } from '@mabelguide/sdk/host';
import type { AssetOutputWire } from '@mabelguide/sdk';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeldUpError, orHeldUp, patiently, waitOut } from './held-up.js';
import { runAssetJob, type AssetBuilder, type JobEvent } from './job.js';
import type { openSandbox } from './job-listing.js';
import { renewingSandbox } from './renewing-sandbox.js';

/* A busy PC, made up: a load that runs out of time is the host's own fault thrown in its place. */
const busy = vi.hoisted(() => ({ loads: 0, heldUp: [] as number[] }));
vi.mock('@mabelguide/sdk/host', async importOriginal => {
    const host = await importOriginal<typeof Host>();
    class SometimesHeldUp extends host.AssetSandbox {
        constructor(...args: ConstructorParameters<typeof host.AssetSandbox>) {
            if (busy.heldUp.includes(++busy.loads))
                throw new host.PluginFault('p: loading: interrupted', 'over-time');
            super(...args);
        }
    }
    return { ...host, AssetSandbox: SometimesHeldUp };
});

const ranOut = () => new PluginFault('p: loading: interrupted', 'over-time');
const thrownBy = (run: () => unknown): unknown => {
    try {
        return run();
    } catch (e) {
        return e;
    }
};
const nav = (id: string): AssetOutputWire => ({
    kind: 'nav',
    id,
    graph: { schemaVersion: 1, areas: [], links: [] },
});
const IDS = ['a', 'b', 'c', 'd'];
const guest = (ids: readonly string[]) => `globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: ${JSON.stringify(ids)}.map(id => ({ id, label: id, locations: [id] })), notes: [] }),
    buildAsset: (g, id) => JSON.stringify([{ kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } }]),
};`;

let quickJs: Awaited<ReturnType<typeof loadQuickJs>>;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});
beforeEach(() => {
    busy.loads = 0;
    busy.heldUp = [];
});
afterEach(() => vi.restoreAllMocks());

const WAITS = [0, 0, 0];
const no = (): boolean => false;
async function run(
    builders: AssetBuilder[] | null,
    {
        tryAgainMs = WAITS,
        ids = IDS,
        firstLocation = null as string | null,
        isCancelled = no,
        isHurried = no,
    } = {},
) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-held-up-'));
    const input = path.join(dir, 'input.bin');
    fs.writeFileSync(input, Uint8Array.of(1));
    const events: JobEvent[] = [];
    const left = [...(builders ?? [])];
    const spawn = () => {
        const next = left.shift();
        if (!next) throw new Error('more builders than the test has');
        return next;
    };
    const result = await runAssetJob(
        quickJs,
        {
            coreVersion: 'test',
            pluginId: 'p',
            assetCode: { pluginId: 'p', name: 'P', version: '1.0.0', sha256: 'c'.repeat(64) },
            pinCategories: [],
            gameId: 'g',
            code: guest(ids),
            firstLocation,
            inputs: [input],
            pick: 'files',
            outDir: path.join(dir, 'out'),
        },
        { onEvent: e => events.push(e), isCancelled, isHurried, log: () => {} },
        { tryAgainMs, ...(builders ? { parallel: { count: builders.length, spawn } } : {}) },
    );
    return { result, events, kinds: events.map(e => e.kind) };
}

/* builders whose tries fail as `answer` says, counting how many are at work at once */
function builders(count: number, answer: (tryNumber: number, id: string) => Error | null) {
    const seen = { tries: [] as string[], atOnce: [] as number[] };
    let working = 0;
    const builder = (): AssetBuilder => ({
        build: async id => {
            const failure = answer(seen.tries.push(id), id);
            seen.atOnce.push(++working);
            await new Promise(r => setTimeout(r, 2));
            working--;
            if (failure) throw failure;
            return { outputs: [nav(id)], binaries: [] };
        },
        isAlive: () => true,
        close: () => undefined,
    });
    return { seen, list: Array.from({ length: count }, builder) };
}

describe('what a busy PC stopped (ASSETS-75)', () => {
    it('is told from code that used its time up, and from any other fault', () => {
        vi.spyOn(process, 'threadCpuUsage').mockReturnValue({ user: 0, system: 0 });
        expect(
            thrownBy(() =>
                orHeldUp(10, () => {
                    throw ranOut();
                }),
            ),
        ).toBeInstanceOf(HeldUpError);
        const threw = new PluginFault('p: malformed', 'threw');
        expect(
            thrownBy(() =>
                orHeldUp(10, () => {
                    throw threw;
                }),
            ),
        ).toBe(threw);
        let user = 0;
        vi.spyOn(process, 'threadCpuUsage').mockImplementation(() => ({
            user: (user += 10_000),
            system: 0,
        }));
        const hung = ranOut();
        expect(
            thrownBy(() =>
                orHeldUp(10, () => {
                    throw hung;
                }),
            ),
        ).toBe(hung);
    });

    it('is tried again by one builder alone, and no failure is told', async () => {
        const { seen, list } = builders(3, n => (n <= 4 ? new HeldUpError('interrupted') : null));
        const { result, kinds, events } = await run(list);
        expect(result).toMatchObject({ built: 4, failed: 0, cancelled: false });
        expect(kinds).not.toContain('failed');
        expect(kinds.filter(k => k === 'putOff')).toHaveLength(4);
        /* the three builders' first tries, then one at a time */
        expect(seen.atOnce).toEqual([1, 2, 3, 1, 1, 1, 1, 1]);
        /* each part started as often as it ended: none stays on the page as being built */
        const ended = events.filter(e => ['built', 'putOff'].includes(e.kind));
        expect(ended).toHaveLength(events.filter(e => e.kind === 'started').length);
    });

    it('leaves a builder that is not held up to carry on', async () => {
        const { list } = builders(2, n => (n === 1 ? new HeldUpError('interrupted') : null));
        expect((await run(list)).result).toMatchObject({ built: 4, failed: 0 });
    });

    it('a part that failed by itself is tried once', async () => {
        const { seen, list } = builders(2, (_, id) => (id === 'b' ? new Error('malformed') : null));
        expect((await run(list)).result).toMatchObject({ built: 3, failed: 1 });
        expect(seen.tries.filter(id => id === 'b')).toHaveLength(1);
    });
});

describe('a part that is held up at every try (ASSETS-75)', () => {
    it.each([
        { good: 19, count: 4 },
        { good: 200, count: 1 },
    ])('holds up none of $good good ones, with $count builders', async ({ good, count }) => {
        const ids = ['bad', ...Array.from({ length: good }, (_, i) => `good${i}`)];
        const { list } = builders(count, (_, id) =>
            id === 'bad' ? new HeldUpError('interrupted') : null,
        );
        const { result, events } = await run(list, { ids });
        expect(result).toMatchObject({ built: good, failed: 1 });
        expect(events.filter(e => e.kind === 'failed')).toMatchObject([{ id: 'bad' }]);
    });
});

it('ASSETS-75: the place the player is in stays first when it is held up once', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `p${i}`);
    const { seen, list } = builders(1, n => (n === 1 ? new HeldUpError('interrupted') : null));
    expect((await run(list, { ids, firstLocation: 'p7' })).result).toMatchObject({ built: 20 });
    expect(seen.tries.slice(0, 3)).toEqual(['p7', 'p7', 'p0']);
});

describe('how long a build waits for a busy PC (ASSETS-76)', () => {
    it('gives up after its tries in a row, and says why', async () => {
        const { seen, list } = builders(2, () => new HeldUpError('interrupted'));
        const { result, events } = await run(list);
        expect(result).toMatchObject({ built: 0, failed: 4 });
        /* each builder's first, then the one's after each wait */
        expect(seen.tries).toHaveLength(2 + WAITS.length);
        expect(events.at(-1)).toMatchObject({ error: 'the PC was too busy to build it' });
    });

    it('starts the row again after a part that worked', async () => {
        /* held up three times before each part that works: more in all than the row holds */
        const { list } = builders(1, n => (n % 4 === 0 ? null : new HeldUpError('interrupted')));
        expect((await run(list)).result).toMatchObject({ built: 4, failed: 0 });
    });

    it('stops waiting when the build is cancelled', async () => {
        let isCancelled = false;
        const { list } = builders(1, () => {
            isCancelled = true;
            return new HeldUpError('interrupted');
        });
        const { result } = await run(list, {
            tryAgainMs: [3_600_000],
            isCancelled: () => isCancelled,
        });
        expect(result).toMatchObject({ built: 0, failed: 0, cancelled: true });
    });

    it('a cancel during the last try is a cancel, and no part fails', async () => {
        const { seen, list } = builders(1, () => new HeldUpError('interrupted'));
        const isCancelled = () => seen.tries.length >= 1 + WAITS.length;
        const { result, kinds } = await run(list, { isCancelled });
        expect(result).toMatchObject({ built: 0, failed: 0, cancelled: true });
        expect(kinds).not.toContain('failed');
    });

    it('the game quitting ends the wait it falls in, and no later one', async () => {
        let hasQuit = false;
        const isHurried = () => hasQuit;
        setTimeout(() => (hasQuit = true), 20);
        await waitOut(3_600_000, { isCancelled: () => false, isHurried });
        expect(hasQuit).toBe(true);
        const later = vi.fn();
        let isCancelled = false;
        const wait = waitOut(3_600_000, { isCancelled: () => isCancelled, isHurried }).then(later);
        await new Promise(r => setTimeout(r, 250));
        expect(later).not.toHaveBeenCalled();
        isCancelled = true;
        await wait;
    });

    it('waits before the one builder’s first try too, and the game quitting ends that wait', async () => {
        let hasQuit = false;
        const { list } = builders(1, n => {
            if (n > 1) return null;
            setTimeout(() => (hasQuit = true), 20);
            return new HeldUpError('interrupted');
        });
        const ends = { tryAgainMs: [3_600_000], isHurried: () => hasQuit };
        expect((await run(list, ends)).result).toMatchObject({ built: 4, failed: 0 });
        expect(hasQuit).toBe(true);
    });

    it('opens the plugin’s own code again, to list the parts and to build them', async () => {
        /* the listing's first two loads, then the builder's first */
        busy.heldUp = [1, 2, 4];
        const { result, kinds } = await run(null);
        expect(result).toMatchObject({ built: 4, failed: 0 });
        expect(kinds.filter(k => k === 'putOff')).toHaveLength(1);
        expect(busy.loads).toBe(5);
    });

    it('fails the build when the code can’t be opened after the last try', async () => {
        busy.heldUp = [1, 2, 3, 4];
        await expect(run(null)).rejects.toThrow(/loading: interrupted/);
        expect(busy.loads).toBe(4);
    });

    it('opens nothing more once cancelled, and never tries another fault again', async () => {
        const open = vi.fn(() => Promise.reject(new HeldUpError('interrupted')));
        await expect(patiently(open, { isCancelled: () => true }, WAITS)).resolves.toBeNull();
        expect(open).toHaveBeenCalledTimes(1);
        const broken = vi.fn(() => Promise.reject(new Error('no such file')));
        await expect(patiently(broken, { isCancelled: () => false }, WAITS)).rejects.toThrow(
            'no such file',
        );
        expect(broken).toHaveBeenCalledTimes(1);
    });
});

describe('a sandbox let go of (ASSETS-77)', () => {
    /* it switches itself off at its first build, and says so if it is used after it was let go of */
    const fake = (switchesOff: boolean) => {
        let isGone = false;
        const refuseIfGone = () => {
            if (isGone) throw new Error('Lifetime not alive');
        };
        const sandbox = {
            switchedOff: false,
            build: (_: string, id: string) => {
                refuseIfGone();
                sandbox.switchedOff = switchesOff;
                if (switchesOff) throw new Error('out of memory');
                return { outputs: [nav(id)], binaries: [] };
            },
            dispose: () => {
                refuseIfGone();
                isGone = true;
            },
        };
        return { sandbox, inputs: { close: () => undefined } } as unknown as ReturnType<
            typeof openSandbox
        >;
    };

    it('has its files closed even when it can’t be freed', async () => {
        const opened = fake(true);
        const closed = vi.spyOn(opened.inputs, 'close');
        vi.spyOn(opened.sandbox, 'dispose').mockImplementation(() => {
            throw new Error('can’t be freed');
        });
        const sandbox = renewingSandbox(() => Promise.resolve(opened));
        await expect(sandbox.build('g', 'a')).rejects.toThrow('can’t be freed');
        expect(closed).toHaveBeenCalledTimes(1);
    });

    it('is never used again, when the next one can’t be opened', async () => {
        const opens = [
            () => fake(true),
            () => {
                throw new HeldUpError('interrupted');
            },
            () => fake(false),
        ];
        const sandbox = renewingSandbox(() =>
            Promise.resolve().then(() => {
                const next = opens.shift();
                if (!next) throw new Error('opened too often');
                return next();
            }),
        );
        await expect(sandbox.build('g', 'a')).rejects.toThrow('out of memory');
        await expect(sandbox.build('g', 'b')).rejects.toBeInstanceOf(HeldUpError);
        await expect(sandbox.build('g', 'b')).resolves.toMatchObject({ outputs: [{ id: 'b' }] });
        await expect(sandbox.build('g', 'c')).resolves.toMatchObject({ outputs: [{ id: 'c' }] });
        sandbox.close();
        expect(() => sandbox.close()).not.toThrow();
    });
});
