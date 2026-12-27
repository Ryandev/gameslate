import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { snapshotFiles } from './file-snapshot.js';

let dir: string;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-snapshot-'));
});
afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
});

describe('snapshotFiles (SETTINGS-284)', () => {
    it('puts a changed file, a deleted file and a new file back as they were', () => {
        fs.writeFileSync(path.join(dir, 'a.json'), 'one');
        fs.writeFileSync(path.join(dir, 'b.json'), 'two');
        const putBack = snapshotFiles(dir, ['a.json', 'b.json', 'c.json']);
        fs.writeFileSync(path.join(dir, 'a.json'), 'changed');
        fs.rmSync(path.join(dir, 'b.json'));
        fs.writeFileSync(path.join(dir, 'c.json'), 'new');
        putBack();
        expect(fs.readFileSync(path.join(dir, 'a.json'), 'utf8')).toBe('one');
        expect(fs.readFileSync(path.join(dir, 'b.json'), 'utf8')).toBe('two');
        expect(fs.existsSync(path.join(dir, 'c.json'))).toBe(false);
    });

    it('refuses to start over a file it cannot read, rather than putting nothing back', () => {
        fs.mkdirSync(path.join(dir, 'a.json'));
        expect(() => snapshotFiles(dir, ['a.json'])).toThrow();
    });
});
