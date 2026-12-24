import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MONO_LAYOUTS, UNITY_6000_0_STRUCTS, type MonoStructs } from './mono-layouts.js';

/*
 * MONO-16: what the compiler makes of Unity's own Mono source (docs/specs/unity-mono.md, "From
 * Unity's source"). Run by hand, since the source isn't in the repo: UNITY_MONO_SOURCE_OLD is a
 * checkout of the `unity-2017.4` branch, UNITY_MONO_SOURCE_6000 one of a `6000.0.x` tag. The old one
 * proves the method: its layout was measured on the game's library, and the source must say the same.
 */
const OLD = process.env.UNITY_MONO_SOURCE_OLD;
const NEW = process.env.UNITY_MONO_SOURCE_6000;

const OURS = path.join(import.meta.dirname, 'testing', 'mono-source');

function structsIn(checkout: string, eglib: string, flags: readonly string[]): unknown {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-source-'));
    try {
        const program = path.join(folder, 'structs');
        const from = [OURS, checkout, path.join(checkout, 'mono'), path.join(checkout, eglib)];
        const include = from.map(dir => `-I${dir}`);
        const source = path.join(OURS, 'structs.c');
        execFileSync('cc', ['-w', ...flags, ...include, '-o', program, source]);
        return JSON.parse(execFileSync(program, { encoding: 'utf8' }));
    } finally {
        fs.rmSync(folder, { recursive: true });
    }
}

describe("MONO-16: Unity's Mono source, compiled", () => {
    it.skipIf(!OLD)('gives what was measured on the library of Unity 2017.4', () => {
        const measured = MONO_LAYOUTS.find(l => l.library === 'libmono.so');
        const said = structsIn(OLD ?? '', 'eglib/src', ['-DOLD_MONO']);
        expect(measured).toMatchObject(said as MonoStructs);
        /* nothing of it left out: the other four are the library's, not the source's */
        expect(Object.keys(measured ?? {}).sort()).toEqual(
            [
                ...Object.keys(said as MonoStructs),
                'unity',
                'library',
                'identity',
                'assemblyList',
            ].sort(),
        );
    });

    it.skipIf(!NEW)('gives the structs of Unity 6000.0', () => {
        expect(structsIn(NEW ?? '', 'mono/eglib', [])).toEqual(UNITY_6000_0_STRUCTS);
    });
});
