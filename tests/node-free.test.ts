import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * The asset extraction's core is imported by the browser demo's Worker (docs/specs/demo-page.md,
 * DEMO-20), so no file reachable from its entry may import a Node module, or a package that isn't
 * on the list below: one slipped-in `node:fs` would make the page fail to build or, worse, build
 * and fail when first used. The walk follows every relative import from the entry.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const ENTRY = 'packages/sdk/src/host/assets-core.ts';
/* the only packages the core may use: neither touches Node */
const ALLOWED_PACKAGES = new Set(['quickjs-emscripten-core', 'zod']);
const NODE = new Set([...builtinModules, ...builtinModules.map(m => `node:${m}`)]);

const IMPORT =
    /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every file reachable from `entry` by relative imports, and every bare specifier they name. */
export function walk(entry: string): { files: string[]; packages: string[] } {
    const files = new Set<string>();
    const packages = new Set<string>();
    const visit = (file: string): void => {
        if (files.has(file)) return;
        files.add(file);
        const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
        for (const m of text.matchAll(IMPORT)) {
            const spec = m[1] ?? m[2] ?? '';
            if (spec.startsWith('.')) {
                const target = path.posix
                    .join(path.posix.dirname(file), spec)
                    .replace(/\.js$/, '.ts');
                visit(target);
            } else packages.add(spec);
        }
    };
    visit(entry);
    return { files: [...files].sort(), packages: [...packages].sort() };
}

describe('the node-free extraction core', () => {
    it('DEMO-20: nothing reachable from its entry imports a Node module or an unlisted package', () => {
        const { files, packages } = walk(ENTRY);
        expect(files.length).toBeGreaterThan(8);
        const bad = packages.filter(p => NODE.has(p) || !ALLOWED_PACKAGES.has(p));
        expect(bad).toEqual([]);
    });

    it('DEMO-20: the walk does see a Node import when a file has one', () => {
        /* the Node half of the sandbox is not reachable from the core, but is from its own entry */
        const { packages } = walk('packages/sdk/src/host/asset-sandbox.ts');
        expect(packages).toContain('node:fs');
    });
});
