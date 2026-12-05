import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
    resolve: {
        alias: {
            '@gameslate/sdk/host': path.resolve(__dirname, 'packages/sdk/src/host/index.ts'),
            '@gameslate/sdk/plugin': path.resolve(__dirname, 'packages/sdk/src/plugin/index.ts'),
            '@gameslate/sdk': path.resolve(__dirname, 'packages/sdk/src/index.ts'),
            '@gameslate/sources': path.resolve(__dirname, 'packages/sources/src/index.ts'),
            '@gameslate/games': path.resolve(__dirname, 'games/index.ts'),
            '@gameslate/daemon': path.resolve(__dirname, 'packages/daemon/src/index.ts'),
        },
    },
    test: {
        include: [
            'tests/**/*.test.ts',
            'packages/*/src/**/*.test.{ts,tsx}',
            'games/**/*.test.{ts,tsx}',
        ],
        /* node by default; component tests (.tsx) need a DOM */
        environment: 'node',
        environmentMatchGlobs: [['**/*.test.tsx', 'jsdom']],
        coverage: {
            provider: 'v8',
            include: ['packages/*/src/**', 'games/**'],
            exclude: ['**/*.test.*', '**/fixtures/**', '**/dist-types/**'],
            reporter: ['text-summary', 'lcov'],
        },
    },
});
