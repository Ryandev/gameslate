import { execFileSync } from 'node:child_process';
import { buildSync } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATE_LIMITS } from '@mabelguide/sdk';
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
    /* The lookup runs in a child that is killed on a deadline: were the open to wait for a
     * writer it would block this thread inside a synchronous call, where no test timeout can
     * fire, so a regression would hang the run instead of failing it. */
    it.skipIf(process.platform === 'win32')(
        'refuses a manifest that is not a regular file, without waiting on it',
        () => {
            const root = tmp();
            fs.mkdirSync(path.join(root, 'doom'));
            /* a FIFO reports size 0 and a plain open would wait here for a writer */
            execFileSync('mkfifo', [path.join(root, 'doom', 'manifest.json')]);
            const script = path.join(root, 'lookup.mjs');
            const source = fileURLToPath(new URL('./location-names.ts', import.meta.url));
            buildSync({
                stdin: {
                    contents: `import { localLocationNames } from ${JSON.stringify(source)};
const lines = [];
const names = localLocationNames(${JSON.stringify(root)}, line => lines.push(line));
const first = names('doom');
const second = names('doom');
process.stdout.write(JSON.stringify({ first, second, lines }));`,
                    resolveDir: path.dirname(source),
                    loader: 'ts',
                },
                bundle: true,
                platform: 'node',
                format: 'esm',
                outfile: script,
                logLevel: 'silent',
            });
            let out: string;
            try {
                out = execFileSync(process.execPath, [script], {
                    encoding: 'utf8',
                    timeout: 30_000,
                    killSignal: 'SIGKILL',
                });
            } catch (e) {
                const killed = e instanceof Error && 'code' in e && e.code === 'ETIMEDOUT';
                throw new Error(
                    killed
                        ? 'the lookup waited on a FIFO manifest (killed after 30s): the open must not block'
                        : `the lookup failed: ${e instanceof Error ? e.message : String(e)}`,
                );
            }
            const result = JSON.parse(out) as { first: unknown; second: unknown; lines: string[] };
            expect(result.first).toEqual({});
            expect(result.second).toEqual({});
            expect(result.lines).toHaveLength(1);
            expect(result.lines[0]).toMatch(/not a regular file/);
        },
        60_000,
    );

    it('closes every descriptor it opens, on a read and on a refusal', () => {
        const root = tmp();
        writeManifest(root, 'doom', { locations: { map07: { name: 'Central' } } });
        fs.mkdirSync(path.join(root, 'big'));
        const big = path.join(root, 'big', 'manifest.json');
        fs.writeFileSync(big, '{}');
        fs.truncateSync(big, LOCATION_MANIFEST_MAX_BYTES + 1);
        const realOpen = fs.openSync.bind(fs);
        const opened: number[] = [];
        const openSpy = vi
            .spyOn(fs, 'openSync')
            .mockImplementation((...args: Parameters<typeof fs.openSync>) => {
                const fd = realOpen(...args);
                opened.push(fd);
                return fd;
            });
        const closeSpy = vi.spyOn(fs, 'closeSync');
        try {
            const lines: string[] = [];
            const names = localLocationNames(root, line => lines.push(line));
            expect(names('doom')).toEqual({ map07: 'Central' });
            expect(names('big')).toEqual({});
            expect(lines).toHaveLength(1); /* the refusal, so the throw path ran */
            expect(opened).toHaveLength(2);
            expect(closeSpy.mock.calls.map(call => call[0])).toEqual(opened);
        } finally {
            openSpy.mockRestore();
            closeSpy.mockRestore();
        }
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

    it('asks for no more than the one byte past the bound in its last read', () => {
        const root = tmp();
        fs.mkdirSync(path.join(root, 'doom'));
        const file = path.join(root, 'doom', 'manifest.json');
        fs.writeFileSync(file, JSON.stringify({ locations: { map07: { name: 'Central' } } }));
        fs.truncateSync(file, LOCATION_MANIFEST_MAX_BYTES + 1);
        const real = fs.fstatSync.bind(fs);
        const statSpy = vi.spyOn(fs, 'fstatSync').mockImplementation((fd: number) => {
            const stat = real(fd);
            Object.defineProperty(stat, 'size', { value: 10 });
            return stat;
        });
        const asked: number[] = [];
        const realRead = fs.readSync.bind(fs);
        const readSpy = vi
            .spyOn(fs, 'readSync')
            .mockImplementation((...args: Parameters<typeof realRead>) => {
                /* the code reads into a fresh buffer of the size it asks for */
                asked.push(args[1].byteLength);
                return realRead(...args);
            });
        try {
            const lines: string[] = [];
            localLocationNames(root, line => lines.push(line))('doom');
            expect(lines).toHaveLength(1);
            /* the cap, not the file's end, limits the last request: a file that keeps growing
             * would otherwise be read a whole chunk past the bound */
            expect(asked.length).toBeGreaterThan(1);
            expect(asked.reduce((a, b) => a + b, 0)).toBe(LOCATION_MANIFEST_MAX_BYTES + 1);
        } finally {
            readSpy.mockRestore();
            statSpy.mockRestore();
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
