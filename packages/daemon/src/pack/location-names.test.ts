import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STATE_LIMITS } from '@gameslate/sdk';
import { describe, expect, it, vi } from 'vitest';
import {
    localLocationNames,
    LOCATION_MANIFEST_MAX_BYTES,
    LOCATION_NAMES_MAX,
} from './location-names.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-names-'));

function writeManifest(root: string, gameId: string, body: unknown): void {
    fs.mkdirSync(path.join(root, gameId), { recursive: true });
    fs.writeFileSync(path.join(root, gameId, 'manifest.json'), JSON.stringify(body));
}

describe('MISSIONS-32: localLocationNames', () => {
    it("reads each location's name from the game's built manifest", () => {
        const root = tmp();
        writeManifest(root, 'doom', {
            schemaVersion: 1,
            locations: {
                map07: { name: 'Dead Simple', map: { layers: [] } },
                map08: { name: 'Tricks' },
            },
        });
        const names = localLocationNames(root, () => undefined);
        expect(names('doom')).toEqual({ map07: 'Dead Simple', map08: 'Tricks' });
    });

    /* expected before the player's first build: the list keeps its ids, and nothing is logged */
    it('has no names, and says nothing, before a build', () => {
        const lines: string[] = [];
        const names = localLocationNames(tmp(), line => lines.push(line));
        expect(names('doom')).toEqual({});
        expect(lines).toEqual([]);
    });

    it('reads again when a rebuild changes the manifest', () => {
        const root = tmp();
        writeManifest(root, 'doom', { locations: { map07: { name: 'Old' } } });
        const names = localLocationNames(root, () => undefined);
        expect(names('doom')).toEqual({ map07: 'Old' });
        writeManifest(root, 'doom', { locations: { map07: { name: 'Newer name' } } });
        expect(names('doom')).toEqual({ map07: 'Newer name' });
    });

    it.each([
        ['not JSON', '{nope', /is not JSON/],
        ['no locations', JSON.stringify({ schemaVersion: 1 }), /no usable names/],
        [
            'a location with no name',
            JSON.stringify({ locations: { map07: { map: {} } } }),
            /no usable names/,
        ],
        [
            'a name over the bound',
            JSON.stringify({ locations: { map07: { name: 'x'.repeat(201) } } }),
            /no usable names/,
        ],
    ])('gives no names for a manifest that is %s, and logs it once', (_name, text, pattern) => {
        const root = tmp();
        fs.mkdirSync(path.join(root, 'doom'));
        fs.writeFileSync(path.join(root, 'doom', 'manifest.json'), text);
        const lines: string[] = [];
        const names = localLocationNames(root, line => lines.push(line));
        expect(names('doom')).toEqual({});
        expect(names('doom')).toEqual({});
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(pattern);
        expect(lines[0]).toContain('[names] doom');
    });

    it('refuses a manifest over the size bound unread, and logs it once', () => {
        const root = tmp();
        fs.mkdirSync(path.join(root, 'doom'));
        const file = path.join(root, 'doom', 'manifest.json');
        fs.writeFileSync(file, JSON.stringify({ locations: { map07: { name: 'Central' } } }));
        fs.truncateSync(file, LOCATION_MANIFEST_MAX_BYTES + 1); /* sparse: no disk used */
        const lines: string[] = [];
        const names = localLocationNames(root, line => lines.push(line));
        expect(names('doom')).toEqual({});
        expect(names('doom')).toEqual({});
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/bytes names are read from/);
        expect(lines[0]).toContain('[names] doom');
    });

    /* all or nothing, like a bad entry: the first few names would be a list named in part */
    it('gives no names, not the first few, for more locations than the bound', () => {
        const root = tmp();
        const locations = Object.fromEntries(
            Array.from({ length: LOCATION_NAMES_MAX + 1 }, (_, i) => [`m${i}`, { name: 'N' }]),
        );
        writeManifest(root, 'doom', { locations });
        const lines: string[] = [];
        const names = localLocationNames(root, line => lines.push(line));
        expect(names('doom')).toEqual({});
        expect(names('doom')).toEqual({});
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/more than \d+ locations/);
    });

    it('reads exactly the bound of locations', () => {
        const root = tmp();
        const locations = Object.fromEntries(
            Array.from({ length: LOCATION_NAMES_MAX }, (_, i) => [`m${i}`, { name: 'N' }]),
        );
        writeManifest(root, 'doom', { locations });
        const names = localLocationNames(root, () => undefined)('doom');
        expect(Object.keys(names)).toHaveLength(LOCATION_NAMES_MAX);
    });

    it('gives no names for a location id over the id bound, as for any bad entry', () => {
        const root = tmp();
        writeManifest(root, 'doom', {
            locations: {
                map07: { name: 'Fine' },
                ['m'.repeat(STATE_LIMITS.idChars + 1)]: { name: 'Long id' },
            },
        });
        const lines: string[] = [];
        expect(localLocationNames(root, line => lines.push(line))('doom')).toEqual({});
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/no usable names/);
    });

    it('reads a location id of exactly the id bound', () => {
        const root = tmp();
        const id = 'm'.repeat(STATE_LIMITS.idChars);
        writeManifest(root, 'doom', { locations: { [id]: { name: 'Edge' } } });
        expect(localLocationNames(root, () => undefined)('doom')).toEqual({ [id]: 'Edge' });
    });
});

describe('MISSIONS-35: the manifest is read through one bounded descriptor', () => {
    it('refuses a manifest that is not a regular file, without waiting on it', () => {
        const root = tmp();
        fs.mkdirSync(path.join(root, 'doom'));
        /* a FIFO reports size 0 and a plain open would wait here for a writer */
        execFileSync('mkfifo', [path.join(root, 'doom', 'manifest.json')]);
        const lines: string[] = [];
        const names = localLocationNames(root, line => lines.push(line));
        expect(names('doom')).toEqual({});
        expect(names('doom')).toEqual({});
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/not a regular file/);
    });

    it('refuses a file that grew past the bound after it was measured', () => {
        const root = tmp();
        fs.mkdirSync(path.join(root, 'doom'));
        const file = path.join(root, 'doom', 'manifest.json');
        fs.writeFileSync(file, JSON.stringify({ locations: { map07: { name: 'Central' } } }));
        fs.truncateSync(file, LOCATION_MANIFEST_MAX_BYTES + 1);
        const real = fs.fstatSync.bind(fs);
        const spy = vi.spyOn(fs, 'fstatSync').mockImplementation((fd: number) => {
            const stat = real(fd);
            Object.defineProperty(stat, 'size', { value: 10 }); /* what it was at the stat */
            return stat;
        });
        try {
            const lines: string[] = [];
            expect(localLocationNames(root, line => lines.push(line))('doom')).toEqual({});
            expect(lines).toHaveLength(1);
            expect(lines[0]).toMatch(/is over the \d+ bytes names are read from/);
        } finally {
            spy.mockRestore();
        }
    });

    it('gives no names for a path under a file (ENOTDIR), and logs it once', () => {
        const root = tmp();
        fs.writeFileSync(path.join(root, 'doom'), 'not a folder');
        const lines: string[] = [];
        const names = localLocationNames(root, line => lines.push(line));
        expect(names('doom')).toEqual({});
        expect(names('doom')).toEqual({});
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/ENOTDIR/);
        expect(lines[0]).toContain('[names] doom');
    });

    it.skipIf(process.getuid?.() === 0)(
        'gives no names for a manifest it may not read (EACCES), and logs it once',
        () => {
            const root = tmp();
            writeManifest(root, 'doom', { locations: { map07: { name: 'Hidden' } } });
            fs.chmodSync(path.join(root, 'doom', 'manifest.json'), 0o000);
            const lines: string[] = [];
            const names = localLocationNames(root, line => lines.push(line));
            expect(names('doom')).toEqual({});
            expect(names('doom')).toEqual({});
            expect(lines).toHaveLength(1);
            expect(lines[0]).toMatch(/EACCES/);
        },
    );
});
