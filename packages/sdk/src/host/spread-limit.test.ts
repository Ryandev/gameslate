import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPlugin } from '../../build/build-plugin.mjs';
import { findUnboundedCalls, spreadProblems } from '../../build/spread-limit.mjs';

/* The build refuses calls the sandbox would refuse past 65535 arguments (build/spread-limit.mjs). */
const ROOT = path.resolve(__dirname, '../../../..');
const alias = {
    '@gameslate/sdk/plugin': path.join(ROOT, 'packages/sdk/src/plugin/index.ts'),
    '@gameslate/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
};

const LIMIT = 'the sandbox refuses a call of more than 65535 arguments';
const lines = (...l: string[]) => l.join('\n');
/* each problem's `<file>:<line>: <rule>` without the advice after the rule */
const sites = (text: string) => spreadProblems('t.ts', text).map(p => p.split(`: ${LIMIT}`)[0]);

describe('spreadProblems', () => {
    it.each([
        ['a call', 'Math.min(...xs);', ['t.ts:1: a spread argument']],
        [
            'a method call after other arguments',
            'out.push(1, ...more);',
            ['t.ts:1: a spread argument'],
        ],
        ['a constructor', 'new Date(...parts);', ['t.ts:1: a spread argument']],
        ['String.fromCharCode', 'String.fromCharCode(...bytes);', ['t.ts:1: a spread argument']],
        [
            '.apply with a list',
            'Math.max.apply(null, xs);',
            ['t.ts:1: .apply with an argument list'],
        ],
        [
            '.apply with a spread literal',
            'f.apply(null, [...xs]);',
            ['t.ts:1: .apply with an argument list'],
        ],
        ['Reflect.apply', 'Reflect.apply(Math.max, null, xs);', ['t.ts:1: Reflect.apply']],
        ['Reflect.construct', 'Reflect.construct(Date, parts);', ['t.ts:1: Reflect.construct']],
        ["['apply']", "f['apply'](t, xs);", ['t.ts:1: .apply with an argument list']],
        [
            'Function.prototype.apply.call',
            'Function.prototype.apply.call(f, t, xs);',
            ['t.ts:1: .apply.call with an argument list'],
        ],
        ['a parenthesised Reflect', '(Reflect).apply(f, t, xs);', ['t.ts:1: Reflect.apply']],
        ['a parenthesised .apply', '(f.apply)(t, xs);', ['t.ts:1: .apply with an argument list']],
        [
            'a spread on a later line of the call',
            lines('f(', '  a,', '  ...xs,', ');'),
            ['t.ts:3: a spread argument'],
        ],
    ])('refuses %s', (_, text, expected) => {
        expect(sites(text)).toEqual(expected);
    });

    it.each([
        ['an array spread', 'const b = [...xs, ...ys];'],
        ['an object spread', 'const c = { ...o, k: 1 };'],
        ['a rest parameter', 'function f(...args: number[]) { return args; }'],
        ['a destructuring rest', 'const [a, ...rest] = xs;'],
        ['.apply with an array literal', 'f.apply(null, [a, b]);'],
        ['.apply with only a this', 'f.apply(null);'],
        ['Reflect.apply with an array literal', 'Reflect.apply(f, null, [a, b]);'],
        ['Reflect.construct with an array literal', 'Reflect.construct(Date, [y, m]);'],
        ['.call on something else', 'f.call(t, xs);'],
        ['a plain call', 'f(xs);'],
        ['the marker form in a string', "f(xs, '/* spread-ok: no */');"],
    ])('ignores %s', (_, text) => {
        expect(spreadProblems('t.ts', text)).toEqual([]);
    });

    it.each([
        ['an expression statement', lines('/* spread-ok: an [x, y] pair */', 'Math.min(...xy);')],
        [
            'a declaration, the spread on a later line',
            lines('/* spread-ok: an [x, y] pair */', 'const m = Math.min(', '    ...xy,', ');'),
        ],
        [
            'a nested statement',
            lines('if (a) {', '    /* spread-ok: an [x, y] pair */', '    f(...xy);', '}'),
        ],
        ['a loop on one line', lines('/* spread-ok: a pair */', 'for (const p of ps) take(...p);')],
        ['an .apply', lines('/* spread-ok: three corners */', 'f.apply(null, corners);')],
        [
            'a Reflect.apply',
            lines('/* spread-ok: three corners */', 'Reflect.apply(f, null, corners);'),
        ],
        ['without the colon', lines('/* spread-ok three corners */', 'g(...corners);')],
        [
            'a one-line function',
            lines('/* spread-ok: a pair */', 'function low(p) { return Math.min(...p); }'),
        ],
        ['a class', lines('/* spread-ok: a pair */', 'class Low { low = Math.min(...p); }')],
        [
            'a class property',
            lines('class Low {', '    /* spread-ok: a pair */', '    low = Math.min(...p);', '}'),
        ],
        ['an export default', lines('/* spread-ok: a pair */', 'export default Math.min(...p);')],
        [
            'an arrow on one line',
            lines('/* spread-ok: a pair */', 'const lows = ps.map(p => Math.min(...p));'),
        ],
        [
            'under another comment',
            lines('/** the lowest */', '/* spread-ok: a pair */', 'g(...pair);'),
        ],
        [
            'in plain JavaScript, two sites one marker',
            lines('/* spread-ok: two */', 'g(...pair, ...pair);'),
        ],
    ])('accepts a spread-ok marker above %s', (_, text) => {
        expect(spreadProblems('t.js', text)).toEqual([]);
    });

    it('covers calls on the first line of the marked statement and of one enclosing it there, and only those', () => {
        const text = lines(
            '/* spread-ok: three corners */',
            'const low = Math.min(...ys);',
            'const high = Math.max(...ys);',
            '/* spread-ok: the loop header only */',
            'for (let i = Math.min(...xs); i < 3; i++)',
            '    f(...zs);',
            '/* spread-ok: the map, not the arrow body */',
            'const lows = ps.map(p =>',
            '    Math.min(...p.all));',
            '/* spread-ok: a one-line arrow */',
            'const highs = ps.map(p => Math.max(...p));',
        );
        expect(sites(text)).toEqual([
            't.ts:3: a spread argument',
            't.ts:6: a spread argument',
            't.ts:7: a spread-ok marker that marks no spread, .apply or Reflect call: it goes on the line directly above the statement',
            't.ts:9: a spread argument',
        ]);
    });

    it.each([
        ['a blank line', lines('/* spread-ok: a pair */', '', 'g(...pair);'), 3],
        [
            'another comment',
            lines('/* spread-ok: a pair */', '/** the lowest */', 'g(...pair);'),
            3,
        ],
        ['being on its line', '/* spread-ok: a pair */ g(...pair);', 1],
    ])('refuses a marker set apart from its statement by %s', (_, text, spreadLine) => {
        expect(new Set(sites(text))).toEqual(
            new Set([
                `t.ts:1: a spread-ok marker that marks no spread, .apply or Reflect call: it goes on the line directly above the statement`,
                `t.ts:${spreadLine}: a spread argument`,
            ]),
        );
    });

    it('reports one missing reason for a marked statement with two spreads', () => {
        expect(spreadProblems('t.ts', lines('/* spread-ok: */', 'g(...a, ...b);'))).toEqual([
            't.ts:1: a spread-ok marker needs a reason: /* spread-ok: <why it stays small> */',
        ]);
    });

    it.each([
        ['TSX', 'a.tsx', 'const e = <div>{f(...xs)}</div>;', ['a.tsx:1: a spread argument']],
        ['JSX', 'a.jsx', 'const e = <div>{f(...xs)}</div>;', ['a.jsx:1: a spread argument']],
        [
            'TS generics in a .mts',
            'a.mts',
            'const m = id<number[]>(...xs);',
            ['a.mts:1: a spread argument'],
        ],
    ])('reads %s by its extension', (_, file, text, expected) => {
        expect(spreadProblems(file, text).map(p => p.split(`: ${LIMIT}`)[0])).toEqual(expected);
    });

    it('throws, naming the file and line, on code it cannot parse', () => {
        expect(() => spreadProblems('t.ts', lines('f(xs);', 'const = g(...xs);'))).toThrow(
            /^t\.ts:2: the spread check can't parse it: /,
        );
        /* JSX in a .ts file is a misparse, not an empty result */
        expect(() => spreadProblems('t.ts', 'const e = <div>{f(...xs)}</div>;')).toThrow(
            /^t\.ts:1: the spread check can't parse it/,
        );
    });

    it('refuses a file it cannot read as a script', () => {
        expect(() => spreadProblems('notes.txt', 'f(...xs);')).toThrow(
            'notes.txt: not a script the spread check can read',
        );
    });

    it.each([
        ['after the statement', 'Math.min(...xy); /* spread-ok: an [x, y] pair */'],
        ['inside the call', 'Math.min(/* spread-ok: an [x, y] pair */ ...xy);'],
    ])('refuses a marker %s, and leaves the spread unmarked', (_, text) => {
        expect(sites(text)).toEqual([
            't.ts:1: a spread argument',
            't.ts:1: a spread-ok marker that marks no spread, .apply or Reflect call: it goes on the line directly above the statement',
        ]);
    });

    it.each([
        ['empty', '/* spread-ok: */'],
        ['blank', '/* spread-ok:    */'],
        ['missing', '/*spread-ok*/'],
    ])('refuses a marker whose reason is %s', (_, marker) => {
        expect(spreadProblems('t.ts', lines(marker, 'Math.min(...xy);'))).toEqual([
            't.ts:1: a spread-ok marker needs a reason: /* spread-ok: <why it stays small> */',
        ]);
    });

    it('refuses a marker that marks nothing', () => {
        expect(spreadProblems('t.ts', lines('/* spread-ok: was a pair */', 'f(xs);'))).toEqual([
            't.ts:1: a spread-ok marker that marks no spread, .apply or Reflect call: it goes on the line directly above the statement',
        ]);
    });

    it('does not take a line comment as a marker', () => {
        expect(sites(lines('// spread-ok: a pair', 'Math.min(...xy);'))).toEqual([
            't.ts:2: a spread argument',
        ]);
    });

    it('says what to do instead', () => {
        expect(spreadProblems('t.ts', 'Math.min(...xs);')).toEqual([
            "t.ts:1: a spread argument: the sandbox refuses a call of more than 65535 arguments: fold or append by loop (extent, append from '@gameslate/sdk'), or mark a statement whose spread stays small with /* spread-ok: <why> */ on the line directly above",
        ]);
    });
});

/* The sdk's guest code reaches every plugin's bundle from node_modules, which the build doesn't
 * read, so it is held to the rule here. The host side runs in Node, not the sandbox. */
describe("the sdk's own code", () => {
    const SRC = path.join(ROOT, 'packages/sdk/src');
    const shipped = (dir: string): string[] =>
        fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory())
                return ['host', 'testing'].includes(entry.name) ? [] : shipped(file);
            return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [file] : [];
        });

    it('passes the check', () => {
        const files = shipped(SRC);
        expect(files.map(f => path.relative(SRC, f))).toEqual(
            expect.arrayContaining(['index.ts', 'arrays.ts', 'plugin/wasm.ts']),
        );
        expect(
            files.flatMap(f => spreadProblems(path.relative(SRC, f), fs.readFileSync(f, 'utf8'))),
        ).toEqual([]);
    });
});

describe('findUnboundedCalls', () => {
    it("reads the plugin's own code, not its dependencies or data", () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-spread-'));
        const write = (file: string, text: string) => {
            fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
            fs.writeFileSync(path.join(root, file), text);
            return path.join(root, file);
        };
        const modules = [
            write('plugin/own.js', 'f(...xs);'),
            write('node_modules/dep/index.js', 'g(...xs);'),
            /* a text file bundled with esbuild's text loader */
            write('plugin/notes.txt', 'f(...xs);'),
        ];
        expect(findUnboundedCalls(modules, root)).toMatch(
            new RegExp(
                `^plugin code calls with an unbounded argument count:\n  plugin/own\\.js:1: a spread argument: [^\n]*$`,
            ),
        );
    });
});

/* Each case bundles a small plugin with esbuild: about a second alone, past vitest's 5 s default
 * in a loaded full check (2026-12-08). The budget isn't what these test (testing.md, "Time under load"). */
const BUILD_BUDGET_MS = 30_000;

describe('gameslate-plugin build', { timeout: BUILD_BUDGET_MS }, () => {
    const LIVE = lines(
        "import { span } from './span';",
        'export default { id: `demo-${span([1, 2])}`, packs: [], sources: [] };',
    );
    const ASSETS = lines(
        "import { fold } from './fold';",
        'export default { id: `demo-${fold([3])}`, extractors: new Map() };',
    );

    /* a tiny plugin: live.ts and assets.ts, each importing one helper module */
    async function build(
        span: string,
        fold = 'export const fold = (xs: number[]) => xs.length;',
        more: Record<string, string> = {},
    ) {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-spread-'));
        const src = path.join(root, 'plugin');
        fs.mkdirSync(src);
        fs.writeFileSync(
            path.join(src, 'manifest.json'),
            JSON.stringify({ id: 'demo', version: '0.1.0' }),
        );
        fs.writeFileSync(path.join(src, 'live.ts'), LIVE);
        fs.writeFileSync(path.join(src, 'span.ts'), span);
        fs.writeFileSync(path.join(src, 'assets.ts'), ASSETS);
        fs.writeFileSync(path.join(src, 'fold.ts'), fold);
        for (const [file, text] of Object.entries(more))
            fs.writeFileSync(path.join(src, file), text);
        return buildPlugin({
            srcDir: src,
            outDir: path.join(root, 'dist'),
            testedWith: ['2.3.0'],
            alias,
        });
    }

    it('refuses a spread argument in a module live.ts imports, naming its file and line', async () => {
        await expect(
            build(
                lines('/* the widest */', 'export const span = (xs: number[]) => Math.max(...xs);'),
            ),
        ).rejects.toThrow(`plugin/span.ts:2: a spread argument: ${LIMIT}`);
    });

    it('refuses an .apply in a module assets.ts imports', async () => {
        await expect(
            build(
                'export const span = (xs: number[]) => xs.length;',
                'export const fold = (xs: number[]) => Math.max.apply(null, xs);',
            ),
        ).rejects.toThrow(`plugin/fold.ts:1: .apply with an argument list: ${LIMIT}`);
    });

    it('builds a marked spread', async () => {
        await expect(
            build(
                lines(
                    '/* spread-ok: the tests pass a pair */',
                    'export const span = (xs: number[]) => Math.max(...xs);',
                ),
            ),
        ).resolves.toMatchObject({ id: 'demo' });
    });

    it('refuses a marker without a reason', async () => {
        await expect(
            build(
                lines('/* spread-ok: */', 'export const span = (xs: number[]) => Math.max(...xs);'),
            ),
        ).rejects.toThrow('plugin/span.ts:1: a spread-ok marker needs a reason');
    });

    it('ignores a module the bundle leaves out', async () => {
        await expect(
            build(
                'export const span = (xs: number[]) => xs.length;',
                "export { widest } from './widest';\nexport const fold = (xs: number[]) => xs.length;",
                {
                    'widest.ts': 'export const widest = (xs: number[]) => Math.max(...xs);',
                },
            ),
        ).resolves.toMatchObject({ id: 'demo' });
    });
});
