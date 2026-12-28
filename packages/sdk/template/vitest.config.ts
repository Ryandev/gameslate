import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        /* room for a loaded machine or a slow CI runner, not a budget (testing.md, "Time under
         * load"): vitest's 5 s default failed an ordinary test on GitHub; a test of a time budget
         * injects its clock */
        testTimeout: 30_000,
        /* its own default is 10 s: a setup that searches a memory image ran past it (core #248) */
        hookTimeout: 30_000,
    },
});
