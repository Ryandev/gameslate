import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCOPES } from '../tools/mutation-scopes.mjs';

/* What made a night's score fall with no test weaker (docs/specs/mutation.md, #1601). */
const ROOT = path.resolve(import.meta.dirname, '..');

/* the test files that load modules anew inside a test, each with why it may */
const LOADS_ANEW: Record<string, string> = {
    'packages/daemon/src/attach/path-refused.test.ts': 'two small modules',
    'packages/daemon/src/cli/unread-run.test.ts':
        'three small modules, each test a game of its own',
};

function filesThatLoadAnew(root: string): string[] {
    return Object.values(SCOPES).flatMap(dir =>
        fs
            .readdirSync(path.join(root, dir, 'src'), { recursive: true, encoding: 'utf8' })
            .map(file => path.posix.join(dir, 'src', file.replaceAll(path.sep, '/')))
            .filter(file => /\.tsx?$/.test(file))
            .filter(file =>
                fs.readFileSync(path.join(root, file), 'utf8').includes('vi.resetModules('),
            ),
    );
}

describe('a test that loads modules anew (vi.resetModules)', () => {
    it('MUTATION-14: is only in the files named here, never one that loads the whole wrapper or server', () => {
        expect(filesThatLoadAnew(ROOT).sort()).toEqual(Object.keys(LOADS_ANEW).sort());
    });

    it('MUTATION-14: is found in a file nobody committed yet, in every mutated package', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-loads-anew-'));
        try {
            const files = Object.values(SCOPES).map(dir => `${dir}/src/deep/a.test.ts`);
            for (const file of files) {
                fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
                fs.writeFileSync(path.join(root, file), 'vi.resetModules();\n');
            }
            expect(filesThatLoadAnew(root)).toEqual(files);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });
});
