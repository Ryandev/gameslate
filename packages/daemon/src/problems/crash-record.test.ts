import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundleFrames, resolvePosition } from './code-positions.js';
import { crashRecord, type DaemonBundle } from './crash-record.js';

/* a bundle of three lines, each mapped to the same line of one source, and its map beside it */
function bundleWithMap(sources = ['../packages/daemon/src/cli/cli.ts']): DaemonBundle {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-bundle-'));
    const file = path.join(dir, 'gameslate.mjs');
    fs.writeFileSync(file, 'a();\nb();\nc();\n');
    fs.writeFileSync(
        `${file}.map`,
        JSON.stringify({ version: 3, sources, names: [], mappings: 'AAAA;AACA;AACA' }),
    );
    return { file, mapHome: 'dist' };
}

/* an Error whose stack is V8's: the header, then the frames given */
function errorWith(message: string, frames: string[]): Error {
    const err = new Error(message);
    err.stack = `${Error.prototype.toString.call(err)}\n${frames.join('\n')}`;
    return err;
}

describe('a daemon crash record', () => {
    it("REPORTS-17: holds the bundle's frames named through its map, and no message or forged frame", () => {
        const bundle = bundleWithMap();
        const url = `file://${bundle.file}`;
        const forged = `\n    at leak (${url}:3:1)`;
        const err = errorWith(`ENOENT: open 'C:\\Users\\tester\\AppData\\x'${forged}`, [
            `    at readThing (${url}:2:1)`,
            '    at node:internal/fs:1:1',
            `    at main (${bundle.file}:1:1)`,
        ]);
        const record = crashRecord(err, 'uncaught-exception', bundle);
        expect(record).toEqual({
            source: 'daemon',
            kind: 'uncaught-exception',
            frames: [
                { file: 'packages/daemon/src/cli/cli.ts', line: 2 },
                { file: 'packages/daemon/src/cli/cli.ts', line: 1 },
            ],
        });
        expect(JSON.stringify(record)).not.toMatch(/Users|ENOENT|tester/);
    });

    it('REPORTS-17: keeps at most 3 frames, drops one that maps nowhere, and a non-Error gives the kind only', () => {
        const bundle = bundleWithMap();
        const frames = [1, 2, 3, 9, 1].map(l => `    at f (${bundle.file}:${l}:1)`);
        expect(bundleFrames(errorWith('x', frames), bundle.file)).toHaveLength(3);
        const past = crashRecord(
            errorWith('x', [`    at f (${bundle.file}:9:1)`]),
            'uncaught-exception',
            bundle,
        );
        expect(past).toEqual({ source: 'daemon', kind: 'uncaught-exception', frames: [] });
        expect(crashRecord('a string', 'unhandled-rejection', bundle)).toEqual({
            source: 'daemon',
            kind: 'unhandled-rejection',
            frames: [],
        });
    });

    it('REPORTS-17, REPORTS-22: a bundle without its map still records the crash, and says so', () => {
        const bundle = bundleWithMap();
        fs.rmSync(`${bundle.file}.map`);
        const said: string[] = [];
        const err = errorWith('x', [`    at f (${bundle.file}:1:1)`]);
        expect(crashRecord(err, 'uncaught-exception', bundle, line => said.push(line))).toEqual({
            source: 'daemon',
            kind: 'uncaught-exception',
            frames: [],
        });
        expect(said).toEqual([expect.stringContaining('gameslate.mjs.map')]);
    });

    it('REPORTS-17: a stack that does not start with its own header gives no frames', () => {
        const bundle = bundleWithMap();
        const err = new Error('x');
        err.stack = `    at f (${bundle.file}:1:1)`;
        expect(bundleFrames(err, bundle.file)).toEqual([]);
        /* a stack written for another message: its header's length is no guide to its frames */
        err.stack = `Error: a longer message\n    at f (${bundle.file}:1:1)`;
        expect(bundleFrames(err, bundle.file)).toEqual([]);
    });

    it('REPORTS-17: a map source that leaves the repo or is absolute is never named', () => {
        for (const source of [
            '/home/user/src/cli.ts',
            '../../../etc/passwd',
            'C:/Users/user/a.ts',
        ]) {
            const bundle = bundleWithMap([source]);
            expect(
                resolvePosition(
                    { file: `${bundle.file}.map`, home: 'dist' },
                    { line: 1, column: 1 },
                ),
            ).toBeNull();
        }
    });
});
