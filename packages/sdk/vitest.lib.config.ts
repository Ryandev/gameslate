import fs from 'node:fs';
import path from 'node:path';
import { guard } from './src/guard.js';
import base from '../../vitest.config.ts';

/* The sdk's own tests run against the published build: each import a test makes of a source file of the sdk goes to
 * the same file of the built and marked lib/ (TEMPLATE-47). `yarn workspace @mabelguide/sdk test:lib` makes that lib in
 * a temp folder (scripts/test-lib.mjs) and sets:
 *   SDK_LIB     the built lib/ folder
 *   SDK_TURNED  a file this config appends each source file it turned to lib/ (src/lib-turned.test.ts reads it);
 *               `<SDK_TURNED>.by-test` gets the test file that made each turn (scripts/test-lib.mjs checks every test file is there) */
const sourceDir = path.resolve(import.meta.dirname, 'src');
const libDir = process.env.SDK_LIB;
const turnedFile = process.env.SDK_TURNED;
guard(
    libDir !== undefined && turnedFile !== undefined,
    () => 'set SDK_LIB and SDK_TURNED (yarn test:lib)',
);

const entryPoints = new Map([
    ['@mabelguide/sdk', path.join(sourceDir, 'index.ts')],
    ['@mabelguide/sdk/plugin', path.join(sourceDir, 'plugin', 'index.ts')],
    ['@mabelguide/sdk/host', path.join(sourceDir, 'host', 'index.ts')],
]);

/* a test file, or what a test uses to set up (src/testing/): these stay as source */
function isTestFile(file: string): boolean {
    return file.startsWith(sourceDir) && (file.endsWith('.test.ts') || file.includes('/testing/'));
}

const toLib = {
    name: 'sdk-to-lib',
    enforce: 'pre' as const,
    resolveId(id: string, importer?: string) {
        const from = importer?.split('?')[0];
        if (from === undefined || !isTestFile(from)) return undefined;
        const entry = entryPoints.get(id);
        const wanted = id.startsWith('.') ? path.resolve(path.dirname(from), id) : entry;
        if (wanted === undefined || !wanted.startsWith(sourceDir)) return undefined;
        const built = path.join(libDir, path.relative(sourceDir, wanted).replace(/\.ts$/, '.js'));
        /* what a test sets up with, or another test, stays source; any other file of the sdk must be in lib/ */
        if (isTestFile(wanted) || wanted.includes('/testing/')) return undefined;
        guard(
            fs.existsSync(built),
            () =>
                `${path.relative(libDir, built)} is not in lib/: ${path.relative(sourceDir, from)} would run on the source`,
        );
        fs.appendFileSync(turnedFile, `${path.relative(libDir, built)}\n`);
        fs.appendFileSync(`${turnedFile}.by-test`, `${path.relative(sourceDir, from)}\n`);
        return built;
    },
};

const { projects: _projects, ...test } = base.test ?? {};

export default {
    ...base,
    root: path.resolve(import.meta.dirname, '../..'),
    /* its own module cache, so vitest does not reuse what it made of the plain files */
    cacheDir: path.join(libDir, '..', 'vite-cache'),
    resolve: undefined,
    plugins: [toLib],
    test: {
        ...test,
        experimental: { fsModuleCache: false },
        include: ['packages/sdk/src/**/*.test.ts'],
        /* host/ runs a sandbox and the template (one watchdog per process, paths into src/); three more files compare
         * a module they import with the same one reached through the index, or walk a schema made in src/testing/:
         * each fails the same on an unmarked lib/, so it is the turning, not the marking */
        exclude: [
            '**/node_modules/**',
            'packages/sdk/src/host/**',
            'packages/sdk/src/map/goal-pins.test.ts',
            'packages/sdk/src/map/place-links.test.ts',
            'packages/sdk/src/game-support/full-list/full-list-contract.test.ts',
        ],
        environment: 'node',
        setupFiles: [],
    },
};
