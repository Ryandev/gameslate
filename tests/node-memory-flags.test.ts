import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { isMabelProcess } from '../packages/daemon/src/attach/never-read.js';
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

    it('SETTINGS-104: Mabel knows its own process by each of the two command lines', () => {
        const home = '/home/user';
        const lines = [
            /^ExecStart=(.*)$/m.exec(read('deploy/mabel.service'))?.[1]?.replaceAll('%h', home),
            /^exec (.*) "\$@"$/m
                .exec(read('deploy/mabel'))?.[1]
                ?.replaceAll('"', '')
                .replaceAll('$DIR', `${home}/.local/share/mabel`),
        ];
        for (const line of lines) {
            const args = [...(line ?? '').split(' '), 'run', '--', 'emulator', 'game.z64'];
            expect(isMabelProcess(args, `${home}/.local/share/mabel/mabel.mjs`), line).toBe(true);
        }
    });

    it('MEMORY-01: Mabel.exe’s blob carries it as its launch flag', () => {
        expect(SEA_CONFIG.execArgv).toEqual([FLAG]);
    });

    it('MEMORY-01: the flag really caps the space the running Node holds', () => {
        /*
         * The least of several readings, each after more new objects: on a busy machine V8 goes over
         * the cap for a moment while it collects (on the gaming PC, 1,200 runs ten at a time: 81 with a
         * reading of 12.5 to 20.5 MB under a cap of 8, each with its other reading within it).
         */
        const script = `
            const kept = [], held = [];
            const look = () => {
                for (let i = 0; i < 4e5; i++) kept.push({ i });
                const space = require('v8').getHeapSpaceStatistics().find(s => s.space_name === 'new_space');
                held.push(space.space_size);
                if (held.length < 8) setTimeout(look, 5);
                else console.log(Math.min(...held));
            };
            look();`;
        const leastHeld = (flag: string[]) =>
            Number(
                execFileSync(process.execPath, [...flag, '-e', script], {
                    encoding: 'utf8',
                    cwd: os.tmpdir(),
                }),
            );
        const cap = 2 * MB * 1048576;
        expect(leastHeld([FLAG])).toBeLessThanOrEqual(cap);
        /* and it is the flag that holds it there */
        expect(leastHeld([])).toBeGreaterThan(cap);
    });
});
