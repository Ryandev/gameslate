import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { CARD_BLOCK, cardChecksums, listCardFiles } from './gci-card.js';
import { importGci } from './headless-card.js';

/* a formatted 4 Mbit card (blocks 0-4 system), as gci-card.test.ts builds one */
function formatCard(): Uint8Array {
    const blocks = 64;
    const card = new Uint8Array(blocks * CARD_BLOCK);
    const view = new DataView(card.buffer);
    view.setUint16(0x22, 4);
    const seal = (from: number, length: number, at: number) => {
        const [s, i] = cardChecksums(card.subarray(from, from + length));
        view.setUint16(at, s);
        view.setUint16(at + 2, i);
    };
    seal(0, 0x1fc, 0x1fc);
    for (const at of [CARD_BLOCK, 2 * CARD_BLOCK]) {
        card.fill(0xff, at, at + CARD_BLOCK - 0x40);
        seal(at, CARD_BLOCK - 4, at + CARD_BLOCK - 4);
    }
    for (const at of [3 * CARD_BLOCK, 4 * CARD_BLOCK]) {
        view.setUint16(at + 6, blocks - 5);
        view.setUint16(at + 8, 4);
        seal(at + 4, CARD_BLOCK - 4, at);
    }
    return card;
}

function gci(game: string): Uint8Array {
    const out = new Uint8Array(0x40 + CARD_BLOCK);
    out.set(
        [...game].map(c => c.charCodeAt(0)),
        0,
    );
    out.set(
        [...'gczelda'].map(c => c.charCodeAt(0)),
        8,
    );
    new DataView(out.buffer).setUint16(0x38, 1);
    return out;
}

let root: string;
let saves: string;
let gciFile: string;
const card = () => path.join(root, 'saves/ngc/User/GC/MemoryCardA.USA.raw');

beforeEach(() => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'headless-card-'));
    root = path.join(home, 'retroarch-headless');
    saves = path.join(home, 'saves');
    fs.mkdirSync(saves);
    gciFile = path.join(saves, 'a.gci');
    fs.writeFileSync(gciFile, gci('GZLE01'));
});

describe('importGci', () => {
    it("puts the save on the headless profile's card for its region", () => {
        fs.mkdirSync(path.dirname(card()), { recursive: true });
        fs.writeFileSync(card(), formatCard());
        expect(importGci(root, gciFile)).toEqual({
            file: 'GZLE01 gczelda',
            card: 'saves/ngc/User/GC/MemoryCardA.USA.raw',
            replaced: false,
        });
        expect(listCardFiles(fs.readFileSync(card()))).toEqual([
            { name: 'GZLE01 gczelda', blocks: 1 },
        ]);
        expect(importGci(root, gciFile).replaced).toBe(true);
    });

    it('refuses before the profile has a card (the game never ran headless)', () => {
        expect(() => importGci(root, gciFile)).toThrow(/has no MemoryCardA.USA.raw yet/);
    });

    it('refuses a card that is a link (it may lead to the player’s), leaving its target alone', () => {
        const players = path.join(saves, 'players-card.raw');
        fs.writeFileSync(players, formatCard());
        const before = fs.readFileSync(players);
        fs.mkdirSync(path.dirname(card()), { recursive: true });
        fs.symlinkSync(players, card());
        expect(() => importGci(root, gciFile)).toThrow(/it's a link/);
        expect(fs.readFileSync(players)).toEqual(before);
    });
});
