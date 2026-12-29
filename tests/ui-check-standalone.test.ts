import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { builtStylesheet } from '../tools/ui-check-built-css.mjs';
import { drawn } from '../tools/ui-check-map-bars-entry.mjs';
import {
    STANDALONE_CHECKS,
    runStandaloneChecks,
    runsItself,
    standaloneFailures,
} from '../tools/ui-check-standalone.mjs';

const TOOLS = path.resolve(import.meta.dirname, '../tools');
const read = (f: string) => fs.readFileSync(path.join(TOOLS, f), 'utf8');

/* a statement at column 0 that pushes the gate's result, however it is wrapped or the list is named */
const callsGateAtTopLevel = (source: string) =>
    /^\w+\.push\(\s*\.\.\.\s*standaloneFailures\(\s*\)\s*,?\s*\);/m.test(source);

describe('which scripts run themselves (DEMO-59)', () => {
    it.each([
        ['await main();', true],
        ['void main();', true],
        ['main();', true],
        ['main().catch(e => { process.exitCode = 1; });', true],
        ['await main()', true],
        ['main(); // note', true],
        ['main() // note', true],
        ['main().then(() => undefined);', true],
        ['main().finally(() => undefined);', true],
        ['main().then(a).catch(b);', true],
        ['process.exit(failures.length === 0 ? 0 : 1);', true],
        ['    process.exit(1);', false],
        ['main().other();', false],
        ['  await main();', false],
        ['// await main();', false],
        ['export async function main() {}', false],
        ['const x = domain();', false],
    ])('DEMO-59: %s -> %s', (source, expected) => {
        expect(runsItself(source)).toBe(expected);
    });
});

describe('the checks that are a script of their own (DEMO-58)', () => {
    it('DEMO-58: every such ui-check script is in the list ui:demo runs', () => {
        const scripts = fs
            .readdirSync(TOOLS)
            .filter(f => /^ui-check.*\.mjs$/.test(f) && runsItself(read(f)));
        expect(scripts).toContain('ui-check-map-bars.mjs');
        expect(scripts.filter(f => !STANDALONE_CHECKS.includes(f))).toEqual([]);
    });

    it('DEMO-58: the place plate check (MAP-210) is in the list, runs itself, and draws through the shared page', () => {
        expect(STANDALONE_CHECKS).toContain('ui-check-place-plate.mjs');
        expect(runsItself(read('ui-check-place-plate.mjs'))).toBe(true);
        expect(read('ui-check-place-plate.mjs')).toMatch(/from '\.\/place-plate\.mjs'/);
        expect(read('place-plate.mjs')).toMatch(/from '\.\/ui-check-map-bars-entry\.mjs'/);
    });

    it('DEMO-58: every file in the list exists', () => {
        for (const f of STANDALONE_CHECKS) expect(fs.existsSync(path.join(TOOLS, f))).toBe(true);
    });

    it('DEMO-63: the gate runs the list, except with a game subset, and passes failures through', () => {
        const ran: string[] = [];
        const run = () => {
            ran.push('ran');
            return ['ui-check-map-bars.mjs exited 1'];
        };
        expect(standaloneFailures({ GAMESLATE_DEMO_GAMES: 'doom' }, run)).toEqual([]);
        expect(ran).toEqual([]);
        expect(standaloneFailures({}, run)).toEqual(['ui-check-map-bars.mjs exited 1']);
        expect(ran).toEqual(['ran']);
    });

    it.each([
        ['failures.push(...standaloneFailures());', true],
        ['failures.push(\n    ...standaloneFailures(),\n);', true],
        ['issues.push( ...standaloneFailures() );', true],
        ['    failures.push(...standaloneFailures());', false],
        ['if (!only)\n    failures.push(...standaloneFailures());', false],
        ['// failures.push(...standaloneFailures());', false],
        ['const f = standaloneFailures;', false],
    ])('DEMO-63: the gate call at the top level of %j -> %s', (source, expected) => {
        expect(callsGateAtTopLevel(source)).toBe(expected);
    });

    it('DEMO-63: ui-check-demo.mjs calls the gate once, at the top level, not inside a condition', () => {
        const source = read('ui-check-demo.mjs');
        expect(source.match(/standaloneFailures\(/g) ?? []).toHaveLength(1);
        expect(callsGateAtTopLevel(source)).toBe(true);
    });
});

describe('a standalone check that hangs does not hang the run (DEMO-60)', () => {
    it('DEMO-60: a script past its limit is killed and named', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'standalone-'));
        fs.writeFileSync(path.join(dir, 'hang.mjs'), 'setInterval(() => undefined, 1000);\n');
        expect(runStandaloneChecks(['hang.mjs'], { dir, timeoutMs: 1500 })).toEqual([
            'hang.mjs timed out after 1500 ms',
        ]);
    }, 30_000);

    /* only the hanging script gets a tight limit: node's start under load is not what this is about */
    it('DEMO-60: a script that exits 0 passes and one that exits 1 fails, under a limit with room', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'standalone-'));
        fs.writeFileSync(path.join(dir, 'ok.mjs'), 'process.exitCode = 0;\n');
        fs.writeFileSync(path.join(dir, 'bad.mjs'), 'process.exitCode = 1;\n');
        expect(runStandaloneChecks(['ok.mjs', 'bad.mjs'], { dir, timeoutMs: 60_000 })).toEqual([
            'bad.mjs exited 1',
        ]);
    }, 90_000);
});

describe('the built stylesheet the checks measure (DEMO-62)', () => {
    const SECOND = 1000;
    const build = (files: Record<string, number>, sourceAt: number) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'built-css-'));
        const src = path.join(dir, 'styles.css');
        fs.writeFileSync(src, 'src');
        fs.utimesSync(src, sourceAt, sourceAt);
        const assets = path.join(dir, 'assets');
        fs.mkdirSync(assets);
        for (const [name, at] of Object.entries(files)) {
            const file = path.join(assets, name);
            fs.writeFileSync(file, name);
            fs.utimesSync(file, at, at);
        }
        return { assets, src };
    };
    const now = Date.now() / SECOND;

    it('DEMO-62: takes the newest stylesheet, not the first one listed', () => {
        const { assets, src } = build({ 'a-old.css': now - 100, 'b-new.css': now - 5 }, now - 50);
        expect(builtStylesheet(assets, src)).toBe('b-new.css');
    });

    it('DEMO-62: refuses a newest stylesheet older than its source, naming the build', () => {
        const { assets, src } = build({ 'a.css': now - 100, 'b.css': now - 90 }, now - 5);
        expect(() => builtStylesheet(assets, src)).toThrow(
            /older than styles\.css: run `yarn build:web`/,
        );
    });

    it('DEMO-62: says so when there is no stylesheet', () => {
        const { assets, src } = build({ 'x.js': now }, now);
        expect(() => builtStylesheet(assets, src)).toThrow(/no built stylesheet/);
    });

    it('DEMO-62: the scripts take it from the shared helper', () => {
        for (const f of ['ui-check-map-bars.mjs', 'ui-check-pad-phone.mjs', 'place-plate.mjs']) {
            expect(read(f)).toMatch(
                /import \{[^}]*\bbuiltStylesheet\b[^}]*\} from '\.\/ui-check-built-css\.mjs'/,
            );
            expect(read(f)).toMatch(/\bbuiltStylesheet\(/);
        }
    });
});

describe('the Map bars check draws its page offline (#499)', () => {
    it('DEMO-58: the components it renders get the props they need, a level bar drawn and no pinned boss bar (MAP-300)', async () => {
        const { bars, strip } = await drawn();
        const page = bars({ floors: true, bosses: 2, level: true });
        expect(page).not.toContain('boss-bar');
        expect(page).toContain('level-bar');
        expect(bars({ floors: true, bosses: 2, level: false })).not.toContain('map-status-bars');
        expect(strip()).toContain('vitals-strip');
    }, 60_000);

    it('MAP-387: the page the check measures draws the floor-not-visited line as the last row of the top bar', async () => {
        const { bars } = await drawn();
        const page = bars({ floors: true, bosses: 0, level: false, unvisited: true });
        expect(page).toMatch(/map-bar-top[\s\S]*map-floor-unvisited-row/);
        expect(bars({ floors: true, bosses: 0, level: false })).not.toContain(
            'map-floor-unvisited',
        );
    }, 60_000);

    it('DEMO-61: each call bundles into a file of its own and leaves none behind', async () => {
        const harness = path.resolve(import.meta.dirname, '../.harness');
        /* a folder of its own, so a ui:demo running beside this test cannot change what is listed */
        fs.mkdirSync(harness, { recursive: true });
        const scratch = path.join(fs.mkdtempSync(path.join(harness, 'bundle-test-')), 'bundles');
        const [a, b] = await Promise.all([drawn(scratch), drawn(scratch)]);
        expect(a.strip()).toContain('vitals-strip');
        expect(b.strip()).toContain('vitals-strip');
        expect(fs.existsSync(scratch)).toBe(true);
        expect(fs.readdirSync(scratch)).toEqual([]);
        fs.rmSync(path.dirname(scratch), { recursive: true, force: true });
    }, 60_000);
});
