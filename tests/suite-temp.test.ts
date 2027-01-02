import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { clearStaleSuiteFolders, removeRunFolder, SUITE_TEMP_MARK } from './suite-temp-setup.js';

/* REMOTE-43 to REMOTE-45 (docs/specs/remote-check.md): the run's one temporary folder (#1548) */

const ROOT = path.resolve(import.meta.dirname, '..');
const DAY_MS = 24 * 60 * 60 * 1000;

/* a `mkdtemp` whose first argument names a place outside os.tmpdir(): a quoted absolute path */
const FIXED_PLACE = /mkdtemp(?:Sync)?\(\s*(?:[^)'"`]*\+\s*)?['"`]\//g;

/** The `file:line` of every `mkdtemp` call in the files that names an absolute path of its own. */
export function fixedPlaceMkdtemps(files: ReadonlyMap<string, string>): string[] {
    const out: string[] = [];
    for (const [file, text] of files)
        for (const m of text.matchAll(FIXED_PLACE))
            out.push(`${file}:${text.slice(0, m.index).split('\n').length}`);
    return out;
}

function testFiles(root: string, env: NodeJS.ProcessEnv = process.env): Map<string, string> {
    const names = execFileSync(
        'git',
        ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '*.test.ts', '*.test.tsx'],
        { cwd: root, encoding: 'utf8', env },
    )
        .split('\0')
        .filter(f => f !== '' && f !== 'tests/suite-temp.test.ts')
        .filter(f => fs.existsSync(path.join(root, f)));
    return new Map(names.map(f => [f, fs.readFileSync(path.join(root, f), 'utf8')]));
}

/* a temporary repo's git calls drop the GIT_* a pre-commit hook sets (testing.md, "Policy scans") */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

describe("the run's temporary folder", () => {
    /* REMOTE-43: what every test's mkdtemp under os.tmpdir() lands in is the run's own folder */
    it('puts os.tmpdir() inside a folder carrying the suite mark, for the test and its children', () => {
        expect(SUITE_TEMP_MARK.test(path.basename(os.tmpdir()))).toBe(true);
        const child = execFileSync(
            process.execPath,
            ['-e', 'process.stdout.write(require("node:os").tmpdir())'],
            { encoding: 'utf8' },
        );
        expect(child).toBe(os.tmpdir());
        expect(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-probe-')).startsWith(os.tmpdir())).toBe(
            true,
        );
    });

    /* REMOTE-44 */
    it('clears only marked real folders older than a day', () => {
        const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-clear-'));
        const now = Date.now();
        const old = new Date(now - 2 * DAY_MS);
        const make = (name: string, when: Date): void => {
            const folder = path.join(parent, name);
            fs.mkdirSync(folder);
            fs.writeFileSync(path.join(folder, 'f'), 'x');
            fs.utimesSync(folder, when, when);
        };
        make('gs-suite-1-100', old);
        make('gs-suite-2-200', new Date(now - 1000));
        make('gs-suite-3-300-x', old);
        make('gs-init-abc', old);
        make('other', old);
        const outside = path.join(parent, 'outside');
        fs.mkdirSync(outside);
        fs.writeFileSync(path.join(outside, 'keep'), 'x');
        fs.symlinkSync(outside, path.join(parent, 'gs-suite-4-400'));
        fs.lutimesSync(path.join(parent, 'gs-suite-4-400'), old, old);

        expect(clearStaleSuiteFolders(parent, now)).toEqual(['gs-suite-1-100']);
        expect(fs.readdirSync(parent).sort()).toEqual([
            'gs-init-abc',
            'gs-suite-2-200',
            'gs-suite-3-300-x',
            'gs-suite-4-400',
            'other',
            'outside',
        ]);
        expect(fs.existsSync(path.join(outside, 'keep'))).toBe(true);
        fs.rmSync(parent, { recursive: true, force: true });
    });

    /* REMOTE-45 */
    it('finds a mkdtemp of a fixed place, and none made of os.tmpdir()', () => {
        const files = new Map([
            ['a.test.ts', "fs.mkdtempSync('/tmp/gs-x-');\n"],
            ['b.test.ts', 'const x = 1;\nfs.mkdtempSync(`/var/tmp/${id}-`);\n'],
            ['c.test.ts', "fs.mkdtempSync(path.join(os.tmpdir(), 'gs-x-'));\n"],
            ['d.test.ts', "mkdtemp(path.join(dir, 'proc-'))\n"],
        ]);
        expect(fixedPlaceMkdtemps(files)).toEqual(['a.test.ts:1', 'b.test.ts:2']);
    });

    it('reads the new test files git does not ignore, as well as the tracked ones', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-suite-scan-'));
        execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
        fs.writeFileSync(path.join(dir, 'tracked.test.ts'), 'x\n');
        fs.writeFileSync(path.join(dir, 'new.test.ts'), "mkdtempSync('/tmp/a-')\n");
        fs.writeFileSync(path.join(dir, 'ignored.test.ts'), 'x\n');
        fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.test.ts\n');
        execFileSync('git', ['add', 'tracked.test.ts'], { cwd: dir, env: outsideGit });
        expect(fixedPlaceMkdtemps(testFiles(dir, outsideGit))).toEqual(['new.test.ts:1']);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('REMOTE-44: a stale folder that cannot be removed, or that vanished since the listing, never stops the setup', () => {
        const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-suite-clear-'));
        const now = Date.now();
        const old = new Date(now - 2 * DAY_MS);
        for (const name of ['gs-suite-1-aa', 'gs-suite-2-bb', 'gs-suite-3-cc']) {
            fs.mkdirSync(path.join(parent, name));
            fs.utimesSync(path.join(parent, name), old, old);
        }
        const realRm = fs.rmSync.bind(fs);
        const realLstat = fs.lstatSync;
        const rm = vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
            if (String(target).endsWith('gs-suite-1-aa'))
                throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
            realRm(target, options);
        });
        const lstat = vi.spyOn(fs, 'lstatSync').mockImplementation(target => {
            if (String(target).endsWith('gs-suite-2-bb')) {
                realRm(target, { recursive: true, force: true });
                throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
            }
            return realLstat(target, { throwIfNoEntry: true });
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            expect(clearStaleSuiteFolders(parent, now)).toEqual(['gs-suite-3-cc']);
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('gs-suite-1-aa'));
        } finally {
            rm.mockRestore();
            lstat.mockRestore();
            warn.mockRestore();
            fs.rmSync(parent, { recursive: true, force: true });
        }
    });

    it('REMOTE-43: a folder Windows still holds open is retried, then left for the next run with a line, never a failed run', () => {
        const spy = vi.spyOn(fs, 'rmSync').mockImplementation(() => {
            throw Object.assign(new Error('EPERM: held open'), { code: 'EPERM' });
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            expect(() => removeRunFolder('/nowhere/gs-suite-1-2')).not.toThrow();
            expect(spy).toHaveBeenCalledWith(
                '/nowhere/gs-suite-1-2',
                expect.objectContaining({ maxRetries: 20 }),
            );
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('/nowhere/gs-suite-1-2'));
        } finally {
            spy.mockRestore();
            warn.mockRestore();
        }
    });

    it('finds no test file that makes a folder in a fixed place', () => {
        expect(fixedPlaceMkdtemps(testFiles(ROOT))).toEqual([]);
    });
});
