import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BLOCKS_DAMAGED, BLOCKS_UNWRITABLE, MAX_BLOCKS, ReadingBlocks } from './reading-blocks.js';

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
        expect(fs.readdirSync(dir)).toEqual(['reading-blocks.json']);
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
        expect(result).toBe(BLOCKS_UNWRITABLE);
        expect(lines.some(l => l.includes(BLOCKS_UNWRITABLE))).toBe(true);
    });

    it('SETTINGS-79: a folder block is kept apart from a game block', () => {
        const b = blocks();
        b.setFolder('~/Games/g', true, true);
        const now = b.now();
        expect(now.kind === 'ok' && now.folders.has('~/Games/g')).toBe(true);
        expect(b.gameRefused('~/Games/g')).toBe(false);
    });
});
