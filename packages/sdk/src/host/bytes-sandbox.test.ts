import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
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

describe("runInSandbox's budget", () => {
    /* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): a budget kept by Date.now
     * interrupted a guest that had run for a moment. Here the wall clock moves 10 s a reading
     * and the monotonic one a millisecond. */
    it('is kept on a clock the wall clock stepping does not move', async () => {
        const code = 'let n = 0; for (let i = 0; i < 20000; i++) n += i; globalThis.result = n;';
        let wall = Date.now();
        let monotonic = 0;
        const steps = vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        const ticks = vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic);
        try {
            expect(await runInSandbox(code, SRC, 5_000)).toBe(199_990_000);
        } finally {
            steps.mockRestore();
            ticks.mockRestore();
        }
    }, 30_000);
});
