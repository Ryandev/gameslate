import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { coreVersion } from './tools/core-version.mjs';

export default defineConfig({
    /* the core's version, as the builds put it in (packages/web/vite.config.ts) */
    define: { __GAMESLATE_VERSION__: JSON.stringify(coreVersion()) },
    resolve: {
        alias: {
            '@gameslate/sdk/assets-core': path.resolve(
                __dirname,
                'packages/sdk/src/host/assets-core.ts',
            ),
            '@gameslate/sdk/host': path.resolve(__dirname, 'packages/sdk/src/host/index.ts'),
            '@gameslate/sdk/plugin': path.resolve(__dirname, 'packages/sdk/src/plugin/index.ts'),
            '@gameslate/sdk': path.resolve(__dirname, 'packages/sdk/src/index.ts'),
            /* the console subpaths before the aggregate: an alias also matches what follows it */
            '@gameslate/sources/consoles/n64': path.resolve(
                __dirname,
                'packages/sources/src/consoles/n64.ts',
            ),
            '@gameslate/sources/consoles/psx': path.resolve(
                __dirname,
                'packages/sources/src/consoles/psx.ts',
            ),
            '@gameslate/sources/consoles/ps3': path.resolve(
                __dirname,
                'packages/sources/src/consoles/ps3.ts',
            ),
            '@gameslate/sources/consoles/xbox360': path.resolve(
                __dirname,
                'packages/sources/src/consoles/xbox360.ts',
            ),
            '@gameslate/sources/consoles': path.resolve(
                __dirname,
                'packages/sources/src/consoles.ts',
            ),
            '@gameslate/sources': path.resolve(__dirname, 'packages/sources/src/index.ts'),
            '@gameslate/drive': path.resolve(__dirname, 'packages/drive/src/index.ts'),
            '@gameslate/daemon': path.resolve(__dirname, 'packages/daemon/src/index.ts'),
        },
    },
    test: {
        /* room for a loaded machine, not a budget (testing.md, "Time under load"): a test of a time
         * budget injects its clock and asserts on what the budget did */
        testTimeout: 30_000,
        /* its own default is 10 s: a setup that searches a memory image ran past it (#248) */
        hookTimeout: 30_000,
        setupFiles: ['tests/safe-kill-setup.ts', 'packages/web/src/testing/jsdom-setup.ts'],
        /* node by default; component tests (.tsx) need a DOM */
        projects: [
            {
                extends: true,
                test: {
                    name: 'node',
                    include: ['tests/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
                    environment: 'node',
                },
            },
            {
                extends: true,
                test: {
                    name: 'dom',
                    include: ['packages/*/src/**/*.test.tsx'],
                    environment: 'jsdom',
                },
            },
        ],
        coverage: {
            provider: 'v8',
            include: ['packages/*/src/**'],
            exclude: ['**/*.test.*', '**/fixtures/**', '**/dist-types/**'],
            reporter: ['text-summary', 'lcov'],
        },
    },
});
