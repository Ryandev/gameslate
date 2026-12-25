import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bytes, guard, guardNotNull, MOST_PLACE_READS, readUnityPlaces } from '@gameslate/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MemoryReader } from '../memory.js';
import { LinuxProcMemoryReader } from '../os/linux/proc-memory.js';
import { readElfBuildId } from '../elf.js';
import { UNITY_LAYOUTS } from './unity-layouts.js';

/*
 * MONO-19: each engine's layout against that engine's own code. Run by hand, since a game's engine
 * can't be committed: UNITY_ENGINE is the file that holds it (`UnityPlayer.so`, or the program). A
 * program of ours maps it, has its functions link and place objects of ours, and
 * `readUnityPlaces` must say the same from outside.
 */
const ENGINE = process.env.UNITY_ENGINE;

/* The functions run, by the engine's build id: `Component.get_transform` and
 * `Transform.INTERNAL_get_position`, each beside its name in the engine's tables for C#, and the one
 * that gives a tree's transforms their tree and number. */
const CODE: Readonly<Record<string, readonly [link: string, transform: string, position: string]>> =
    { c25a070b81b5c2cfe297457cf768cd9f8ee1862e: ['0x8e3800', '0xa69b50', '0xa82fb0'] };

const OBJECTS_A_CALL = 40;

describe.skipIf(!ENGINE)("a game's own Unity engine", () => {
    let host: ChildProcess;
    let memory: MemoryReader;
    let folder: string;
    const said: Array<{ object: bigint; at: number[] }> = [];
    const buildId = ENGINE ? readElfBuildId(ENGINE) : null;
    const layout = UNITY_LAYOUTS.find(l => l.buildId === buildId);

    beforeAll(async () => {
        guard(ENGINE && buildId, 'UNITY_ENGINE is a file with a build id');
        guardNotNull(layout, () => `no layout for ${buildId}`);
        const code = CODE[buildId];
        guardNotNull(code, () => `no functions known for ${buildId}`);
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'unity-host-'));
        const program = path.join(folder, 'unity-host');
        const source = path.join(import.meta.dirname, 'testing', 'unity-host.c');
        execFileSync('cc', ['-pie', '-fPIE', '-o', program, source]);
        const o = layout.offsets;
        const offsets = [
            ...[o.cachedPointer, o.gameObject, o.components, o.firstComponent, o.tree, o.index],
            ...[o.places, o.parents, o.transforms],
            ...[o.place.bytes, o.place.rotation, o.place.scale],
        ];
        const child = spawn(program, [ENGINE, ...code, ...offsets.map(String)], {
            stdio: ['pipe', 'pipe', 'inherit'],
        });
        host = child;
        let text = '';
        await new Promise<void>((resolve, reject) => {
            child.once('exit', (n, signal) =>
                reject(new Error(`the host ended with ${n ?? signal}`)),
            );
            child.stdout.on('data', (chunk: Buffer) => {
                text += chunk.toString();
                if (text.endsWith('ready\n')) resolve();
            });
        });
        for (const line of text.split('\n')) {
            const [kind, object = '', ...at] = line.split('\t');
            if (kind === 'at') said.push({ object: BigInt(object), at: at.map(Number) });
        }
        guardNotNull(child.pid, 'the host runs');
        const opened = LinuxProcMemoryReader.open(child.pid);
        guardNotNull(opened, 'the host can be read');
        memory = opened;
    }, 120_000);

    afterAll(() => {
        memory.close();
        host.stdin?.end();
        fs.rmSync(folder, { recursive: true });
    });

    it('MONO-19: every object is where the engine itself says', () => {
        guardNotNull(layout, 'found above');
        const native = { kind: 'known' as const, offsets: layout.offsets };
        let reads = 0;
        const readMany = (addresses: readonly bigint[], byteLength: number) =>
            addresses.map(address => {
                reads++;
                const read = memory.read(address, byteLength);
                return read ? new Bytes(new Uint8Array(read)) : null;
            });
        expect(said.length).toBeGreaterThan(900);
        for (let i = 0; i < said.length; i += OBJECTS_A_CALL) {
            const some = said.slice(i, i + OBJECTS_A_CALL);
            reads = 0;
            const answer = readUnityPlaces(
                { readMany },
                native,
                some.map(s => s.object),
            );
            guard(answer.kind === 'read', 'a known engine is read');
            expect(reads).toBeLessThanOrEqual(MOST_PLACE_READS);
            some.forEach(({ at }, n) => {
                const place = answer.places[n];
                guard(place?.kind === 'at', () => JSON.stringify(place));
                /* the engine adds up in 32 bits, this in 64: they part by a rounding of the
                 * biggest number on the way */
                at.forEach((value, axis) => {
                    const own = place.at[axis] ?? NaN;
                    expect(Math.abs(own - value)).toBeLessThan(
                        1e-4 * Math.max(300, Math.abs(value)),
                    );
                });
            });
        }
    });
});
