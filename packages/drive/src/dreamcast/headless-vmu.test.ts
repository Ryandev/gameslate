import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveTargetOf } from '../headless.js';
import { importVms, vmiBeside } from './headless-vmu.js';
import { listVmuFiles, VMI_BYTES, VMU_BLOCK, VMU_BLOCKS } from './vmu-card.js';

/* a formatted VMU, as vmu-card.test.ts builds one */
function formatVmu(): Uint8Array {
    const card = new Uint8Array(VMU_BLOCKS * VMU_BLOCK);
    const view = new DataView(card.buffer);
    const root = 255 * VMU_BLOCK;
    card.fill(0x55, root, root + 16);
    /* the FAT's block and size, the directory's last block and size, then (0x50) the user blocks */
    for (const [at, v] of [
        [0x46, 254],
        [0x48, 1],
        [0x4a, 253],
        [0x4c, 13],
        [0x50, 200],
    ] as const)
        view.setUint16(root + at, v, true);
    const fat = (b: number, v: number) => view.setUint16(254 * VMU_BLOCK + b * 2, v, true);
    for (let b = 0; b < VMU_BLOCKS; b++) fat(b, 0xfffc);
    for (let b = 253; b > 241; b--) fat(b, b - 1);
    for (const b of [241, 254, 255]) fat(b, 0xfffa);
    return card;
}

let dir: string;
let root: string;
let saves: string;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'headless-vmu-'));
    root = path.join(dir, 'retroarch-headless');
    saves = path.join(dir, 'saves');
    fs.mkdirSync(saves);
    const vmi = new Uint8Array(VMI_BYTES);
    vmi.set(
        [...'SONICADV_INT'].map(c => c.charCodeAt(0)),
        0x58,
    );
    new DataView(vmi.buffer).setUint32(0x68, VMU_BLOCK, true);
    fs.writeFileSync(path.join(saves, 'v34162.vmi'), vmi);
    fs.writeFileSync(path.join(saves, 'v34162.VMS'), new Uint8Array(VMU_BLOCK).fill(7));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const card = path.join('system', 'dreamcast', 'dc', 'vmu_save_A1.bin');

describe('importVms', () => {
    it("puts the save on the headless profile's own VMU", () => {
        fs.mkdirSync(path.dirname(path.join(root, card)), { recursive: true });
        fs.writeFileSync(path.join(root, card), formatVmu());
        expect(importVms(root, path.join(saves, 'v34162.VMS'))).toEqual({
            file: 'SONICADV_INT',
            card,
            replaced: false,
        });
        expect(listVmuFiles(fs.readFileSync(path.join(root, card)))).toEqual([
            { name: 'SONICADV_INT', blocks: 1 },
        ]);
    });

    it('refuses before the profile has a VMU (the game never ran headless)', () => {
        expect(() => importVms(root, path.join(saves, 'v34162.VMS'))).toThrow(
            /has no VMU yet: start the Dreamcast game with gs-game headless once/,
        );
    });

    it("refuses a VMU that is a link (it may lead to the player's), leaving its target alone", () => {
        const player = path.join(dir, 'player-vmu.bin');
        const formatted = formatVmu();
        fs.writeFileSync(player, formatted);
        fs.mkdirSync(path.dirname(path.join(root, card)), { recursive: true });
        fs.symlinkSync(player, path.join(root, card));
        expect(() => importVms(root, path.join(saves, 'v34162.VMS'))).toThrow(/it's a link/);
        expect(new Uint8Array(fs.readFileSync(player))).toEqual(formatted);
    });

    it('finds the .VMI beside a .VMS in either case, and refuses a .VMS without one', () => {
        expect(vmiBeside(path.join(saves, 'v34162.VMS'))).toBe(path.join(saves, 'v34162.vmi'));
        fs.writeFileSync(path.join(saves, 'LONE.VMS'), '');
        expect(() => vmiBeside(path.join(saves, 'LONE.VMS'))).toThrow(/no LONE.VMI beside/);
    });

    it("sends a .VMS to RetroArch's profile, in either case", () => {
        expect(saveTargetOf('/home/user/saves/v34162.VMS')).toBe('retroarch');
        expect(saveTargetOf('/home/user/saves/sonic.vms')).toBe('retroarch');
    });
});
