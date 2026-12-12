import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Plugin code runs in the core's QuickJS sandbox, which has no TextDecoder or TextEncoder: decode
 * by hand. Vitest runs on Node, which has both, so only a real job shows the mistake. Why: on
 * 2026-12-10 gameslate-shipofharkinian's icons passed every test and failed their first sandboxed
 * run on `new TextDecoder()`. Decode UTF-8 by hand (the build skill, "No TextDecoder"), and run a
 * real job before a release: `gameslate extract-assets`.
 *
 * It follows the imports out of the entry points the bundles are built from (live.ts, assets.ts),
 * so a test helper outside *.test.ts (a synthetic ROM, say) may use TextEncoder: it never ships.
 * Why: a scan of every plugin file flagged gameslate-n64's helpers (2026-12-10).
 */
const PLUGIN = import.meta.dirname;
/* assets.ts is optional */
const ENTRY_POINTS = ['live.ts', 'assets.ts'].filter(f => fs.existsSync(path.join(PLUGIN, f)));
const NODE_ONLY = /\bnew Text(De|En)coder\b/;
/* comments may name them (a file says what it stands in for) */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
/* static, dynamic and re-exports, either quote, with or without an extension: with
 * allowImportingTsExtensions on, `./x.ts` imports as well as `./x.js` */
const RELATIVE_IMPORT = /(?:from|import)\s*\(?\s*(['"])(\.{1,2}\/[^'"]+)\1/g;

/** The file a relative specifier names, as the bundler resolves it; throws on none. */
export function resolveImport(
    from: string,
    spec: string,
    exists: (file: string) => boolean,
): string {
    const base = path.normalize(path.join(path.dirname(from), spec));
    const stem = base.replace(/\.(js|ts|mjs)$/, '');
    const candidates = base.endsWith('.mjs')
        ? [base]
        : [`${stem}.ts`, `${stem}.tsx`, path.join(base, 'index.ts')];
    const found = candidates.find(exists);
    /* a file the scan can't find is a file it can't check: fail rather than skip it */
    if (found === undefined)
        throw new Error(`${from} imports '${spec}', which resolves to no file`);
    return found;
}

/** Every plugin file the entry points reach through relative imports. */
export function shippedFiles(
    entries: readonly string[],
    read: (file: string) => string,
    exists: (file: string) => boolean,
): string[] {
    const seen = new Set<string>();
    const queue = [...entries];
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
        if (seen.has(file)) continue;
        seen.add(file);
        for (const [, , spec] of read(file).matchAll(RELATIVE_IMPORT)) {
            if (spec) queue.push(resolveImport(file, spec, exists));
        }
    }
    return [...seen].sort();
}

describe('plugin code the sandbox runs', () => {
    it('follows relative imports, static and dynamic, from the entry points', () => {
        const files: Record<string, string> = {
            'live.ts': [
                "import { a } from './x/a.js';",
                'const b = await import("./b.ts");',
                "export { c } from './c';",
                "import './side.mjs';",
                "import { d } from './dir';",
            ].join('\n'),
            'x/a.ts': "import type { T } from '../t.js';",
            'b.ts': '',
            'c.ts': '',
            'side.mjs': '',
            'dir/index.ts': '',
            't.ts': '',
            'unused.ts': '',
        };
        expect(
            shippedFiles(
                ['live.ts'],
                f => files[f] ?? '',
                f => f in files,
            ),
        ).toEqual(['b.ts', 'c.ts', 'dir/index.ts', 'live.ts', 'side.mjs', 't.ts', 'x/a.ts']);
    });

    it('refuses an import it cannot resolve, rather than skip the file', () => {
        const files: Record<string, string> = { 'live.ts': "import { a } from './missing.js';" };
        expect(() =>
            shippedFiles(
                ['live.ts'],
                f => files[f] ?? '',
                f => f in files,
            ),
        ).toThrow("live.ts imports './missing.js', which resolves to no file");
    });

    it('uses no TextDecoder or TextEncoder', () => {
        const files = shippedFiles(
            ENTRY_POINTS,
            f => fs.readFileSync(path.join(PLUGIN, f), 'utf8'),
            f => fs.existsSync(path.join(PLUGIN, f)),
        );
        expect(files).toContain('live.ts');
        const offenders = files.filter(f =>
            NODE_ONLY.test(code(fs.readFileSync(path.join(PLUGIN, f), 'utf8'))),
        );
        expect(offenders).toEqual([]);
    });
});
