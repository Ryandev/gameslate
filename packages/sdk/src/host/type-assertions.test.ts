import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildPlugin } from '../../build/build-plugin.mjs';
import { findTypeAssertions, typeAssertionProblems } from '../../build/type-assertions.mjs';

/* The build refuses type assertions in plugin code, as the core's ESLint does (build/type-assertions.mjs). */
const ROOT = path.resolve(__dirname, '../../../..');
const alias = {
    '@gameslate/sdk/plugin': path.join(ROOT, 'packages/sdk/src/plugin/index.ts'),
    '@gameslate/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
};

const ADVICE = 'plugin code takes no type assertions (only `as const`)';
/* each problem's `<file>:<line>: <form>` without the advice */
const sites = (text: string, file = 't.ts') =>
    typeAssertionProblems(file, text).map(p => p.split(`: ${ADVICE}`)[0]);

describe('typeAssertionProblems', () => {
    it.each([
        ['as X', 'const n = v as number;', ['t.ts:1: as number']],
        ['<X>y', 'const n = <number>v;', ['t.ts:1: <number>']],
        [
            'as unknown as X, both',
            'const n = v as unknown as Foo;',
            ['t.ts:1: as Foo', 't.ts:1: as unknown'],
        ],
        ['an as on a later line', 'f(\n    a,\n    b as Foo,\n);', ['t.ts:3: as Foo']],
        ['an as inside as const', 'const xs = [a as Foo] as const;', ['t.ts:1: as Foo']],
    ])('refuses %s', (_, text, expected) => {
        expect(sites(text)).toEqual(expected);
    });

    it.each([
        ['as const', "const xs = ['a', 'b'] as const;"],
        ['<const>', "const xs = <const>['a', 'b'];"],
        ['satisfies', 'const o = { a: 1 } satisfies Record<string, number>;'],
        ['a type annotation', 'const n: number = 1;'],
        ['an import alias', "import { a as b } from './a';"],
        ['as in a string', "const s = 'v as number';"],
        ['a generic arrow', 'const id = <T,>(x: T) => x;'],
    ])('allows %s', (_, text) => {
        expect(typeAssertionProblems('t.ts', text)).toEqual([]);
    });

    it('reads a .tsx file as TSX', () => {
        expect(sites('const e = <div>{v as Foo}</div>;', 't.tsx')).toEqual(['t.tsx:1: as Foo']);
    });

    it('throws on a file it cannot parse', () => {
        expect(() => typeAssertionProblems('t.ts', 'const = ;')).toThrow(
            "t.ts:1: the type-assertion check can't parse it",
        );
    });
});

/* each test's scratch folders, removed after it */
const scratch: string[] = [];
const tempDir = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-as-'));
    scratch.push(dir);
    return dir;
};
afterEach(() => {
    for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('findTypeAssertions', () => {
    it("reads the plugin's own code, not tests, declarations, dependencies or data", () => {
        const root = tempDir();
        const write = (file: string, text: string) => {
            fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
            fs.writeFileSync(path.join(root, file), text);
            return path.join(root, file);
        };
        const AS = 'export const n = v as number;';
        const modules = [
            write('plugin/own.ts', AS),
            write('plugin/own.mts', AS),
            write('plugin/own.test.ts', AS),
            write('plugin/own.spec.ts', AS),
            write('plugin/types.d.ts', `declare const m: number;\n${AS}`),
            write('plugin/types.d.mts', `declare const m: number;\n${AS}`),
            write('node_modules/dep/index.ts', AS),
            write('plugin/notes.txt', AS),
        ];
        expect(findTypeAssertions(modules, root)).toMatch(
            new RegExp(
                `^plugin code holds type assertions:\n  plugin/own\\.ts:1: as number: [^\n]*\n  plugin/own\\.mts:1: as number: [^\n]*$`,
            ),
        );
    });

    it('finds nothing in code without them', () => {
        const root = tempDir();
        const file = path.join(root, 'own.ts');
        fs.writeFileSync(file, 'const xs = [1] as const;');
        expect(findTypeAssertions([file], root)).toBeUndefined();
    });
});

/* Each test runs a whole plugin build (esbuild, then the checks): about a second alone, past
 * vitest's 5 s default under a loaded full check (5.2 s and 6.8 s, 2026-12-14). Not a budget. */
const BUILD_TEST_TIMEOUT_MS = 30_000;

describe('gameslate-plugin build', { timeout: BUILD_TEST_TIMEOUT_MS }, () => {
    async function build(helper: string) {
        const root = tempDir();
        const src = path.join(root, 'plugin');
        fs.mkdirSync(src);
        fs.writeFileSync(
            path.join(src, 'manifest.json'),
            JSON.stringify({ id: 'demo', version: '0.1.0' }),
        );
        fs.writeFileSync(
            path.join(src, 'live.ts'),
            "import { size } from './size';\nexport default { id: `demo-${size(2)}`, packs: [], sources: [] };",
        );
        fs.writeFileSync(path.join(src, 'size.ts'), helper);
        return buildPlugin({
            srcDir: src,
            outDir: path.join(root, 'dist'),
            testedWith: ['2.3.0'],
            alias,
        });
    }

    it('refuses an as in a module live.ts imports, naming its file and line', async () => {
        await expect(
            build('/* the size */\nexport const size = (v: unknown) => v as number;'),
        ).rejects.toThrow(`plugin/size.ts:2: as number: ${ADVICE}`);
    });

    it('lists a spread and an as from one build', async () => {
        const built = build(
            'export const size = (v: unknown) => v as number;\nexport const low = (xs: number[]) => Math.min(...xs);',
        );
        await expect(built).rejects.toThrow(
            /^plugin code calls with an unbounded argument count:\n {2}plugin\/size\.ts:2: a spread argument: [^\n]*\nplugin code holds type assertions:\n {2}plugin\/size\.ts:1: as number: [^\n]*$/,
        );
    });

    it('builds as const', async () => {
        await expect(
            build('const SIZES = [1, 2] as const;\nexport const size = (i: 0 | 1) => SIZES[i];'),
        ).resolves.toMatchObject({ id: 'demo' });
    });
});
