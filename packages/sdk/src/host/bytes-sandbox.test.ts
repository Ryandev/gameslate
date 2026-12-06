import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runInSandbox } from '../../build/build-plugin.mjs';

/* Bytes#toString as plugins run it, in QuickJS: a string built a byte at a time with `+=` is
 * quadratic there (a 1 MB string took 147 s) while Node is linear, so only the sandbox shows it. */

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUDGET_MS = 10_000;
const TEXT_BYTES = 4_000_000;

describe('Bytes#toString in the sandbox', () => {
    it(`decodes ${TEXT_BYTES} bytes within ${BUDGET_MS} ms`, async () => {
        const code = `import { Bytes } from './bytes.ts';
const data = new Uint8Array(${TEXT_BYTES}).map((_, i) => 0x20 + (i % 0x60) + (i % 2) * 0x80);
const latin1 = new Bytes(data).toString('latin1');
const ascii = new Bytes(data).toString('ascii', 1, ${TEXT_BYTES} - 1);
globalThis.result = [latin1.length, latin1.charCodeAt(${TEXT_BYTES} - 1), ascii.length, ascii.charCodeAt(0)];`;
        const last = TEXT_BYTES - 1;
        const lastByte = 0x20 + (last % 0x60) + (last % 2) * 0x80;
        expect(await runInSandbox(code, SRC, BUDGET_MS)).toEqual([
            TEXT_BYTES,
            lastByte,
            TEXT_BYTES - 2,
            0x20 + 1,
        ]);
    }, 60_000);

    it('fails a guest that runs past its budget', async () => {
        await expect(runInSandbox('for (;;) {}', SRC, 200)).rejects.toThrow(/interrupted/);
    });
});
