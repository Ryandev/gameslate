import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type * as Sources from '@mabelguide/sources';
import { describe, expect, it, vi } from 'vitest';
import { ImageHashes } from '../pack/image-hashes.js';
import { FakeOpener } from '../testing/fake-opener.js';
import { runLaunchWrapper, WrapperProblems } from './launch-wrapper.js';

/* the Linux code path on every machine, as in launch-wrapper.test.ts */
vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return { ...actual, currentOs: () => actual.osFor('linux') };
});

/* A file of its own, for a process starts one game, and a file has the modules to itself. Loading them anew in
 * the test that needs it (`vi.resetModules`) made that one test the only judge of every mutant in the code that
 * runs as the wrapper is loaded, and the nightly mutation run red (MUTATION-14, #1601). */

describe('a game that cannot be started, by the whole wrapper (FIRSTRUN-24)', () => {
    it('FIRSTRUN-24: a command that does not exist ends the run with 127 and a sentence, not a crash', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsrun-'));
        const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const code = await runLaunchWrapper(
                ['mabel-no-such-command'],
                { kind: 'unix-socket', path: path.join(dir, 's') },
                {
                    plugins: [],
                    providers: new Map(),
                    hashes: new ImageHashes({ file: null, log: () => {} }),
                    problems: new WrapperProblems(),
                    opener: new FakeOpener(),
                    gate: { refused: () => false, titleOf: id => id },
                },
            );
            expect(code).toBe(127);
            expect(said).toHaveBeenCalledWith(
                "mabel run: Couldn't find mabel-no-such-command. If it's in this folder, type ./mabel-no-such-command",
            );
        } finally {
            said.mockRestore();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
