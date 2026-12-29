import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { fileSha1 } from './file-sha1.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-file-sha1-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('fileSha1', () => {
    it('is the sha1 of the whole file, however it is cut into chunks', async () => {
        const file = path.join(dir, 'abc');
        fs.writeFileSync(file, 'abc');
        const known = 'a9993e364706816aba3e25717850c26c9cd0d89d';
        expect(await fileSha1(file)).toBe(known);
        expect(await fileSha1(file, undefined, 2)).toBe(known);
    });

    /* a game folder can hold a pipe named like a game: opening one waits for a writer for ever */
    it('SETTINGS-49: refuses what is no regular file, a pipe without waiting on it', async () => {
        const pipe = path.join(dir, 'pipe');
        execFileSync('mkfifo', [pipe]);
        await expect(fileSha1(pipe)).rejects.toThrow(`${pipe} couldn't be hashed: it isn't a file`);
        await expect(fileSha1(dir)).rejects.toThrow("it isn't a file");
        await expect(fileSha1(path.join(dir, 'gone'))).rejects.toThrow('ENOENT');
    });
});
