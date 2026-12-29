import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { demoPorts } from '../tools/demo-daemon.mjs';
import {
    BYTES_PER_PART,
    MOST_AT_ONCE,
    THREADS_PER_PART,
    inTurns,
    oneAtATime,
    partsAtOnce,
    runParts,
} from '../tools/demo-parts.mjs';
import { endDemo } from '../tools/demo-stamp.mjs';

const GB = 1024 ** 3;
const quiet = () => undefined;
const read = (file: string) =>
    fs.readFileSync(path.resolve(import.meta.dirname, '../tools', file), 'utf8');

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
});

/* work that ends only when told, and what was started so far */
function heldWork() {
    const started: string[] = [];
    const ends = new Map<string, () => void>();
    const work = (name: string) => {
        started.push(name);
        return new Promise<string>(resolve => ends.set(name, () => resolve(`did ${name}`)));
    };
    const end = async (name: string) => {
        ends.get(name)?.();
        await new Promise(resolve => setImmediate(resolve));
    };
    return { started, work, end };
}

describe('how many parts of the demo run at once', () => {
    it.each([
        ['the gaming PC', 16, 26 * GB, 4],
        ['a laptop with memory to spare', 12, 9 * GB, 3],
        ['the same laptop beside other work', 12, 5.5 * GB, 2],
        ['the same laptop nearly full', 12, 1 * GB, 1],
        ["GitHub's runner", 4, 14 * GB, 1],
        ['one thread', 1, 14 * GB, 1],
        ['a machine far larger', 128, 500 * GB, MOST_AT_ONCE],
    ])('DEMO-70: %s', (_, threads, freeBytes, atOnce) => {
        expect(partsAtOnce({}, { threads, freeBytes })).toBe(atOnce);
    });

    it('DEMO-70: neither the threads nor the memory is promised twice', () => {
        for (const threads of [4, 8, 12, 16])
            for (const freeBytes of [3 * GB, 6 * GB, 12 * GB]) {
                const atOnce = partsAtOnce({}, { threads, freeBytes });
                expect(atOnce * THREADS_PER_PART).toBeLessThanOrEqual(threads);
                expect(atOnce * BYTES_PER_PART).toBeLessThanOrEqual(freeBytes);
            }
    });

    it('DEMO-70: GAMESLATE_DEMO_PARTS decides instead, and anything but a count is refused', () => {
        const machine = { threads: 4, freeBytes: GB };
        expect(partsAtOnce({ GAMESLATE_DEMO_PARTS: '3' }, machine)).toBe(3);
        for (const asked of ['0', '', 'all', '-1', '2.5'])
            expect(() => partsAtOnce({ GAMESLATE_DEMO_PARTS: asked }, machine)).toThrow(
                /GAMESLATE_DEMO_PARTS/,
            );
    });
});

describe('parts beside each other', () => {
    it('DEMO-69: as many as allowed run at once, and the next starts when one ends', async () => {
        const { started, work, end } = heldWork();
        const all = inTurns(['a', 'b', 'c', 'd'], 2, work);
        expect(started).toEqual(['a', 'b']);
        await end('b');
        expect(started).toEqual(['a', 'b', 'c']);
        await end('c');
        await end('d');
        await end('a');
        expect(await all).toEqual(['did a', 'did b', 'did c', 'did d']);
    });

    it('DEMO-69: one at a time runs them in order, and more at once than parts runs each once', async () => {
        for (const atOnce of [1, 9]) {
            const ran: number[] = [];
            await inTurns([1, 2, 3], atOnce, n => Promise.resolve(ran.push(n)));
            expect(ran).toEqual([1, 2, 3]);
        }
    });

    it('DEMO-69: each part has a port of its own', async () => {
        const ports = await demoPorts(20);
        expect(new Set(ports).size).toBe(20);
        vi.stubEnv('GAMESLATE_DEMO_PORT', '4400');
        expect(await demoPorts(3)).toEqual([4400, 4401, 4402]);
    });

    it('DEMO-69: the demo gives every game a part, beside the one for the shell', () => {
        const source = read('ui-check-demo.mjs');
        expect(source).toMatch(/part\(SHELL_PART, games\[0\], checkShellPart\)/);
        expect(source).toMatch(/\.\.\.games\.map\(game => part\(game, game, checkGamePart\)\)/);
        expect(source).toMatch(/demoPorts\(parts\.length\)/);
    });
});

describe('what the parts share', () => {
    it('DEMO-72: one part at a time has it, and a failed turn passes it on', async () => {
        const { started, work, end } = heldWork();
        const alone = oneAtATime();
        const a = alone(() => work('a'));
        const b = alone(() => Promise.reject(new Error('b failed')));
        const c = alone(() => work('c'));
        await end('none');
        expect(started).toEqual(['a']);
        await end('a');
        expect(await a).toBe('did a');
        await expect(b).rejects.toThrow('b failed');
        await end('none');
        expect(started).toEqual(['a', 'c']);
        await end('c');
        expect(await c).toBe('did c');
    });

    it('DEMO-72: every check that copies takes the clipboard for itself', () => {
        const source = read('ui-check-reports.mjs');
        const copying = [...source.matchAll(/^(?:export )?async function (\w+)[^]*?^}/gm)]
            .filter(([body]) => body.includes('await pasted('))
            .map(([, name]) => name);
        expect(copying).toEqual(['checkReportCopy', 'pluginWords']);
        for (const name of copying)
            expect(source).toMatch(new RegExp(`withClipboard\\(\\(\\) => ${name}\\(`));
    });
});

describe('one verdict over the parts', () => {
    const parts = (failing: string[]) =>
        ['doom', 'wind-waker', 'the shell'].map(name => ({
            name,
            run: () =>
                failing.includes(name)
                    ? Promise.reject(new Error('its demo did not start'))
                    : Promise.resolve(),
        }));

    it('DEMO-71: a part that stops fails under its name, and the others still run', async () => {
        const lines: string[] = [];
        const failures = await runParts(parts(['doom']), 1, line => lines.push(line));
        expect(failures).toEqual(['[doom] its demo did not start']);
        expect(lines.map(l => l.replace(/\d+ s$/, 'N s'))).toEqual([
            'ui:demo: part doom stopped after N s',
            'ui:demo: part wind-waker ended after N s',
            'ui:demo: part the shell ended after N s',
        ]);
    });

    it('DEMO-71: one failing part fails the run and leaves no stamp; all passing writes it', async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-parts-'));
        fs.writeFileSync(path.join(root, 'plugins.lock.json'), '{"plugins":[]}');
        const stamp = path.join(root, '.cache/demo-passed.json');
        const errors = vi.spyOn(console, 'error').mockImplementation(quiet);
        vi.spyOn(console, 'log').mockImplementation(quiet);
        vi.spyOn(process, 'exit').mockImplementation(code => {
            throw new Error(`exit ${code}`);
        });
        const verdict = async (failing: string[]) => {
            const failures = await runParts(parts(failing), 3, quiet);
            endDemo({ root, outDir: root, failures, onlyGames: undefined });
        };
        await expect(verdict(['wind-waker'])).rejects.toThrow('exit 1');
        expect(errors.mock.calls.flat().join('\n')).toContain('[wind-waker] its demo');
        expect(fs.existsSync(stamp)).toBe(false);
        await verdict([]);
        expect(fs.existsSync(stamp)).toBe(true);
        fs.rmSync(root, { recursive: true, force: true });
    });

    it("DEMO-71: a promise a check left behind is one of the run's failures, not its end", () => {
        expect(read('ui-check-demo.mjs')).toMatch(
            /^process\.on\('unhandledRejection', err =>\s+failures\.push\(/m,
        );
    });

    it('DEMO-71: the demo waits for every part before its verdict', () => {
        const source = read('ui-check-demo.mjs');
        const at = (text: string) => source.indexOf(text);
        expect(at('failures.push(...(await runParts(')).toBeGreaterThan(0);
        expect(at('endDemo({')).toBeGreaterThan(at('failures.push(...(await runParts('));
        expect(at('endDemo({')).toBeGreaterThan(at('...standaloneFailures('));
    });
});
