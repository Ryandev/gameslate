import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
    Bytes,
    guard,
    guardNotNull,
    MOST_PLACE_READS,
    readUnityPlaces,
    type UnitySeen,
} from '@gameslate/sdk';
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

/* The functions run, by the engine's build id: the one that gives a tree's transforms their tree and
 * number, then the engine's own for C#, each found by the name it is registered under; and last
 * where it keeps which types of component are transforms, which it numbers as it starts. */
const CODE: Readonly<Record<string, readonly string[]>> = {
    c25a070b81b5c2cfe297457cf768cd9f8ee1862e: [
        '0x8e3800',
        '0xa69b50', // Component.get_transform
        '0xa82fb0', // Transform.INTERNAL_get_position
        '0xa5f090', // GameObject.get_activeInHierarchy
        '0x13d07e0', // Renderer.get_enabled
        '0x13d0820', // Renderer.set_enabled
        '0xa53710', // SpriteRenderer.INTERNAL_get_color
        '0x24b5130',
    ],
};

/* `Renderer.get_enabled` calls the function here in the table of the renderer's class */
const ENABLED_IN_TABLE = 0xe8;

const OBJECTS_A_CALL = 40;

describe.skipIf(!ENGINE)("a game's own Unity engine", () => {
    let host: ChildProcess;
    let memory: MemoryReader;
    let folder: string;
    const said: Array<{ object: bigint; at: number[]; seen: UnitySeen }> = [];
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
            ...[o.seen.sprite.kind, ...o.seen.renderers],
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
            const [kind, object = '', ...numbers] = line.split('\t');
            if (kind !== 'at') continue;
            const [x = NaN, y = NaN, z = NaN, active, enabled, alpha = NaN] = numbers.map(Number);
            said.push({
                object: BigInt(object),
                at: [x, y, z],
                seen: {
                    active: active === 1 ? 'on' : 'off',
                    renderer: enabled === -1 ? 'none' : enabled === 1 ? 'on' : 'off',
                    alpha: Number.isNaN(alpha) ? null : Math.fround(alpha),
                },
            });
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

    it('MONO-19: every object is where, and as seen, as the engine itself says', () => {
        guardNotNull(layout, 'found above');
        const native = { kind: 'known' as const, offsets: layout.offsets };
        let reads = 0;
        const readMany = (addresses: readonly bigint[], byteLength: number) =>
            addresses.map(address => {
                reads++;
                const read = memory.read(address, byteLength);
                return read ? new Bytes(new Uint8Array(read)) : null;
            });
        expect(said.length).toBeGreaterThan(1900);
        /* the engine said every answer there is */
        for (const seen of [
            { active: 'on', renderer: 'on' },
            { active: 'off', renderer: 'on' },
            { active: 'on', renderer: 'off' },
            { active: 'on', renderer: 'none', alpha: null },
        ])
            expect(
                said.filter(s => isDeepStrictEqual({ ...s.seen, ...seen }, s.seen)).length,
            ).toBeGreaterThan(50);
        expect(said.filter(s => s.seen.alpha !== null).length).toBeGreaterThan(50);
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
            some.forEach(({ at, seen }, n) => {
                const place = answer.places[n];
                guard(place?.kind === 'at', () => JSON.stringify(place));
                expect(place.seen).toEqual(seen);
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

    it('MONO-19: every kind of renderer the engine has is known, and nothing else is one', () => {
        guard(ENGINE && layout, 'found above');
        const { renderers } = layout.offsets.seen;
        /* each class's table holds the function that says whether one is enabled, in one place */
        const enabledOf = (kind: number) =>
            guardedRead(BigInt(kind + ENABLED_IN_TABLE)).toString('hex');
        const [own = ''] = renderers.map(enabledOf);
        expect(renderers.map(enabledOf)).toEqual(renderers.map(() => own));
        const engine = fs.readFileSync(ENGINE);
        const wanted = Buffer.from(own, 'hex');
        let count = 0;
        for (let at = engine.indexOf(wanted); at >= 0; at = engine.indexOf(wanted, at + 1)) count++;
        expect(count).toBe(new Set(renderers).size);
    });

    const guardedRead = (address: bigint) => {
        const read = memory.read(address, 8);
        guardNotNull(read, 'the engine is mapped');
        return Buffer.from(read);
    };
});
