import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileIdentity, runKey } from './stamps.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-stamps-'));

describe('fileIdentity', () => {
    it('hashes a small input, and knows a big one by size and modification time', () => {
        const dir = tmp();
        const file = path.join(dir, 'a.o2r');
        fs.writeFileSync(file, 'abcdef');
        expect(fileIdentity(file)).toMatch(/^[0-9a-f]{64}$/);
        const big = fileIdentity(file, 4);
        expect(big).toMatch(/^size 6, modified /);
        fs.utimesSync(file, new Date(0), new Date(1_000_000));
        expect(fileIdentity(file, 4)).not.toBe(big);
    });
});

describe('runKey', () => {
    it('names inputs relative to the picked folder, so a mods/ file is not its namesake', () => {
        const dir = tmp();
        fs.mkdirSync(path.join(dir, 'mods'));
        fs.writeFileSync(path.join(dir, 'x.o2r'), 'one');
        fs.writeFileSync(path.join(dir, 'mods/x.o2r'), 'two');
        const run = { coreVersion: 'v', code: 'c', gameId: 'g', pick: 'folder', inputRoot: dir };
        const top = runKey({ ...run, inputs: [path.join(dir, 'x.o2r')] });
        const mod = runKey({ ...run, inputs: [path.join(dir, 'mods/x.o2r')] });
        fs.writeFileSync(path.join(dir, 'mods/x.o2r'), 'one');
        expect(runKey({ ...run, inputs: [path.join(dir, 'mods/x.o2r')] })).not.toBe(top);
        expect(mod).not.toBe(top);
    });

    /* the module is the plugin's code too: a new build of it rebuilds every asset */
    it("changes with the plugin's WebAssembly", () => {
        const run = { coreVersion: 'v', code: 'c', gameId: 'g', pick: 'files', inputs: [] };
        const wasm = (byte: number) => [{ file: 'm.wasm', bytes: Uint8Array.of(0, 97, 115, byte) }];
        expect(runKey({ ...run, wasm: wasm(1) })).not.toBe(runKey({ ...run, wasm: wasm(2) }));
        expect(runKey({ ...run, wasm: wasm(1) })).not.toBe(runKey(run));
    });
});
