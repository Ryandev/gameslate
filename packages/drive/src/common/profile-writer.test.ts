import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inside, ProfileWriter } from './profile-writer.js';

let dir: string;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-writer-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('inside', () => {
    it.each([
        ['/a/b', '/a', true],
        ['/a', '/a', true],
        ['/a/b/../c', '/a', true],
        ['/ab', '/a', false],
        ['/a/../b', '/a', false],
        ['/a/..b', '/a', true],
    ])('%s in %s: %s', (child, parent, is) => expect(inside(child, parent)).toBe(is));
});

describe('ProfileWriter', () => {
    it('writes, copies and removes under its folder', () => {
        const w = new ProfileWriter(path.join(dir, 'p'));
        w.write('a/b.txt', 'hi');
        w.copy(path.join(dir, 'p/a'), 'c');
        expect(fs.readFileSync(path.join(dir, 'p/c/b.txt'), 'utf8')).toBe('hi');
        w.remove('a');
        expect(fs.existsSync(path.join(dir, 'p/a'))).toBe(false);
    });

    it.each(['../outside.txt', '/etc/passwd', '.', ''])('refuses "%s"', rel => {
        const w = new ProfileWriter(path.join(dir, 'p'));
        expect(() => w.write(rel, 'x')).toThrow(/outside the headless profile/);
        expect(fs.existsSync(path.join(dir, 'outside.txt'))).toBe(false);
    });

    it('refuses to write through a link out of the profile, and removes only the link', () => {
        fs.mkdirSync(path.join(dir, 'player'));
        fs.writeFileSync(path.join(dir, 'player/keep.txt'), 'theirs');
        fs.mkdirSync(path.join(dir, 'p'));
        fs.symlinkSync(path.join(dir, 'player'), path.join(dir, 'p/link'));
        const w = new ProfileWriter(path.join(dir, 'p'));
        expect(() => w.write('link/keep.txt', 'mine')).toThrow(/a symlink takes it outside/);
        expect(() => w.mkdir('link/new/deeper')).toThrow(/a symlink takes it outside/);
        w.removeAll();
        expect(fs.readFileSync(path.join(dir, 'player/keep.txt'), 'utf8')).toBe('theirs');
        expect(fs.existsSync(path.join(dir, 'p/link'))).toBe(false);
    });

    it('refuses to copy a folder holding a link, which the emulator would write through', () => {
        fs.mkdirSync(path.join(dir, 'save'));
        fs.writeFileSync(path.join(dir, 'save/PARAM.SFO'), 'sfo');
        fs.symlinkSync(path.join(dir, 'player.dat'), path.join(dir, 'save/USR-DATA'));
        const w = new ProfileWriter(path.join(dir, 'p'));
        expect(() => w.copy(path.join(dir, 'save'), 'save')).toThrow(/USR-DATA: it's a link/);
        expect(fs.existsSync(path.join(dir, 'p/save'))).toBe(false);
    });

    it('refuses to write onto a link, even one inside the profile', () => {
        fs.mkdirSync(path.join(dir, 'p'));
        fs.writeFileSync(path.join(dir, 'player.cfg'), 'theirs');
        fs.symlinkSync(path.join(dir, 'player.cfg'), path.join(dir, 'p/run.cfg'));
        const w = new ProfileWriter(path.join(dir, 'p'));
        expect(() => w.write('run.cfg', 'mine')).toThrow(/it's a link/);
        expect(fs.readFileSync(path.join(dir, 'player.cfg'), 'utf8')).toBe('theirs');
    });
});
