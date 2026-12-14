import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readFileAt, readFileStart } from './file-start.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-file-start-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('readFileStart', () => {
    it('reads up to the length asked, and fewer from a shorter file', () => {
        const file = path.join(dir, 'short');
        fs.writeFileSync(file, Uint8Array.of(1, 2, 3));
        expect(readFileStart(file, 2)).toEqual(Uint8Array.of(1, 2));
        expect(readFileStart(file, 8)).toEqual(Uint8Array.of(1, 2, 3));
    });

    it('reads from an offset, and fewer bytes, or none, past the end', () => {
        const file = path.join(dir, 'offset');
        fs.writeFileSync(file, Uint8Array.of(1, 2, 3, 4, 5));
        expect(readFileAt(file, 3, 4)).toEqual(Uint8Array.of(4, 5));
        expect(readFileAt(file, 9, 2)).toEqual(new Uint8Array(0));
        expect(readFileAt(path.join(dir, 'gone'), 3, 2)).toBeNull();
    });

    it('takes what is not there, or is not a file, for no file', () => {
        expect(readFileStart(path.join(dir, 'gone'), 4)).toBeNull();
        expect(readFileStart(path.join(dir, 'gone', 'below'), 4)).toBeNull();
        expect(readFileStart(dir, 4)).toBeNull();
    });

    it("doesn't wait on a pipe", () => {
        const pipe = path.join(dir, 'pipe');
        execFileSync('mkfifo', [pipe]);
        expect(readFileStart(pipe, 4)).toBeNull();
    });

    /* root reads it anyway */
    it.skipIf(process.getuid?.() === 0)('throws what else goes wrong', () => {
        const locked = path.join(dir, 'locked');
        fs.writeFileSync(locked, 'x');
        fs.chmodSync(locked, 0);
        expect(() => readFileStart(locked, 4)).toThrow(/EACCES/);
    });
});
