import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    KNOWN_PSX_BIOSES,
    PSX_BIOS_BYTES,
    biosConfig,
    identifyPsxBios,
    installPsxBios,
    psxBiosFromEnv,
    sha1Of,
} from './psx-bios.js';

/* a stand-in BIOS: no real BIOS is ever in the repo, so its hash goes into a test table */
const fakeBios = Buffer.alloc(PSX_BIOS_BYTES, 0x5a);
const fakeTable = [{ sha1: sha1Of(fakeBios), name: 'SCPH-TEST, v9.9 A', region: 'U' as const }];

let dir = '';
const tempDir = () => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'psx-bios-')));
afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = '';
});

describe('the PlayStation BIOS a BizHawk replay boots', () => {
    it("knows SCPH-1001's v2.2 dump by its SHA-1, as BizHawk's firmware database does", () => {
        expect(KNOWN_PSX_BIOSES).toContainEqual({
            sha1: '10155d8d6e6e832d6ea66db9bc098321fb5e8ebf',
            name: 'SCPH-1001, v2.2 12/04/95 A',
            region: 'U',
        });
        /* every entry a SHA-1, none twice */
        expect(KNOWN_PSX_BIOSES.every(b => /^[0-9a-f]{40}$/.test(b.sha1))).toBe(true);
        expect(new Set(KNOWN_PSX_BIOSES.map(b => b.sha1)).size).toBe(KNOWN_PSX_BIOSES.length);
    });

    it('takes a known dump and says which it is', () => {
        expect(identifyPsxBios(fakeBios, fakeTable)).toMatchObject({
            name: 'SCPH-TEST, v9.9 A',
            region: 'U',
        });
    });

    it('refuses an unknown file loudly, by its hash, never its name', () => {
        const other = Buffer.alloc(PSX_BIOS_BYTES, 1);
        expect(() => identifyPsxBios(other, fakeTable)).toThrow(
            new RegExp(
                `isn't a known PlayStation BIOS dump \\(524288 bytes, sha1 ${sha1Of(other)}\\)`,
            ),
        );
        /* the real table holds no 512 KB of one byte */
        expect(() => identifyPsxBios(fakeBios)).toThrow(/never downloads one/);
    });

    it('reads PSX_BIOS from the environment, else from .env.local, and names the variable when neither has it', () => {
        const root = tempDir();
        const bios = path.join(root, 'bios.bin');
        fs.writeFileSync(bios, Buffer.alloc(16));
        const envFile = path.join(root, '.env.local');
        expect(() => psxBiosFromEnv({}, envFile)).toThrow(/PSX_BIOS is not set/);
        fs.writeFileSync(envFile, `# machine paths\nPSX_BIOS="${bios}"\n`);
        /* found in the file: then refused as no known dump, not as unset */
        expect(() => psxBiosFromEnv({}, envFile)).toThrow(/isn't a known PlayStation BIOS/);
        const missing = path.join(root, 'my-console-bios.bin');
        /* the message names the variable, never the file: a BIOS's path is never printed */
        expect(() => psxBiosFromEnv({ PSX_BIOS: missing }, envFile)).toThrow(
            /^PSX_BIOS names a file that can't be read \(ENOENT\)$/,
        );
    });

    it("installs the BIOS into BizHawk's Firmware folder under its hash, once", () => {
        const bizhawk = tempDir();
        const bios = identifyPsxBios(fakeBios, fakeTable);
        const file = installPsxBios(bizhawk, bios);
        expect(path.relative(bizhawk, file)).toBe(`Firmware/gameslate-psx-${bios.sha1}.bin`);
        expect(fs.readFileSync(file).equals(fakeBios)).toBe(true);
        const written = fs.statSync(file).mtimeMs;
        fs.utimesSync(file, 1, 1);
        installPsxBios(bizhawk, bios);
        /* the same bytes there already: left alone */
        expect(fs.statSync(file).mtimeMs).toBe(1000);
        expect(written).toBeGreaterThan(1000);
        fs.writeFileSync(file, 'damaged');
        installPsxBios(bizhawk, bios);
        expect(fs.readFileSync(file).equals(fakeBios)).toBe(true);
    });

    it("chooses the BIOS in config.ini for the disc's region", () => {
        expect(biosConfig('U', 'C:\\BizHawk\\Firmware\\x.bin')).toEqual({
            FirmwareUserSpecifications: { 'PSX+U': 'C:\\BizHawk\\Firmware\\x.bin' },
        });
    });
});
