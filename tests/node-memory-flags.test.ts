import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { SEA_CONFIG } from '../tools/windows-exe.mjs';

/*
 * MEMORY-01: V8's space for new objects is capped, and every way of starting Mabel carries the
 * one value in `deploy/node-flags.json`: the Linux service, the `mabel` command, and Mabel.exe
 * (which has no command line, so its flags are in the blob).
 */

const root = new URL('..', import.meta.url);
const read = (file: string) => fs.readFileSync(new URL(file, root), 'utf8');
const MB = JSON.parse(read('deploy/node-flags.json')).maxSemiSpaceMb;
const FLAG = `--max-semi-space-size=${MB}`;

describe('the cap on V8’s new-object space (MEMORY-01)', () => {
    it('MEMORY-01: the value is a small whole number of megabytes', () => {
        expect(Number.isInteger(MB)).toBe(true);
        expect(MB).toBeGreaterThanOrEqual(1);
        expect(MB).toBeLessThanOrEqual(8);
    });

    it('MEMORY-01: the Linux service starts the daemon with it', () => {
        const exec = read('deploy/mabel.service')
            .split('\n')
            .find(l => l.startsWith('ExecStart='));
        expect(exec).toContain(`/node/bin/node ${FLAG} `);
    });

    it('MEMORY-01: the mabel command starts the bundle with it', () => {
        const exec = read('deploy/mabel')
            .split('\n')
            .find(l => l.startsWith('exec '));
        expect(exec).toContain(`/node/bin/node" ${FLAG} "`);
    });

    it('MEMORY-01: Mabel.exe’s blob carries it as its launch flag', () => {
        expect(SEA_CONFIG.execArgv).toEqual([FLAG]);
    });

    it('MEMORY-01: the flag really caps the space the running Node holds', () => {
        const held = (flag: string[]) =>
            Number(
                execFileSync(
                    process.execPath,
                    [
                        ...flag,
                        '-e',
                        "const a=[];for(let i=0;i<2e6;i++)a.push({i});console.log(require('v8').getHeapSpaceStatistics().find(s=>s.space_name==='new_space').space_size)",
                    ],
                    { encoding: 'utf8', cwd: os.tmpdir() },
                ),
            );
        expect(held([FLAG])).toBeLessThanOrEqual(2 * MB * 1048576);
    });
});
