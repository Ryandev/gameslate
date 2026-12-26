import fs from 'node:fs';
import { builtinModules } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { walk } from './walk-imports';

/*
 * The asset extraction's core is imported by the browser demo's Worker (docs/specs/demo-page.md,
 * DEMO-20), so no file reachable from its entry may import a Node module, or a package that isn't
 * on the list below: one slipped-in `node:fs` would make the page fail to build or, worse, build
 * and fail when first used. The walk follows every relative import from the entry.
 */

const ENTRY = 'packages/sdk/src/host/assets-core.ts';
/* the only packages the core may use: neither touches Node */
const ALLOWED_PACKAGES = new Set(['quickjs-emscripten-core', 'zod']);
const NODE = new Set([...builtinModules, ...builtinModules.map(m => `node:${m}`)]);

describe('the node-free extraction core', () => {
    it('DEMO-20: nothing reachable from its entry imports a Node module or an unlisted package', () => {
        const { files, packages } = walk(ENTRY);
        expect(files.length).toBeGreaterThan(8);
        /* the live-code sandbox is part of the core too */
        expect(files).toContain('packages/sdk/src/host/live-sandbox-core.ts');
        const bad = packages.filter(p => NODE.has(p) || !ALLOWED_PACKAGES.has(p));
        expect(bad).toEqual([]);
    });

    it('DEMO-20: the walk does see a Node import when a file has one', () => {
        /* the Node half of the sandbox is not reachable from the core, but is from its own entry */
        const { packages } = walk('packages/sdk/src/host/asset-sandbox.ts');
        expect(packages).toContain('node:fs');
    });

    it('DEMO-20: the walk finds a side-effect import, in the entry and in a file it reaches', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-walk-'));
        try {
            fs.writeFileSync(path.join(dir, 'a.ts'), 'import \'./b.js\';\nimport "node:fs";\n');
            fs.writeFileSync(path.join(dir, 'b.ts'), "export const x = 1;\nimport 'node:vm';\n");
            const { files, packages } = walk('a.ts', dir);
            expect(files).toEqual(['a.ts', 'b.ts']);
            expect(packages).toEqual(['node:fs', 'node:vm']);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('DEMO-20: the walk finds a require, a dynamic import and a subpath of a package', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-walk-'));
        try {
            fs.writeFileSync(
                path.join(dir, 'a.ts'),
                "export const a = require('node:fs');\nexport const b = require(`node:vm`);\nexport const c = () => import('debug/src/browser');\n",
            );
            const { packages } = walk('a.ts', dir);
            expect(packages).toEqual(['debug/src/browser', 'node:fs', 'node:vm']);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    /* a one-file tree for the walk, removed after `check` */
    const walkText = (text: string): { files: string[]; packages: string[] } => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-walk-'));
        try {
            fs.writeFileSync(path.join(dir, 'a.ts'), text);
            return walk('a.ts', dir);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };

    it('DEMO-20: the walk finds a dynamic import written with backticks', () => {
        const { packages } = walkText('export const c = () => import(`node:vm`);\n');
        expect(packages).toEqual(['node:vm']);
    });

    it('DEMO-20: a backtick require with a template hole is skipped, not read as a path', () => {
        /* a hole is not a literal specifier: reading it as './${name}' made readFileSync throw */
        const { files, packages } = walkText(
            'export const a = (name: string) => require(`./${name}`);\nexport const b = require(`node:fs`);\n',
        );
        expect(files).toEqual(['a.ts']);
        expect(packages).toEqual(['node:fs']);
    });

    it('DEMO-20: a backtick import with a template hole adds no package', () => {
        const { packages } = walkText(
            'export const a = (p: string) => import(`${p}`);\nexport const b = () => import(`pre-${1}`);\n',
        );
        expect(packages).toEqual([]);
    });

    it('DEMO-20: a method named require or import, or a longer name ending in one, is not an import', () => {
        const { packages } = walkText(
            "obj.require('x');\nreimport('y');\nfoo.import(\"z\");\n$require('w');\nexport const k = require('node:fs');\n",
        );
        expect(packages).toEqual(['node:fs']);
    });
});
