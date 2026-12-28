import fs from 'node:fs';
import path from 'node:path';

/*
 * The import walk of DEMO-20, shared by tests/node-free.test.ts and tests/sdk-reach-lint.test.ts:
 * it lives apart from both so that importing it registers no test blocks.
 */

export const ROOT = path.resolve(import.meta.dirname, '..');

/* `import x from 'm'`, `export * from 'm'`, `import('m')`, `require('m')` (quotes or backticks), and
 * the side-effect form `import 'm'` (the sandbox installs Node's watchdog with exactly that kind of
 * line). A backtick specifier with a template hole is no literal, so it is skipped rather than read
 * as a path; the lookbehind keeps `obj.require('x')` and `reimport('x')` from matching. */
const IMPORT =
    /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]|(?<![\w.$])(?:import|require)\(\s*(?:['"]([^'"]+)['"]|`([^`${}]+)`)\s*\)|(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g;

/** What `text` imports: every literal specifier, relative or bare. */
export const specifiersOf = (text: string): string[] =>
    [...text.matchAll(IMPORT)].map(m => m[1] ?? m[2] ?? m[3] ?? m[4] ?? '');

/** Every file reachable from `entry` by relative imports, and every bare specifier they name. */
export function walk(entry: string, root: string = ROOT): { files: string[]; packages: string[] } {
    const files = new Set<string>();
    const packages = new Set<string>();
    const visit = (file: string): void => {
        if (files.has(file)) return;
        files.add(file);
        const text = fs.readFileSync(path.join(root, file), 'utf8');
        for (const spec of specifiersOf(text)) {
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
