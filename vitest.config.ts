import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { coreVersion } from './tools/core-version.mjs';

export default defineConfig({
    /* the core's version, as the builds put it in (packages/web/vite.config.ts) */
    define: { __GAMESLATE_VERSION__: JSON.stringify(coreVersion()) },
    resolve: {
        alias: {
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
        include: ['tests/**/*.test.ts', 'packages/*/src/**/*.test.{ts,tsx}'],
        /* node by default; component tests (.tsx) need a DOM */
        environment: 'node',
        environmentMatchGlobs: [['**/*.test.tsx', 'jsdom']],
        setupFiles: ['packages/web/src/testing/jsdom-setup.ts'],
        coverage: {
            provider: 'v8',
            include: ['packages/*/src/**'],
            exclude: ['**/*.test.*', '**/fixtures/**', '**/dist-types/**'],
            reporter: ['text-summary', 'lcov'],
        },
    },
});
