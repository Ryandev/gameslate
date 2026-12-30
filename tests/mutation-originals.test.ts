import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCOPES } from '../tools/mutation-scopes.mjs';
import { originalOf } from './mutation-originals.js';

const COPY = '/home/user/gameslate/.stryker-tmp/sandbox-a1';
const SOURCE = 'packages/daemon/src/cli/cli.ts';
const ORIGINAL = `/home/user/gameslate/${SOURCE}`;

const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

/* The mutated packages' tests, tracked or new, that read a file in a way the setup doesn't put
 * right: `readFile(` in any form, and a source imported as text (`x.ts?raw`). */
function unmendedReads(root: string): string[] {
    const tests = Object.values(SCOPES).flatMap(dir => [`${dir}/*.test.ts`, `${dir}/*.test.tsx`]);
    const pattern = String.raw`\breadFile\(|\.tsx?\?raw`;
    const args = ['grep', '--untracked', '-lE', pattern, '--', ...tests];
    const r = spawnSync('git', args, { cwd: root, env: outsideGit, encoding: 'utf8' });
    if (r.status !== 0 && r.status !== 1) throw new Error(`git grep failed: ${r.stderr}`);
    return r.stdout.split('\n').filter(Boolean);
}

describe('a test that reads a source as text, in a mutation run', () => {
    it("MUTATION-11: reads our file, not Stryker's rewritten copy, however it is named", () => {
        expect(originalOf(`${COPY}/${SOURCE}`, COPY)).toBe(ORIGINAL);
        expect(originalOf(SOURCE, COPY)).toBe(ORIGINAL);
        expect(originalOf(pathToFileURL(`${COPY}/${SOURCE}`), COPY)).toBe(ORIGINAL);
    });

    it('MUTATION-11: leaves every other read alone', () => {
        for (const file of [`${COPY}/packages/web/src/styles.css`, '/tmp/packages/a/src/b.ts', 3]) {
            expect(originalOf(file, COPY)).toBe(file);
        }
        /* outside a mutation run the file is the original already */
        expect(originalOf(SOURCE, '/home/user/gameslate')).toBe(SOURCE);
    });

    it('MUTATION-11: is set up for the mutation run and only there', () => {
        const read = (file: string) =>
            fs.readFileSync(path.join(import.meta.dirname, '..', file), 'utf8');
        const setup = 'tests/mutation-originals-setup.ts';
        expect(read('vitest.mutation.config.ts')).toContain(`setupFiles: ['${setup}']`);
        expect(read('vitest.config.ts')).not.toContain(setup);
    });

    it('MUTATION-11: every test reads with readFileSync, the one read a mutation run mends', () => {
        expect(
            unmendedReads(path.join(import.meta.dirname, '..')),
            "read it with fs.readFileSync instead: a source read any other way is Stryker's rewritten copy in the nightly run, and stops it (MUTATION-11, docs/specs/mutation.md)",
        ).toEqual([]);
    });

    it('MUTATION-11: the check finds each other read, in a tracked file and a new one', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-unmended-'));
        const src = 'packages/web/src/map';
        fs.mkdirSync(path.join(dir, src), { recursive: true });
        const write = (name: string, text: string) =>
            fs.writeFileSync(path.join(dir, src, name), `${text}\n`);
        write('a.test.ts', "await readFile('packages/web/src/a.ts', 'utf8');");
        write('b.test.tsx', "import text from './b.tsx?raw';");
        write('c.test.ts', "fs.readFileSync('packages/web/src/c.ts', 'utf8');");
        write('d.ts', "await readFile('settings.json');");
        execFileSync('git', ['-C', dir, 'init', '-q'], { env: outsideGit });
        execFileSync('git', ['-C', dir, 'add', `${src}/a.test.ts`], { env: outsideGit });
        expect(unmendedReads(dir).sort()).toEqual([`${src}/a.test.ts`, `${src}/b.test.tsx`]);
        fs.rmSync(dir, { recursive: true, force: true });
    });
});
