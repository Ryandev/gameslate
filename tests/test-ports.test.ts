import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Test files run in parallel, so two that draw a daemon's port from overlapping ranges can take
 * the same one, and one fails with EADDRINUSE. Why: on 2026-12-10 last-session.test.ts
 * (17300-17699) collided with server-access.test.ts (17310-18809) and killed a commit's check.
 * Each file kept its own range until 2026-12-10; now every test daemon takes port 0 and reads the
 * port it was given (`daemon.port`), and no file draws one: other processes on the machine (another
 * agent's checks) could hold a drawn port too.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const DRAW = /\b(\d{4,5}) \+ Math\.floor\(Math\.random\(\) \* (\d+)\)/g;

interface Range {
    file: string;
    from: number;
    to: number;
}

/** Every `<base> + Math.floor(Math.random() * <span>)` port draw in a test file. */
export function portRanges(files: ReadonlyMap<string, string>): Range[] {
    const out: Range[] = [];
    for (const [file, text] of files)
        for (const m of text.matchAll(DRAW)) {
            const from = Number(m[1]);
            out.push({ file, from, to: from + Number(m[2]) - 1 });
        }
    return out;
}

/** Pairs of ranges from different files that share a port. */
export function overlaps(ranges: readonly Range[]): string[] {
    const out: string[] = [];
    for (const a of ranges)
        for (const b of ranges)
            if (a.file < b.file && a.from <= b.to && b.from <= a.to)
                out.push(`${a.file} ${a.from}-${a.to} overlaps ${b.file} ${b.from}-${b.to}`);
    return out;
}

/* tracked and new test files: a file is tracked only once it's committed (testing.md, "Policy
 * scans"), and a tracked one deleted on disk has nothing to read */
function testFiles(root: string): Map<string, string> {
    const names = execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '*.test.ts', '*.test.tsx'],
        { cwd: root, encoding: 'utf8' },
    )
        .split('\n')
        .filter(f => f !== '' && f !== 'tests/test-ports.test.ts')
        .filter(f => fs.existsSync(path.join(root, f)));
    return new Map(names.map(f => [f, fs.readFileSync(path.join(root, f), 'utf8')]));
}

describe('test port ranges', () => {
    it('finds draws and the overlaps between files', () => {
        const ranges = portRanges(
            new Map([
                ['a.test.ts', 'const port = 17300 + Math.floor(Math.random() * 400);'],
                ['b.test.ts', 'port: 17310 + Math.floor(Math.random() * 1500),'],
                ['c.test.ts', 'const port = 20000 + Math.floor(Math.random() * 100);'],
            ]),
        );
        expect(ranges).toHaveLength(3);
        expect(overlaps(ranges)).toEqual(['a.test.ts 17300-17699 overlaps b.test.ts 17310-18809']);
    });

    it('reads the new test files git does not ignore, as well as the tracked ones', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-test-ports-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir });
            const draw = 'const port = 20000 + Math.floor(Math.random() * 100);\n';
            for (const name of ['tracked.test.ts', 'new.test.ts', 'ignored.test.ts'])
                fs.writeFileSync(path.join(dir, name), draw);
            fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.test.ts\n');
            execFileSync('git', ['add', 'tracked.test.ts'], { cwd: dir });
            expect([...testFiles(dir).keys()].sort()).toEqual(['new.test.ts', 'tracked.test.ts']);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    /* since 2026-12-10 every test daemon takes port 0 and reads the one it got (`daemon.port`) */
    it('draws no random port in any test file', () => {
        expect(portRanges(testFiles(ROOT)).map(r => `${r.file} ${r.from}-${r.to}`)).toEqual([]);
    });
});
