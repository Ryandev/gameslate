/*
 * Loads the repository's own TypeScript into a tool: its imports are written for the build
 * (`./x.js` for `x.ts`), which Node can't follow, so it is bundled in memory first. By esbuild's
 * program rather than its module, which refuses to load where a test has a browser's globals.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const ESBUILD = createRequire(import.meta.url).resolve('esbuild/bin/esbuild');

/** The module that `source` is: TypeScript as if written at the repository's root. */
export function loadTs(source) {
    const code = execFileSync(
        ESBUILD,
        ['--bundle', '--platform=node', '--format=esm', '--loader=ts', '--log-level=error'],
        { cwd: ROOT, input: source, maxBuffer: 64 * 1024 * 1024 },
    );
    return import(`data:text/javascript;base64,${code.toString('base64')}`);
}
