import fs from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { SDK_REACH_ENTRIES } from '../tools/sdk-reach-scope.mjs';
import { walk } from './walk-imports';

/*
 * What a plugin's bundle reaches in the sdk may not import `debug` or spread a call's arguments
 * (docs/specs/sdk-reach-lint.md). The rules run in ESLint; this file runs ESLint on a snippet at
 * a real sdk path, and checks the config's scope against the walk DEMO-20 uses.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const LINT_BUDGET_MS = 120_000; /* typed lint of one file, with room for a loaded machine */
const eslint = new ESLint({ cwd: ROOT });

/** The rule ids ESLint reports for `code` linted as if it were the file at `file`. */
async function lintIds(file: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
    return (result?.messages ?? []).map(m => m.ruleId ?? 'parse-error');
}

const PLAIN = 'packages/sdk/src/arrays.ts';
const REACHED_HOST = 'packages/sdk/src/host/wasm-core.ts';
const NODE_ONLY_HOST = 'packages/sdk/src/host/asset-sandbox.ts';
const lines = (...l: string[]) => l.join('\n');

describe('the sdk files a plugin reaches: lint', { timeout: LINT_BUDGET_MS }, () => {
    it.each([
        ['a default import', "import debug from 'debug';\nexport const log = debug;"],
        ['a named import', "import { debug } from 'debug';\nexport const log = debug;"],
        ['a type import', "import type { Debugger } from 'debug';\nexport type L = Debugger;"],
        ['a side-effect import', "import 'debug';"],
        ['a subpath import', "import debug from 'debug/src/browser';\nexport const l = debug;"],
        ['a subpath side-effect import', "import 'debug/src/node';"],
    ])('SDKREACH-01: refuses %s of debug', async (_, code) => {
        expect(await lintIds(PLAIN, code)).toContain('no-restricted-imports');
    });

    it.each([
        ['a require', "export const log = require('debug');"],
        ['a require of a subpath', "export const log = require('debug/src/browser');"],
        ['a dynamic import', "export const log = () => import('debug');"],
        ['a dynamic import of a subpath', "export const log = () => import('debug/src/node');"],
    ])('SDKREACH-04: refuses %s of debug', async (_, code) => {
        expect(await lintIds(PLAIN, code)).toContain('gameslate/no-debug-module');
    });

    it('SDKREACH-04: leaves another module, a lookalike name and a host file no plugin reaches alone', async () => {
        const other = lines(
            "export const a = () => import('debugger');",
            "export const b = require('zod');",
            "export const c = () => import('./debug');",
        );
        expect(await lintIds(PLAIN, other)).not.toContain('gameslate/no-debug-module');
        expect(await lintIds(NODE_ONLY_HOST, "export const l = require('debug');")).not.toContain(
            'gameslate/no-debug-module',
        );
    });

    it('SDKREACH-01: refuses it in a host file the extraction core reaches', async () => {
        expect(
            await lintIds(REACHED_HOST, "import debug from 'debug';\nexport const l = debug;"),
        ).toContain('no-restricted-imports');
    });

    it('SDKREACH-01: leaves a host file no plugin entry reaches alone, and another package', async () => {
        const code = "import debug from 'debug';\nexport const l = debug;";
        expect(await lintIds(NODE_ONLY_HOST, code)).not.toContain('no-restricted-imports');
        expect(await lintIds('packages/daemon/src/config/paths.ts', code)).not.toContain(
            'no-restricted-imports',
        );
    });

    it.each([
        ['a call', 'export const m = (xs: number[]) => Math.min(...xs);'],
        ['a method call', 'export const p = (a: number[], b: number[]) => a.push(...b);'],
        ['a constructor', 'export const d = (p: number[]) => new Date(...p);'],
        ['.apply with a list', 'export const m = (xs: number[]) => Math.max.apply(null, xs);'],
    ])('SDKREACH-02: refuses %s with an unbounded argument count', async (_, code) => {
        expect(await lintIds(PLAIN, code)).toContain('gameslate/no-spread-call');
    });

    it('SDKREACH-02: accepts what the build accepts: a marked statement, an array spread, a rest', async () => {
        const marked = lines(
            '/* spread-ok: an [x, y] pair */',
            'export const m = (xy: [number, number]) => Math.min(...xy);',
        );
        const fine = lines(
            'export const a = (xs: number[]) => [...xs, 1];',
            'export const r = (...xs: number[]) => xs.length;',
        );
        expect(await lintIds(PLAIN, marked)).not.toContain('gameslate/no-spread-call');
        expect(await lintIds(PLAIN, fine)).not.toContain('gameslate/no-spread-call');
    });

    it('SDKREACH-02: reports a marker without a reason, as the build does', async () => {
        const code = lines(
            '/* spread-ok: */',
            'export const m = (xy: [number, number]) => Math.min(...xy);',
        );
        expect(await lintIds(PLAIN, code)).toContain('gameslate/no-spread-call');
    });

    it('SDKREACH-02: holds neither the host side, which runs in Node, nor the tests', async () => {
        const code = 'export const m = (xs: number[]) => Math.min(...xs);';
        expect(await lintIds(NODE_ONLY_HOST, code)).not.toContain('gameslate/no-spread-call');
        expect(await lintIds('packages/sdk/src/arrays.test.ts', code)).not.toContain(
            'gameslate/no-spread-call',
        );
    });
});

/** The rules ESLint resolves for a file: `{ debug, spread }`. */
async function scopeOf(file: string): Promise<{ debug: boolean; spread: boolean }> {
    const config = (await eslint.calculateConfigForFile(path.join(ROOT, file))) as {
        rules?: Record<string, unknown[] | undefined>;
    };
    const on = (id: string) => {
        const level = config.rules?.[id]?.[0];
        return level === 'error' || level === 2;
    };
    const imports = config.rules?.['no-restricted-imports'] as
        [unknown, { paths?: { name: string }[] }?] | undefined;
    return {
        debug:
            on('no-restricted-imports') &&
            (imports?.[1]?.paths ?? []).some(p => p.name === 'debug'),
        spread: on('gameslate/no-spread-call'),
    };
}

const sdkFiles = (dir: string): string[] =>
    fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(entry => {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return sdkFiles(rel);
        return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [rel] : [];
    });

describe('the import walk', () => {
    it('SDKREACH-06: lives in a module that registers no tests, and no test file imports another', () => {
        const helper = fs.readFileSync(path.join(ROOT, 'tests/walk-imports.ts'), 'utf8');
        expect(helper).not.toMatch(/from\s+['"]vitest['"]/);
        for (const file of ['tests/sdk-reach-lint.test.ts', 'tests/node-free.test.ts']) {
            const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
            expect(text, file).toContain("from './walk-imports'");
            expect(text, file).not.toMatch(/from\s+['"]\.\/[\w-]+\.test['"]/);
        }
    });
});

describe('the lint scope and the files the entries reach', { timeout: LINT_BUDGET_MS }, () => {
    const reached = [...new Set(SDK_REACH_ENTRIES.flatMap(e => walk(e).files))]
        .filter(f => !/\.test\.ts$/.test(f))
        .sort();

    it('SDKREACH-03: the walk reaches the entries and the extraction core', () => {
        expect(reached).toContain('packages/sdk/src/index.ts');
        expect(reached).toContain('packages/sdk/src/host/wasm-core.ts');
        expect(reached.length).toBeGreaterThan(80);
    });

    it('SDKREACH-03: every file an entry reaches is under the debug rule', async () => {
        const missed: string[] = [];
        for (const file of reached) if (!(await scopeOf(file)).debug) missed.push(file);
        expect(missed).toEqual([]);
    });

    it('SDKREACH-03: the spread rule holds exactly the files the build ships: all but host/ and testing/', async () => {
        const shipped = sdkFiles('packages/sdk/src').filter(
            f => !/^packages\/sdk\/src\/(host|testing)\//.test(f),
        );
        const wrong: string[] = [];
        for (const file of sdkFiles('packages/sdk/src')) {
            const expected = shipped.includes(file);
            if ((await scopeOf(file)).spread !== expected) wrong.push(file);
        }
        expect(wrong).toEqual([]);
        /* a reached file outside host/ and testing/ is shipped, so it is held */
        expect(reached.filter(f => !/\/(host|testing)\//.test(f) && !shipped.includes(f))).toEqual(
            [],
        );
    });

    it('SDKREACH-03: a file no entry reaches is not under the debug rule, so the scope is no wider than the walk', async () => {
        const wider: string[] = [];
        for (const file of sdkFiles('packages/sdk/src/host'))
            if (!reached.includes(file) && (await scopeOf(file)).debug) wider.push(file);
        expect(wider).toEqual([]);
    });
});
