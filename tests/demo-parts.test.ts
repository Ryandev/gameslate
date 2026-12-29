import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { portPicker, startDemo } from '../tools/demo-daemon.mjs';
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
import { visitTally } from '../tools/ui-check-slots.mjs';

const GB = 1024 ** 3;
const quiet = () => undefined;
const read = (file: string) =>
    fs.readFileSync(path.resolve(import.meta.dirname, '../tools', file), 'utf8');

afterEach(() => {
    vi.restoreAllMocks();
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
        const next = portPicker({});
        const ports = await Promise.all(Array.from({ length: 20 }, next));
        expect(new Set(ports).size).toBe(20);
        const fixed = portPicker({ GAMESLATE_DEMO_PORT: '4400' });
        expect([await fixed(), await fixed(), await fixed()]).toEqual([4400, 4401, 4402]);
    });

    it("DEMO-69: a part's demo is its own daemon's, never whoever else answers on the port", async () => {
        const stranger = http.createServer((_, res) => res.end('ok'));
        await new Promise<void>(resolve => stranger.listen(0, '127.0.0.1', resolve));
        const address = stranger.address();
        const port = typeof address === 'object' && address !== null ? address.port : 0;
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-session-'));
        const session = (name: string, text: string) => {
            fs.writeFileSync(path.join(dir, name), text);
            return path.join(dir, name);
        };
        try {
            /* its daemon couldn't have the port: it ends a moment after the stranger could answer */
            const ends = session('ends.mjs', 'setTimeout(() => process.exit(3), 1000);');
            await expect(startDemo('doom', port, ends)).rejects.toThrow(
                'demo for doom did not start: it ended with 3',
            );
            const up = session('up.mjs', "process.send('up'); setInterval(() => {}, 1000);");
            const child = await startDemo('doom', port, up);
            expect(child.exitCode).toBeNull();
            const ended = new Promise(resolve => child.once('exit', resolve));
            child.kill('SIGTERM');
            await ended;
        } finally {
            stranger.close();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('DEMO-69: a demo that does not start says the last its session wrote (#1035)', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-session-'));
        const file = path.join(dir, 'ends.mjs');
        /* the daemon's reason and stack come first, then the session's own error. The lines before are
         * one write: some 300 small ones fill the socket, and a crash loses what still waits */
        const text = [
            "console.error(Array.from({ length: 500 }, (_, i) => 'line ' + i).join('\\n'));",
            "console.error('Fatal GameSlate error: the port is taken');",
            "for (let i = 0; i < 10; i++) console.error('    at frame ' + i);",
            "throw new Error('the demo daemon ended with 1');",
        ];
        fs.writeFileSync(file, text.join('\n'));
        try {
            const failed = await startDemo('doom', 1, file).catch((err: unknown) => String(err));
            expect(failed).toContain('demo for doom did not start: it ended with 1');
            expect(failed).toContain('Fatal GameSlate error: the port is taken');
            expect(failed).toContain('Error: the demo daemon ended with 1');
            expect(failed).not.toContain('line 400');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('DEMO-69: a running session that goes on writing errors is never held up by them', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-session-'));
        const file = path.join(dir, 'talks.mjs');
        /* past what a pipe holds unread; it ends only once all of it was taken */
        const talk = "process.stderr.write('x'.repeat(1_000_000), () => process.exit(7));";
        fs.writeFileSync(file, `process.send('up', () => { ${talk} });`);
        try {
            const child = await startDemo('doom', 1, file);
            const code = child.exitCode ?? (await new Promise(r => child.once('exit', r)));
            expect(code).toBe(7);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it("DEMO-69: a start's limits keep off the wall clock, and the session's own ends first", () => {
        const limit = (file: string, name: string) => {
            const [, ms = ''] = new RegExp(`const ${name} = ([\\d_]+);`).exec(read(file)) ?? [];
            return Number(ms.replaceAll('_', ''));
        };
        const session = limit('demo-session.mjs', 'DAEMON_START_LIMIT_MS');
        expect(session).toBeGreaterThanOrEqual(120_000);
        expect(limit('demo-daemon.mjs', 'START_LIMIT_MS')).toBeGreaterThan(session);
        expect(read('demo-session.mjs')).not.toContain('Date.now() - startedAt');
    });

    it('DEMO-69: the demo gives every game a part, beside the one for the shell', () => {
        const source = read('ui-check-demo.mjs');
        expect(source).toMatch(/part\(SHELL_PART, games\[0\], checkShellPart\)/);
        expect(source).toMatch(/\.\.\.games\.map\(game => part\(game, game, checkGamePart\)\)/);
        /* asked as the part starts, not for them all before */
        expect(source).toMatch(/const port = await nextPort\(\);\s+const demo = await startDemo\(/);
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

    it('DEMO-72: every check that copies or pastes takes its turn with the one clipboard', () => {
        const tools = path.resolve(import.meta.dirname, '../tools');
        const copying = fs
            .readdirSync(tools)
            .filter(f => f.startsWith('ui-') && f.endsWith('.mjs'))
            .filter(f => /(?:Control|Meta|ControlOrMeta)\+[CVX]\b/i.test(read(f)));
        expect(copying).toEqual(['ui-check-reports.mjs', 'ui-check-unpaired.mjs']);
        for (const f of copying) {
            expect(read(f), f).toMatch(
                /import \{[^}]*withClipboard[^}]*\} from '.\/demo-parts.mjs'/,
            );
            expect(read(f), f).toContain('withClipboard(');
        }
    });

    it("DEMO-72: a visit's count is its own, two visits side by side", async () => {
        const visit = async (counters: boolean) => {
            const tally = visitTally();
            for (let i = 0; i < 3; i++) {
                tally.page();
                await Promise.resolve();
                if (!counters) tally.noCounters();
            }
            return tally.sawCounters();
        };
        expect(await Promise.all([visit(true), visit(false)])).toEqual([true, false]);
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

    /* a whole run in a process of its own, over the real demoRun and endDemo: how it ended, and
     * whether it left a stamp. Closing its stand-in for WebKit rejects what a check left behind. */
    function wholeRun(leaves: 'nothing' | 'one as it closes' | 'one after the verdict') {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-run-'));
        fs.writeFileSync(path.join(root, 'plugins.lock.json'), '{"plugins":[]}');
        const tool = (file: string) =>
            JSON.stringify(pathToFileURL(path.resolve(import.meta.dirname, '../tools', file)).href);
        const script = path.join(root, 'run.mjs');
        fs.writeFileSync(
            script,
            `import { demoRun, verdict } from ${tool('demo-parts.mjs')};
import { endDemo } from ${tool('demo-stamp.mjs')};
const failures = [];
let closed = () => undefined;
await demoRun({
    parts: [{ name: 'doom', run: async () => {
        if (${leaves === 'one as it closes'}) new Promise((_, reject) => (closed = reject));
        if (${leaves === 'one after the verdict'}) process.once('beforeExit', () => Promise.reject(new Error('late')));
    } }],
    atOnce: 1,
    failures,
    close: async () => closed(new Error('the page has been closed')),
});
await verdict(() => endDemo({ root: ${JSON.stringify(root)}, outDir: ${JSON.stringify(root)}, failures, onlyGames: undefined }));
`,
        );
        const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
        const stamped = fs.existsSync(path.join(root, '.cache/demo-passed.json'));
        fs.rmSync(root, { recursive: true, force: true });
        return { status: r.status, stamped, said: r.stdout + r.stderr };
    }

    it('DEMO-71: a promise a check left behind, rejected as the browser closes, fails the run and leaves no stamp', () => {
        const run = wholeRun('one as it closes');
        expect(run.said).toContain('UI demo check FAILED');
        expect(run.said).toContain("[a check's own promise] Error: the page has been closed");
        expect(run).toMatchObject({ status: 1, stamped: false });
    });

    it('DEMO-71: one rejected after the verdict still fails the run', () => {
        const run = wholeRun('one after the verdict');
        expect(run.said).toContain("[a check's own promise] Error: late");
        expect(run.status).toBe(1);
    });

    it('DEMO-71: the same run with nothing left behind passes and is stamped', () => {
        expect(wholeRun('nothing')).toMatchObject({ status: 0, stamped: true });
    });

    it('DEMO-71: the demo runs every part and all that follows before its verdict', () => {
        const source = read('ui-check-demo.mjs');
        const steps = [
            '\nawait demoRun({ parts, atOnce, failures, ',
            '\nfailures.push(...standaloneFailures());',
            '\nawait verdict(() => {',
            '    endDemo({',
        ].map(text => source.indexOf(text));
        expect(steps).not.toContain(-1);
        expect(steps).toEqual([...steps].sort((a, b) => a - b));
        expect(source.match(/endDemo\(\{/g)).toHaveLength(1);
    });
});
