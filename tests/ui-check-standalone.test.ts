import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawn } from '../tools/ui-check-map-bars-entry.mjs';
import {
    STANDALONE_CHECKS,
    runStandaloneChecks,
    runsItself,
} from '../tools/ui-check-standalone.mjs';

const TOOLS = path.resolve(import.meta.dirname, '../tools');
const read = (f: string) => fs.readFileSync(path.join(TOOLS, f), 'utf8');

describe('which scripts run themselves (DEMO-59)', () => {
    it.each([
        ['await main();', true],
        ['void main();', true],
        ['main();', true],
        ['main().catch(e => { process.exitCode = 1; });', true],
        ['await main()', true],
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

    it('DEMO-58: every file in the list exists and ui-check-demo.mjs runs the list', () => {
        for (const f of STANDALONE_CHECKS) expect(fs.existsSync(path.join(TOOLS, f))).toBe(true);
        expect(read('ui-check-demo.mjs')).toMatch(
            /failures\.push\(\.\.\.runStandaloneChecks\(\)\)/,
        );
    });

    it('DEMO-58: the bars script refuses a stylesheet older than the source', () => {
        expect(read('ui-check-map-bars.mjs')).toContain('older than styles.css');
    });
});

describe('a standalone check that hangs does not hang the run (DEMO-60)', () => {
    it('DEMO-60: a script past its limit is killed and named, one that exits 0 passes, one that exits 1 fails', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'standalone-'));
        fs.writeFileSync(path.join(dir, 'hang.mjs'), 'setInterval(() => undefined, 1000);\n');
        fs.writeFileSync(path.join(dir, 'ok.mjs'), 'process.exitCode = 0;\n');
        fs.writeFileSync(path.join(dir, 'bad.mjs'), 'process.exitCode = 1;\n');
        const failures = runStandaloneChecks(['ok.mjs', 'hang.mjs', 'bad.mjs'], {
            dir,
            timeoutMs: 1500,
        });
        expect(failures).toEqual(['hang.mjs timed out after 1500 ms', 'bad.mjs exited 1']);
    }, 30_000);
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

    it('DEMO-61: each call bundles into a file of its own and leaves none behind', async () => {
        const harness = path.resolve(import.meta.dirname, '../.harness');
        const bundles = () =>
            fs.existsSync(harness)
                ? fs.readdirSync(harness).filter(f => f.startsWith('map-bars-entry'))
                : [];
        const before = bundles();
        const [a, b] = await Promise.all([drawn(), drawn()]);
        expect(a.strip()).toContain('vitals-strip');
        expect(b.strip()).toContain('vitals-strip');
        expect(bundles()).toEqual(before);
        expect(fs.existsSync(path.join(harness, 'map-bars-entry.cjs'))).toBe(false);
    }, 60_000);
});
