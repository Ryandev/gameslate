import { AsyncResource } from 'node:async_hooks';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { partsLine } from '../tools/demo-parts.mjs';
import { stopOnSignals } from '../tools/stop-on-signals.mjs';
import * as demoSide from '../tools/demo-progress.mjs';
import type { DemoPart, Kept } from '../tools/demo-progress.mjs';
import { PROGRESS_FILE, readProgress } from '../tools/remote-check-demo.mjs';
import { KEPT_ENV, keptEnv, type Progress } from '../tools/remote-check-resume.mjs';

/*
 * What a remote demo writes down as it goes (docs/specs/remote-check.md, REMOTE-36 to 40), with no
 * browser: the parts are made up, and WebKit is a fake that answers or doesn't.
 */

const { demoProgress, watchWebkit, buildSum, readKept, writeProgress, progressHere } = demoSide;
const dirs: string[] = [];
const tmp = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-progress-'));
    dirs.push(dir);
    return dir;
};
beforeEach(() => {
    /* what the checks of another test met is not this one's */
    vi.resetModules();
});
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const B1 = '1'.repeat(64);
const B2 = '2'.repeat(64);

/* a run over parts of these names; what it wrote last, as the runner reads it */
function demo(
    names: string[],
    { kept, build = B1, up = true, inUse = false, stopHeard } = {} as Options,
) {
    const root = tmp();
    const link = { up, inUse };
    const progress = demoProgress({
        ...{ parts: names, build, kept: kept ?? {} },
        stopHeard: stopHeard ?? (() => Promise.resolve()),
        webkit: { inUse: () => link.inUse, answers: () => Promise.resolve(link.up) },
        write: text => writeProgress(root, text),
    });
    const wrote = (): Progress => {
        const got = readProgress(root);
        if (got === undefined) throw new Error('nothing written');
        return got;
    };
    const run = (part: DemoPart) => progress.part(part).run();
    return { progress, link, wrote, run, passed: () => wrote().passed.map(p => p.name) };
}
interface Options {
    kept?: Kept;
    build?: string;
    up?: boolean;
    inUse?: boolean;
    stopHeard?: () => Promise<void>;
}

describe('the parts a demo writes down', () => {
    it("REMOTE-36: the runner's names for the file and the variable are the demo's", () => {
        expect(PROGRESS_FILE).toBe(demoSide.PROGRESS_FILE);
        expect(KEPT_ENV).toBe(demoSide.KEPT_ENV);
        const kept = { build: B1, passed: [] };
        expect(readKept(keptEnv({ kept }))).toEqual(kept);
        expect(readKept(keptEnv({}))).toEqual({});
        expect(readKept({})).toBeUndefined();
    });

    it('REMOTE-36: a part has passed only once it has ended, with no failure in it', async () => {
        const { progress, wrote, run, passed } = demo(['a', 'b', 'c']);
        await run({
            name: 'a',
            run: () => {
                expect(wrote()).toMatchObject({ started: ['a'], passed: [] });
                return Promise.resolve();
            },
        });
        await run({ name: 'b', run: () => Promise.resolve(progress.failed('[b] a check')) });
        const thrown = run({ name: 'c', run: () => Promise.reject(new Error('stopped')) });
        await expect(thrown).rejects.toThrow('stopped');
        expect(passed()).toEqual(['a']);
        expect(progress.everyPartPassed()).toBe(false);
    });

    it('REMOTE-36: a part that passed loses it to a failure of its own heard later', async () => {
        const { progress, run, passed } = demo(['a', 'b']);
        let late = () => undefined as void;
        await run({
            name: 'a',
            run: async () => {
                const held = new Promise<void>(resolve => (late = resolve));
                void held.then(() => progress.failed('left behind'));
                await Promise.resolve();
            },
        });
        await run({ name: 'b', run: () => Promise.resolve() });
        expect(passed()).toEqual(['a', 'b']);
        late();
        await new Promise(resolve => setImmediate(resolve));
        expect(passed()).toEqual(['b']);
    });
});

describe('whose fault a failure is', () => {
    const failing = async (options: Options, stop = false) => {
        /* held until what was written before the verdict is read and the run told to stop: a few real
         * milliseconds ran out on a loaded machine, and the verdict was in first (2027-01-01) */
        let hear = () => undefined as void;
        const heard = new Promise<void>(resolve => (hear = resolve));
        const d = demo(['a', 'b'], { up: options.up, stopHeard: () => heard });
        await d.run({ name: 'b', run: () => Promise.resolve() });
        d.link.inUse = options.inUse === true;
        await d.run({ name: 'a', run: () => Promise.resolve(d.progress.failed('[a] wrong')) });
        const before = d.wrote();
        if (stop) d.progress.stop();
        hear();
        await d.progress.settled();
        return { before, after: d.wrote() };
    };
    const line = [{ part: 'a', line: '[a] wrong' }];

    it.each([
        ['no WebKit in use, the link up', { inUse: false, up: true }],
        ['no WebKit in use, the link gone', { inUse: false, up: false }],
        ['WebKit in use, and it answers', { inUse: true, up: true }],
    ])('REMOTE-37: with %s it is real, and stands', async (_, options) => {
        const { before, after } = await failing(options);
        /* set aside until judged, so that a kill in between leaves the part to be run again */
        expect(before).toMatchObject({ failed: [], setAside: line });
        expect(after).toMatchObject({ failed: line, setAside: [], passed: [{ name: 'b' }] });
    });

    it('REMOTE-37: with WebKit in use and no answer, or the run being stopped, it is set aside and its part has no pass', async () => {
        for (const { after } of [
            await failing({ inUse: true, up: false }),
            await failing({ inUse: false, up: true }, true),
        ])
            expect(after).toMatchObject({ failed: [], setAside: line, passed: [{ name: 'b' }] });
    });

    it('REMOTE-37: one no part can be named for costs every part its pass', async () => {
        const { progress, link, wrote, run, passed } = demo(['a', 'b'], { up: false });
        await run({ name: 'a', run: () => Promise.resolve() });
        expect(passed()).toEqual(['a']);
        link.inUse = true;
        progress.failed('from nowhere');
        await run({ name: 'b', run: () => Promise.resolve() });
        await progress.settled();
        expect(passed()).toEqual([]);
        expect(wrote().setAside).toEqual([{ line: 'from nowhere' }]);
    });

    it('REMOTE-37: one after the parts is real, whatever the link, and the parts keep their passes', async () => {
        const { progress, link, wrote, run, passed } = demo(['a'], { up: false });
        await run({ name: 'a', run: () => Promise.resolve() });
        link.inUse = true;
        progress.failedAfter('ui-check-manual.mjs exited 1');
        await progress.settled();
        expect(passed()).toEqual(['a']);
        expect(wrote().failed).toEqual([{ line: 'ui-check-manual.mjs exited 1' }]);
    });

    /*
     * A browser whose link can go, in Playwright's own order (connectToBrowser): every context closes,
     * unasked, and the browser is said to be disconnected only on a later turn.
     */
    function fakeWebkit() {
        const link = { up: true, hangs: false, connected: true };
        const open = new Set<EventEmitter>();
        const browser = {
            newContext: () => {
                if (link.hangs) return new Promise<never>(() => undefined);
                if (!link.up) return Promise.reject(new Error('Target closed'));
                const ctx = Object.assign(new EventEmitter(), {
                    close: () => {
                        if (open.delete(ctx)) ctx.emit('close');
                        return Promise.resolve();
                    },
                });
                open.add(ctx);
                return Promise.resolve(ctx);
            },
            isConnected: () => link.connected,
        };
        const drop = () => {
            link.up = false;
            for (const ctx of open) ctx.emit('close');
            open.clear();
            setTimeout(() => (link.connected = false), 0);
        };
        /* closed on purpose, it goes the same way */
        const close = () => Promise.resolve(drop());
        return { link, browser, drop, close };
    }

    it('REMOTE-37: WebKit is in use from the asking for a page until the check closed it with the link up, by part', async () => {
        const { inPart } = await import('../tools/demo-reach.mjs');
        const fresh = await import('../tools/demo-progress.mjs');
        const { browser, drop } = fakeWebkit();
        const use = fresh.watchWebkit(browser);
        const ctx = await inPart('a', () => browser.newContext());
        expect([use.inUse('a'), use.inUse('b')]).toEqual([true, false]);
        await ctx.close();
        await ctx.close();
        expect(use.inUse('a')).toBe(false);
        const lost = await inPart('a', () => browser.newContext());
        drop();
        /* a check's clean-up, before anything says the browser is disconnected (the run of 2026-12-31) */
        await lost.close();
        expect(browser.isConnected()).toBe(true);
        expect(use.inUse('a')).toBe(true);
        await expect(inPart('b', () => browser.newContext())).rejects.toThrow('Target closed');
        expect(use.inUse('b')).toBe(true);
        /* one opened outside every part could be any part's */
        expect(use.inUse('c')).toBe(false);
        await expect(browser.newContext()).rejects.toThrow('Target closed');
        expect(use.inUse('c')).toBe(true);
    });

    /*
     * The demo's own wiring over one part that leaves a WebKit page open, with a wait on it or without,
     * up to the point where its WebKit is closed: a run cut off there wrote down what `cut` says.
     */
    async function leavingOpen({ wait }: { wait: boolean }) {
        const { currentPart } = await import('../tools/demo-reach.mjs');
        const fresh = await import('../tools/demo-progress.mjs');
        const root = tmp();
        const webkit = fakeWebkit();
        const progress = fresh.demoProgress({
            ...{ parts: ['a', 'b'], build: B1, kept: {} },
            /* a turn after the one in which the fake's link goes, however slow the machine */
            stopHeard: () => new Promise(resolve => setTimeout(() => setTimeout(resolve, 0), 0)),
            webkit: fresh.watchWebkit(webkit.browser, 20),
            write: text => fresh.writeProgress(root, text),
        });
        const wrote = () => readProgress(root);
        await progress
            .part({
                name: 'a',
                run: async () => {
                    const ctx = await webkit.browser.newContext();
                    progress.checked();
                    const heard = AsyncResource.bind(() => progress.failed('left behind'));
                    expect(currentPart()).toBe('a');
                    if (wait) ctx.once('close', heard);
                },
            })
            .run();
        await progress.part({ name: 'b', run: () => Promise.resolve() }).run();
        return { ...webkit, progress, wrote, cut: wrote() };
    }

    it('REMOTE-36: a part that left a WebKit page open has no pass in a run cut off before it is closed', async () => {
        const { cut } = await leavingOpen({ wait: true });
        expect(cut).toMatchObject({ started: ['a', 'b'], passed: [{ name: 'b' }] });
        /* the run that takes it up is not given that part */
        const { resumeFrom, resultRecord } = await import('../tools/remote-check-resume.mjs');
        const args = {
            ...{ kind: 'run' as const, repo: 'x', runId: '2'.repeat(16), commitPaths: '' },
            ...{ base: 'a', commit: 'c', tree: 't', job: 'demo' as const, from: '1'.repeat(16) },
        };
        const record = resultRecord(
            { ...args, runId: '1'.repeat(16) },
            {
                ...{ status: 143, ended: 'lease', progress: cut },
                attempts: [{ status: 143, signal: null, ended: 'lease', pausedMs: 0 }],
            },
        );
        expect(resumeFrom(args, record)).toMatchObject({
            kept: { passed: [{ name: 'b' }] },
            restarts: [{ again: ['a'] }],
        });
    });

    it('REMOTE-36: it gets its pass once WebKit is closed with nothing more heard', async () => {
        const { progress, close, wrote } = await leavingOpen({ wait: false });
        expect(progress.everyPartPassed()).toBe(false);
        expect(await progress.closeWebkit(close)).toEqual([]);
        expect(progress.everyPartPassed()).toBe(true);
        expect(wrote()?.passed).toEqual([
            { name: 'b', reach: [], checks: 0 },
            { name: 'a', reach: [], checks: 1 },
        ]);
    });

    it('REMOTE-37: what is heard as the demo closes WebKit is real when it answered just before', async () => {
        const { progress, close, wrote } = await leavingOpen({ wait: true });
        await progress.closeWebkit(close);
        expect(wrote()).toMatchObject({
            failed: [{ part: 'a', line: 'left behind' }],
            setAside: [],
            passed: [{ name: 'b' }],
        });
    });

    it('REMOTE-37: with WebKit gone before the close, a part that left it open is set aside, never passed', async () => {
        const { progress, link, close, wrote } = await leavingOpen({ wait: false });
        link.up = false;
        const failures = await progress.closeWebkit(close);
        expect(failures).toEqual([expect.stringContaining('[a] left a page open on WebKit')]);
        await progress.settled();
        expect(wrote()).toMatchObject({
            failed: [],
            setAside: [{ part: 'a', line: failures[0] }],
            passed: [{ name: 'b' }],
        });
    });

    it('REMOTE-37: WebKit answers with a page opened and closed; one that throws or hangs has not', async () => {
        const { link, browser } = fakeWebkit();
        const use = watchWebkit(browser, 20);
        expect(await use.answers()).toBe(true);
        /* the asking itself is nobody's use of it */
        expect(use.inUse('a')).toBe(false);
        link.up = false;
        expect(await use.answers()).toBe(false);
        link.hangs = true;
        expect(await use.answers()).toBe(false);
    });
});

describe('what the checks met', () => {
    /* one run in modules of its own: what it was given, and the parts it ran whole or was cut off in */
    async function runOf(
        kept: Kept,
        whole: Record<string, string>,
        cutOff: Record<string, string>,
    ) {
        vi.resetModules();
        const reachOf = await import('../tools/demo-reach.mjs');
        const pinch = await import('../tools/ui-check-map-pinch.mjs');
        const fresh = await import('../tools/demo-progress.mjs');
        const root = tmp();
        const progress = fresh.demoProgress({
            ...{ parts: ['a', 'b'], build: B1, kept },
            stopHeard: () => Promise.resolve(),
            webkit: { inUse: () => false, answers: () => Promise.resolve(true) },
            write: text => fresh.writeProgress(root, text),
        });
        for (const [name, what] of Object.entries(whole))
            await progress
                .part({
                    name,
                    run: () => Promise.resolve(reachOf.reach('map-pinch', what)),
                })
                .run();
        for (const [name, what] of Object.entries(cutOff))
            void progress
                .part({
                    name,
                    run: () => {
                        reachOf.reach('map-pinch', what);
                        return new Promise(() => undefined);
                    },
                })
                .run();
        const got = readProgress(root);
        const left = { build: got?.build, passed: got?.passed };
        return { left, unmet: pinch.mapPinchUnreached(undefined) };
    }
    const ALL = ['chrome, iPad', 'chrome, 360 px phone', 'webkit, iPad', 'webkit, 360 px phone'];

    it('REMOTE-38: is judged over the kept parts and the new ones together; what only a cut-off part met is not met', async () => {
        const first = await runOf({}, { a: 'chrome, iPad' }, { b: 'webkit, iPad' });
        /* the second run of b meets the phone, and never the iPad it met before it was cut off */
        const second = await runOf(first.left, { b: 'webkit, 360 px phone' }, {});
        const unmet = ALL.filter(at => second.unmet.some(line => line.includes(at)));
        expect(unmet).toEqual(['chrome, 360 px phone', 'webkit, iPad']);
    });
});

describe('a kept part and the build', () => {
    const kept: Kept = { build: B1, passed: [{ name: 'a', reach: [], checks: 7 }] };

    it('REMOTE-40: is kept on the same build', () => {
        const { progress, wrote } = demo(['a', 'b'], { kept });
        expect(progress.kept).toEqual(['a']);
        expect(wrote()).toMatchObject({ rebuilt: false, passed: [{ name: 'a', kept: true }] });
    });

    it('DEMO-69: the checks of a kept part are counted with this run’s, those of a dropped one are not', async () => {
        const counted = async (d: ReturnType<typeof demo>) => {
            await d.run({ name: 'b', run: () => Promise.resolve(d.progress.checked()) });
            return [d.progress.checksMade(), partsLine(['a', 'b'], d.progress.kept)];
        };
        expect(await counted(demo(['a', 'b'], { kept }))).toEqual([8, '2 parts (1 kept)']);
        expect(await counted(demo(['a', 'b'], { kept, build: B2 }))).toEqual([1, '2 parts']);
    });

    it('REMOTE-40: starts over with the rest on another, which is written down', () => {
        const { progress, wrote } = demo(['a', 'b'], { kept, build: B2 });
        expect(progress.kept).toEqual([]);
        expect(wrote()).toMatchObject({ build: B2, rebuilt: true, passed: [] });
        expect(demo(['a', 'b'], { build: B2 }).wrote().rebuilt).toBe(false);
    });

    it('REMOTE-40: a part this demo does not have is refused, never dropped in silence', () => {
        expect(() => demo(['b'], { kept })).toThrow('no part of this demo is named a');
    });

    it('REMOTE-40: the sum changes with any file of the web build, the daemon or a plugin, its name too', () => {
        const root = tmp();
        const files = [
            'packages/web/dist/assets/index.js',
            'dist/mabel-demo.mjs',
            'dist/plugins/n64/live.js',
        ];
        for (const file of files) {
            fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
            fs.writeFileSync(path.join(root, file), 'x');
        }
        const sums = [buildSum(root)];
        expect(buildSum(root)).toBe(sums[0]);
        for (const file of files) {
            fs.writeFileSync(path.join(root, file), 'y');
            sums.push(buildSum(root));
        }
        fs.renameSync(path.join(root, 'dist/plugins/n64'), path.join(root, 'dist/plugins/ps1'));
        sums.push(buildSum(root));
        expect(new Set(sums).size).toBe(5);
    });
});

describe("the runner's reading of it", () => {
    it('REMOTE-42: a file in another form is refused, and none is a demo that had not begun', () => {
        const root = tmp();
        expect(readProgress(root)).toBeUndefined();
        for (const text of ['{}', '[]', 'null', `{"build":"${B1}","passed":[{}]}`]) {
            writeProgress(root, text);
            expect(() => readProgress(root)).toThrow(/isn't in the form expected/);
        }
        const file = path.join(root, PROGRESS_FILE);
        fs.rmSync(file);
        fs.symlinkSync('/etc/hostname', file);
        expect(() => readProgress(root)).toThrow(/isn't a plain file/);
    });

    it('REMOTE-36: the demo hands every failure to its progress, and settles it before its verdict', () => {
        const source = fs.readFileSync(
            path.join(import.meta.dirname, '../tools/ui-check-demo.mjs'),
            'utf8',
        );
        const steps = [
            '    progress.failed(`[${game}] ${msg}`);',
            '.map(progress.part);',
            'progress.closeWebkit(() => safari.close());',
            'heard: progress.failed',
            'if (progress.everyPartPassed()) failures.slice(ofParts).forEach(progress.failedAfter);',
            'failures.slice(beforeAlone).forEach(progress.failedAfter);\nawait progress.settled();',
            '\nawait verdict(',
        ].map(text => source.indexOf(text));
        expect(steps).not.toContain(-1);
        expect(steps).toEqual([...steps].sort((a, b) => a - b));
    });
});

describe('a run that is stopped (DEMO-92)', () => {
    it('DEMO-92: closes its record the moment the signal is heard, before a daemon is stopped', async () => {
        const root = tmp();
        for (const dir of ['packages/web/dist', 'dist'])
            fs.mkdirSync(path.join(root, dir), { recursive: true });
        fs.writeFileSync(path.join(root, 'dist/a.js'), 'a');
        const before = process.env[KEPT_ENV];
        process.env[KEPT_ENV] = JSON.stringify({ build: B1, passed: [] });
        try {
            const target = new EventEmitter();
            const exits: number[] = [];
            const signals = stopOnSignals({
                target,
                exit: code => void exits.push(code),
                say: () => {},
            });
            const webkit = { inUse: () => false, answers: () => Promise.resolve(true) };
            const progress = progressHere(
                root,
                [{ name: 'game', run: () => Promise.resolve() }],
                webkit,
                signals,
            );
            /* a daemon that fails the part it served as it is stopped */
            signals.add(async () => {
                await progress
                    .part({
                        name: 'game',
                        run: () => Promise.reject(new Error('its daemon was stopped')),
                    })
                    .run()
                    .catch(() => {});
                await progress.settled();
            });
            target.emit('SIGTERM');
            await vi.waitFor(() => expect(exits).toEqual([143]));
            const written = readProgress(root);
            expect(written?.failed).toEqual([]);
        } finally {
            if (before === undefined) delete process.env[KEPT_ENV];
            else process.env[KEPT_ENV] = before;
        }
    });
});
