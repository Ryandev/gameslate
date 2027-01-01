import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { takeRequest } from './linux-requests.js';

/* docs/specs/linux-install.md, LINUXINSTALL-66 */

let dir = '';
let requests = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-linux-requests-'));
    requests = path.join(dir, 'mabel');
    fs.mkdirSync(requests);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const leave = (name: string) => fs.writeFileSync(path.join(requests, name), '');

it('LINUXINSTALL-66: takes either request away and says which; both are a tap; nothing else is one', () => {
    expect(takeRequest(requests)).toBeNull();
    leave('update-when-idle');
    expect(takeRequest(requests)).toBe('idle');
    leave('update-now');
    expect(takeRequest(requests)).toBe('now');
    leave('update-now');
    leave('update-when-idle');
    leave('mabel.sock');
    leave('update-something');
    expect(takeRequest(requests)).toBe('now');
    expect(fs.readdirSync(requests).sort()).toEqual(['mabel.sock', 'update-something']);
    expect(takeRequest(requests)).toBeNull();
    /* Mabel stopped meanwhile, and its folder went with it */
    fs.rmSync(requests, { recursive: true });
    expect(takeRequest(requests)).toBeNull();
});

it('LINUXINSTALL-66: one that isn’t a file is taken away without being opened or followed', () => {
    const elsewhere = path.join(dir, 'elsewhere');
    fs.mkdirSync(elsewhere);
    fs.writeFileSync(path.join(elsewhere, 'kept'), 'kept');
    fs.symlinkSync(elsewhere, path.join(requests, 'update-now'));
    expect(takeRequest(requests)).toBe('now');
    fs.symlinkSync(path.join(dir, 'nowhere'), path.join(requests, 'update-now'));
    expect(takeRequest(requests)).toBe('now');
    fs.mkdirSync(path.join(requests, 'update-when-idle'));
    expect(takeRequest(requests)).toBe('idle');
    expect(fs.readdirSync(requests)).toEqual([]);
    expect(fs.readFileSync(path.join(elsewhere, 'kept'), 'utf8')).toBe('kept');
});

it('LINUXINSTALL-66: a folder with something in it stops the run, and nothing in it is touched', () => {
    const inside = path.join(requests, 'update-now/inside');
    fs.mkdirSync(path.dirname(inside));
    fs.writeFileSync(inside, 'x');
    leave('update-when-idle');
    expect(() => takeRequest(requests)).toThrow('ENOTEMPTY');
    expect(fs.existsSync(inside)).toBe(true);
});
