import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { originalOf } from './mutation-originals.js';

const COPY = '/home/user/gameslate/.stryker-tmp/sandbox-a1';
const SOURCE = 'packages/daemon/src/cli/cli.ts';
const ORIGINAL = `/home/user/gameslate/${SOURCE}`;

describe('a test that reads a source as text, in a mutation run', () => {
    it("MUTATION-11: reads our file, not Stryker's rewritten copy, however it is named", () => {
        expect(originalOf(`${COPY}/${SOURCE}`, COPY)).toBe(ORIGINAL);
        expect(originalOf(SOURCE, COPY)).toBe(ORIGINAL);
        expect(originalOf(pathToFileURL(`${COPY}/${SOURCE}`), COPY)).toBe(ORIGINAL);
    });

    it('MUTATION-11: leaves every other read alone', () => {
        for (const file of [`${COPY}/packages/web/src/styles.css`, '/tmp/packages/a/src/b.ts', 3]) {
            expect(originalOf(file, COPY)).toBe(file);
        }
        /* outside a mutation run the file is the original already */
        expect(originalOf(SOURCE, '/home/user/gameslate')).toBe(SOURCE);
    });

    it('MUTATION-11: is set up for the mutation run and only there', () => {
        const read = (file: string) =>
            fs.readFileSync(path.join(import.meta.dirname, '..', file), 'utf8');
        const setup = 'tests/mutation-originals-setup.ts';
        expect(read('vitest.mutation.config.ts')).toContain(`setupFiles: ['${setup}']`);
        expect(read('vitest.config.ts')).not.toContain(setup);
    });
});
