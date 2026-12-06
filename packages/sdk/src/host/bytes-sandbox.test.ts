import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { shouldInterruptAfterDeadline } from 'quickjs-emscripten-core';
import { describe, expect, it } from 'vitest';
import { loadQuickJs } from './quickjs-guest.js';

/* Bytes#toString as plugins run it, in QuickJS: a string built a byte at a time with `+=` is
 * quadratic there (a 1 MB string took 147 s) while Node is linear, so only the sandbox shows it. */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUDGET_MS = 10_000;
const TEXT_BYTES = 4_000_000;

async function guestCode(): Promise<string> {
    const out = await build({
        stdin: {
            contents: `import { Bytes } from './bytes.ts';
const data = new Uint8Array(${TEXT_BYTES}).map((_, i) => 0x20 + (i % 0x60) + (i % 2) * 0x80);
const latin1 = new Bytes(data).toString('latin1');
const ascii = new Bytes(data).toString('ascii', 1, ${TEXT_BYTES} - 1);
globalThis.result = [latin1.length, latin1.charCodeAt(${TEXT_BYTES} - 1), ascii.length, ascii.charCodeAt(0)];`,
            resolveDir: path.join(HERE, '..'),
            loader: 'ts',
        },
        bundle: true,
        format: 'iife',
        platform: 'neutral',
        write: false,
    });
    const [file] = out.outputFiles;
    if (!file) throw new Error('esbuild wrote no bundle');
    return file.text;
}

describe('Bytes#toString in the sandbox', () => {
    it(`decodes ${TEXT_BYTES} bytes within ${BUDGET_MS} ms`, async () => {
        const quickJs = await loadQuickJs();
        const runtime = quickJs.newRuntime();
        runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + BUDGET_MS));
        const vm = runtime.newContext();
        try {
            vm.unwrapResult(vm.evalCode(await guestCode())).dispose();
            const result = vm.getProp(vm.global, 'result');
            const last = TEXT_BYTES - 1;
            const lastByte = 0x20 + (last % 0x60) + (last % 2) * 0x80;
            expect(vm.dump(result)).toEqual([TEXT_BYTES, lastByte, TEXT_BYTES - 2, 0x20 + 1]);
            result.dispose();
        } finally {
            vm.dispose();
            runtime.dispose();
        }
    }, 60_000);
});
