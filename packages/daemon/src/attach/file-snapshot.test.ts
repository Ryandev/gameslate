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

    it('SETTINGS-284: a file that cannot be put back does not stop the others, and is named afterwards', () => {
        for (const name of ['a.json', 'b.json', 'c.json', 'd.json'])
            fs.writeFileSync(path.join(dir, name), `${name} before`);
        const putBack = snapshotFiles(dir, ['a.json', 'b.json', 'c.json', 'd.json']);
        fs.writeFileSync(path.join(dir, 'a.json'), 'changed');
        fs.writeFileSync(path.join(dir, 'c.json'), 'changed');
        /* a.json's temporary copy can't be made; d.json is unchanged and has the same trouble */
        fs.mkdirSync(path.join(dir, 'a.json.tmp'));
        fs.mkdirSync(path.join(dir, 'd.json.tmp'));
        expect(putBack).toThrow(/could not be put back: a\.json$/);
        expect(fs.readFileSync(path.join(dir, 'c.json'), 'utf8')).toBe('c.json before');
        expect(fs.readFileSync(path.join(dir, 'a.json'), 'utf8')).toBe('changed');
    });

    it('SETTINGS-284: a file whose bytes are unchanged is not written again', () => {
        fs.writeFileSync(path.join(dir, 'a.json'), 'one');
        const putBack = snapshotFiles(dir, ['a.json']);
        fs.mkdirSync(path.join(dir, 'a.json.tmp'));
        expect(putBack).not.toThrow();
    });

    it('refuses to start over a file it cannot read, rather than putting nothing back', () => {
        fs.mkdirSync(path.join(dir, 'a.json'));
        expect(() => snapshotFiles(dir, ['a.json'])).toThrow();
    });
});
