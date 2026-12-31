import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/* tools/lint-caps.mjs over a made-up repo whose `eslint` answers two warnings for packages/web and
 * none elsewhere, notes when it starts and ends, and crashes when told to */

const TOOL = path.resolve(import.meta.dirname, '../tools/lint-caps.mjs');
const AREAS = ['packages/sdk', 'packages/web', 'tools', 'tests'];
const CAPS = Object.fromEntries(AREAS.map(area => [area, { errors: 0, warnings: 2 }]));

const ESLINT = `#!${process.execPath}
const fs = require('node:fs');
const area = process.argv.at(-1);
const note = what => fs.appendFileSync('ran.txt', what + ' ' + area + '\\n');
note('start');
if (process.env.CRASH === area) { console.log('[]'); console.error('no config'); process.exit(2); }
/* until another area has started, or long enough to know none will */
const until = performance.now() + Number(process.env.HOLD_MS ?? 0);
while (performance.now() < until && fs.readFileSync('ran.txt', 'utf8').split('start').length < 3);
note('end');
const over = process.env.ERRORS === area;
console.log(JSON.stringify([{ errorCount: over ? 1 : 0, warningCount: area === 'packages/web' ? 2 : 0 }]));
process.exit(over ? 1 : 0);
`;

let repo = '';
beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-lint-caps-'));
    for (const dir of [...AREAS, 'node_modules/.bin'])
        fs.mkdirSync(path.join(repo, dir), { recursive: true });
    fs.copyFileSync(TOOL, path.join(repo, 'tools/lint-caps.mjs'));
    fs.writeFileSync(path.join(repo, 'node_modules/.bin/eslint'), ESLINT, { mode: 0o755 });
    fs.writeFileSync(path.join(repo, 'lint-caps.json'), JSON.stringify(CAPS));
});
/* a worker the run killed may still be writing as the folder is removed (ENOTEMPTY, seen on CI five times on 2026-12-31): remove it again a few times */
afterEach(() => fs.rmSync(repo, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const lintCaps = (args: string[], env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [path.join(repo, 'tools/lint-caps.mjs'), ...args], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, ...env },
    });
    const ran = fs.existsSync(path.join(repo, 'ran.txt'))
        ? fs.readFileSync(path.join(repo, 'ran.txt'), 'utf8').trim().split('\n')
        : [];
    return { ...r, ran };
};

describe('yarn lint:caps', () => {
    it('lints one area at a time unless told otherwise', () => {
        const r = lintCaps([], { HOLD_MS: '50' });
        expect(r.status).toBe(0);
        expect(r.ran).toHaveLength(AREAS.length * 2);
        expect(r.ran.map(line => line.split(' ')[0])).toEqual(
            AREAS.flatMap(() => ['start', 'end']),
        );
    });

    it('--jobs 4 lints areas side by side, every one of them, and says the same in the same order', () => {
        const one = lintCaps([]);
        fs.rmSync(path.join(repo, 'ran.txt'));
        const four = lintCaps(['--jobs', '4'], { HOLD_MS: '20000' });
        expect(four.status).toBe(0);
        expect(four.stdout).toBe(one.stdout);
        expect(four.stdout).toMatch(/packages\/web +errors +0 +warnings +2 /);
        expect(four.ran.slice(0, 2).map(line => line.split(' ')[0])).toEqual(['start', 'start']);
        expect(four.ran.filter(line => line.startsWith('end')).sort()).toEqual(
            AREAS.map(area => `end ${area}`).sort(),
        );
    });

    it.each([['1'], ['4']])('--jobs %s fails on an area over its cap, whichever it is', jobs => {
        for (const area of AREAS) {
            const r = lintCaps(['--jobs', jobs], { ERRORS: area });
            expect(r.status).toBe(1);
            expect(r.stderr).toContain(`${area}: errors 1 > cap 0`);
        }
    });

    it.each([['1'], ['4']])("--jobs %s fails with ESLint's own words when it crashes", jobs => {
        const r = lintCaps(['--jobs', jobs], { CRASH: 'tests' });
        expect(r.status).not.toBe(0);
        expect(r.stderr).toContain('no config');
    });

    it.each(['0', 'x', '1.5'])('refuses --jobs %s', jobs => {
        const r = lintCaps(['--jobs', jobs]);
        expect(r.status).not.toBe(0);
        expect(r.ran).toEqual([]);
    });
});
