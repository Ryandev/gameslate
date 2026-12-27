import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS_DAMAGED, PERMISSIONS_UNWRITABLE } from './game-permissions.js';
import { BLOCKS_DAMAGED, MAX_BLOCKS, ReadingBlocks } from './reading-blocks.js';

let dir = '';
let lines: string[] = [];
const file = () => path.join(dir, 'reading-blocks.json');
const blocks = () => new ReadingBlocks(dir, line => lines.push(line));
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-blocks-'));
    lines = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('ReadingBlocks', () => {
    it('SETTINGS-78: an absent file means nothing is blocked', () => {
        expect(blocks().gameRefused('g')).toBe(false);
        expect(blocks().problem()).toBeNull();
    });

    it('SETTINGS-73: a block is kept, read by another instance, and allowed again', () => {
        expect(blocks().setGame('g', true, true)).toBeNull();
        expect(new ReadingBlocks(dir, () => {}).gameRefused('g')).toBe(true);
        expect(blocks().gameRefused('other')).toBe(false);
        expect(blocks().setGame('g', false, true)).toBeNull();
        expect(blocks().gameRefused('g')).toBe(false);
    });

    it('SETTINGS-78: a change is written whole beside the file and moved over it, leaving no scrap', () => {
        expect(blocks().setGame('g', true, true)).toBeNull();
        expect(fs.readdirSync(dir)).toEqual(['permissions.json']);
    });

    it.each([
        ['not JSON', '{nope'],
        ['empty', ''],
        ['truncated', '{"games":["g"'],
        ['the wrong shape', '{"games":"g","folders":[]}'],
    ])('SETTINGS-78: a file that is %s blocks everything and changes nothing', (_n, text) => {
        fs.writeFileSync(file(), text);
        const b = blocks();
        expect(b.gameRefused('anything')).toBe(true);
        expect(b.problem()).toBe(BLOCKS_DAMAGED);
        expect(b.setGame('g', false, true)).toBe(BLOCKS_DAMAGED);
        expect(fs.readFileSync(file(), 'utf8')).toBe(text);
        /* the log carries the path and the parser's words, said once */
        b.problem();
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain(file());
    });

    it('SETTINGS-78: a file that is a folder blocks everything', () => {
        fs.mkdirSync(file());
        expect(blocks().gameRefused('g')).toBe(true);
    });

    it('SETTINGS-77: only an offered game or folder can be newly blocked; allowing any name works', () => {
        const b = blocks();
        expect(b.setGame('nobody', true, false)).toMatch(/nothing offers that game/);
        expect(b.setFolder('~/x', true, false)).toMatch(/nothing offers that folder/);
        expect(b.setGame('nobody', false, false)).toBeNull();
        expect(b.gameRefused('nobody')).toBe(false);
    });

    it('SETTINGS-77: the list and the names are bounded', () => {
        const b = blocks();
        for (let i = 0; i < MAX_BLOCKS; i++) expect(b.setGame(`g${i}`, true, true)).toBeNull();
        expect(b.setGame('one-more', true, true)).toMatch(/at most 500/);
        expect(b.setGame('x'.repeat(201), true, true)).toMatch(/too long/);
        expect(b.setFolder(`~/${'x'.repeat(1000)}`, true, true)).toMatch(/too long/);
        expect(b.setGame('g0', false, true)).toBeNull();
        expect(b.setGame('one-more', true, true)).toBeNull();
    });

    it('SETTINGS-77: a block that could not be saved says so', () => {
        fs.chmodSync(dir, 0o500);
        const result = blocks().setGame('g', true, true);
        fs.chmodSync(dir, 0o700);
        expect(result).toBe(PERMISSIONS_UNWRITABLE);
        expect(lines.some(l => l.includes(PERMISSIONS_UNWRITABLE))).toBe(true);
    });

    it('SETTINGS-79: a folder block is kept apart from a game block', () => {
        const b = blocks();
        b.setFolder('~/Games/g', true, true);
        const now = b.now();
        expect(now.kind === 'ok' && now.folders.has('~/Games/g')).toBe(true);
        expect(b.gameRefused('~/Games/g')).toBe(false);
    });
});

describe('ReadingBlocks over the per-game store', () => {
    const permissions = () => path.join(dir, 'permissions.json');
    const okNow = (b: ReadingBlocks) => {
        const now = b.now();
        if (now.kind !== 'ok') throw new Error(now.reason);
        return now;
    };

    it('a game block lives in permissions.json, and the folder file keeps only folders', () => {
        const b = blocks();
        expect(b.setGame('g', true, true)).toBeNull();
        expect(b.setFolder('~/x', true, true)).toBeNull();
        expect(JSON.parse(fs.readFileSync(permissions(), 'utf8')).games).toEqual({
            g: { read: false, live: true, filesAgain: false },
        });
        expect(JSON.parse(fs.readFileSync(file(), 'utf8'))).toEqual({
            games: [],
            folders: ['~/x'],
        });
    });

    it('a game on the old list is blocked until the store is written, and the store rules after', () => {
        fs.writeFileSync(file(), JSON.stringify({ games: ['old'], folders: [] }));
        expect(blocks().gameRefused('old')).toBe(true);
        expect(blocks().setGame('old', false, true)).toBeNull();
        /* the old list still names it, and is no longer read */
        expect(JSON.parse(fs.readFileSync(file(), 'utf8')).games).toEqual(['old']);
        expect(blocks().gameRefused('old')).toBe(false);
    });

    it('says which games have live off, files to agree again, and a plugin held', () => {
        fs.writeFileSync(path.join(dir, 'plugins.json'), JSON.stringify({ off: { p: ['live'] } }));
        const b = blocks();
        expect(b.setRecord('g', r => ({ ...r, live: false, filesAgain: true }))).toBeNull();
        const now = okNow(b);
        expect([...now.liveOff]).toEqual(['g']);
        expect([...now.filesAgain]).toEqual(['g']);
        expect([...now.heldLive]).toEqual(['p']);
        expect(now.games.size).toBe(0);
    });

    it('SETTINGS-265: a damaged permissions.json blocks every game and refuses every change', () => {
        fs.writeFileSync(permissions(), '{ nope');
        const b = blocks();
        expect(b.gameRefused('anything')).toBe(true);
        expect(b.problem()).toBe(PERMISSIONS_DAMAGED);
        expect(b.setGame('g', false, true)).toBe(PERMISSIONS_DAMAGED);
        expect(b.setFolder('~/x', true, true)).toBe(PERMISSIONS_DAMAGED);
        expect(fs.existsSync(file())).toBe(false);
        expect(fs.readFileSync(permissions(), 'utf8')).toBe('{ nope');
    });
});
