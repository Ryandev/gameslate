import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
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
});
