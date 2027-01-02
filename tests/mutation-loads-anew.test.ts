import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SCOPES } from '../tools/mutation-scopes.mjs';

/* What made a night's score fall with no test weaker (docs/specs/mutation.md, #1601). */
const ROOT = path.resolve(import.meta.dirname, '..');

/* the test files that load modules inside a test, each with why it may */
const LOADS_INSIDE: Record<string, string> = {
    'packages/daemon/src/attach/path-refused.test.ts':
        'what the journal is told once is kept from the load on, so each such test needs process-match or process-walk anew; what they bring in (never-read, unreadable-programs, game-code) had 39 survivors on 2027-01-02',
    'packages/daemon/src/cli/unread-run.test.ts':
        'a process starts one game, so each test needs unread-run and start-game anew; 12 survivors on 2027-01-02',
    'packages/sdk/src/host/empty-lib.test.ts':
        'a script of scripts/, which no mutation run changes',
};

const TELL =
    'import it at the top of the test file instead. Loaded inside a test, anew or for the first time, all that runs as the module loads counts in the mutation score with this test as its only judge. A test that must load it anew goes in LOADS_INSIDE with why, or, for the whole wrapper or server, in a file of its own (MUTATION-14, docs/specs/mutation.md)';

/** Whether a test file calls `import()` inside a function, or `vi.resetModules()` anywhere. */
function loadsInside(text: string): boolean {
    if (!/\bimport\s*\(|resetModules/.test(text)) return false;
    const look = (node: ts.Node, isInside: boolean): boolean => {
        if (ts.isCallExpression(node)) {
            if (isInside && node.expression.kind === ts.SyntaxKind.ImportKeyword) return true;
            if (/\.resetModules$/.test(node.expression.getText())) return true;
        }
        const below = isInside || ts.isFunctionLike(node);
        return ts.forEachChild(node, child => look(child, below) || undefined) ?? false;
    };
    return look(
        ts.createSourceFile('a.test.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
        false,
    );
}

function filesThatLoadInside(root: string): string[] {
    return Object.values(SCOPES).flatMap(dir =>
        fs
            .readdirSync(path.join(root, dir, 'src'), { recursive: true, encoding: 'utf8' })
            .map(file => path.posix.join(dir, 'src', file.replaceAll(path.sep, '/')))
            .filter(file => /\.test\.tsx?$|\/testing\/.*\.tsx?$/.test(file))
            .filter(file => loadsInside(fs.readFileSync(path.join(root, file), 'utf8'))),
    );
}

describe('a test that loads modules inside itself (vi.resetModules, or a plain import())', () => {
    it('MUTATION-14: is only in the files named here, never one that loads the whole wrapper or server', () => {
        expect(filesThatLoadInside(ROOT).sort(), TELL).toEqual(Object.keys(LOADS_INSIDE).sort());
    });

    it.each([
        ['modules loaded anew', "it('a', () => { vi.resetModules(); });", true],
        ['a plain import', "it('a', async () => { await import('./server.js'); });", true],
        ['one in a helper', "const fresh = async () => import('./server.js');", true],
        ['one at the top, after the mocks', "const { a } = await import('./a.js');", false],
        ['an import type', "it('a', () => { let a: import('./a.js').A; });", false],
        ['the words in a string', "it('a', () => run('import(\"fs\")'));", false],
    ])('MUTATION-14: %s: told apart', (_what, text, isLoaded) => {
        expect(loadsInside(text)).toBe(isLoaded);
    });

    it('MUTATION-14: is found in a file nobody committed yet, in every mutated package', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-loads-anew-'));
        try {
            const files = Object.values(SCOPES).map(dir => `${dir}/src/deep/a.test.ts`);
            for (const file of files) {
                fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
                fs.writeFileSync(path.join(root, file), 'vi.resetModules();\n');
            }
            expect(filesThatLoadInside(root)).toEqual(files);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });
});
