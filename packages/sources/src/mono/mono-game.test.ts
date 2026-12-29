import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import {
    guard,
    guardNotNull,
    monoAnswerJson,
    MonoQuerySchema,
    readMonoString,
    type MonoAnswer,
    type MonoQuery,
} from '@gameslate/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { gameMemoryOf, type MemoryReader } from '../memory.js';
import { MonoReader } from './mono-reader.js';
import { openWith } from './testing/open-with.js';

/*
 * MONO-29: a layout against a running game. Run by hand, with UNITY_MONO_GAME naming a file that says
 * how to start a copy of the game and what its screen shows (docs/specs/unity-mono.md, "On a running
 * game"). It starts the game itself, since Linux lets a process read only what it started.
 */
const SPEC = process.env.UNITY_MONO_GAME;

const ReadSchema = z.object({
    /** `key.name` of the query: a static, then a field of what each step before it points to */
    path: z.array(z.string()).min(1),
    as: z.enum(['string', 'int32', 'floats']),
    want: z.union([z.string(), z.number(), z.array(z.number())]),
});
const SpecSchema = z.object({
    command: z.array(z.string()).min(1),
    library: z.string(),
    /** a file of the assembly's classes by its own metadata: assembly, namespace, name, by tabs */
    classes: z.string(),
    query: MonoQuerySchema,
    reads: z.record(z.string(), ReadSchema),
    waitMs: z.number(),
});
type Read = z.infer<typeof ReadSchema>;
type Found = Extract<MonoAnswer, { kind: 'found' }>;

const LOOK_EVERY_MS = 500;
const pause = () => new Promise(resolve => setTimeout(resolve, LOOK_EVERY_MS));

/* where a path's last step is kept, or null while something on the way isn't there */
function placeOf(memory: MemoryReader, { classes }: Found, path: readonly string[]): bigint | null {
    let at = 0n;
    for (const [i, step] of path.entries()) {
        const [key = '', name = ''] = step.split('.');
        const found = classes[key];
        guardNotNull(found, `the query has no ${key}`);
        if (i === 0) {
            const place = found.statics[name];
            guardNotNull(place, `the query has no static ${step}`);
            at = place;
            continue;
        }
        const offset = found.fields[name];
        guardNotNull(offset, `the query has no field ${step}`);
        const object = memory.read(at, 8)?.readBigUInt64LE() ?? 0n;
        if (object === 0n) return null;
        at = object + BigInt(offset);
    }
    return at;
}

/* what is there now: null is "not yet" */
function valueAt(memory: MemoryReader, found: Found, read: Read): unknown {
    const place = placeOf(memory, found, read.path);
    if (place === null) return null;
    if (read.as === 'int32') return memory.read(place, 4)?.readInt32LE() ?? null;
    const object = memory.read(place, 8)?.readBigUInt64LE() ?? 0n;
    if (object === 0n) return null;
    if (read.as === 'string')
        return readMonoString(gameMemoryOf(memory), object, found.objects, 200);
    guard(Array.isArray(read.want), 'floats are wanted as a list');
    const bytes = memory.read(object + BigInt(found.objects.arrayItems), read.want.length * 4);
    /* to a hundredth, as a spec gives them */
    return bytes && read.want.map((_, n) => Math.round(bytes.readFloatLE(n * 4) * 100) / 100);
}

describe.skipIf(!SPEC)('MONO-29: a running game', () => {
    let spec: z.infer<typeof SpecSchema>;
    let game: ChildProcess;
    let memory: MemoryReader;
    /* for whoever runs it: a pass prints nothing else of what was read */
    const say = (line: string) => process.stdout.write(`${line}\n`);

    beforeAll(async () => {
        guard(SPEC, 'the variable is set');
        spec = SpecSchema.parse(JSON.parse(fs.readFileSync(SPEC, 'utf8')));
        const [program = '', ...args] = spec.command;
        game = spawn(program, args, { stdio: 'inherit' });
        let opened: MemoryReader | null = null;
        for (let i = 0; i < 240 && opened === null; i++) {
            guard(game.exitCode === null && game.pid !== undefined, 'the game runs');
            opened = openWith(spec.library, game.pid);
            if (opened === null) await pause();
        }
        guardNotNull(opened, 'the game loaded its Mono');
        memory = opened;
    }, 150_000);

    afterAll(() => {
        memory.close();
        game.kill();
    });

    it('is waited for as it starts, then says what its screen shows', async () => {
        const reader = new MonoReader(memory);
        const kinds: string[] = [];
        let last = '';
        const heard = (line: string) => {
            if (line !== last) say(line);
            last = line;
        };
        let seen: Record<string, unknown> = {};
        const want = Object.fromEntries(Object.entries(spec.reads).map(([n, r]) => [n, r.want]));
        for (const end = Date.now() + spec.waitMs; Date.now() < end; await pause()) {
            const answer = reader.find(spec.query);
            if (kinds.at(-1) !== answer.kind) kinds.push(answer.kind);
            guard(answer.kind !== 'refused', () => monoAnswerJson(answer));
            if (answer.kind !== 'found') {
                heard(monoAnswerJson(answer));
                continue;
            }
            /* the game's heap grows as it plays: a plugin does this too when a pointer isn't mapped */
            memory.refreshMappings();
            seen = Object.fromEntries(
                Object.entries(spec.reads).map(([n, r]) => [n, valueAt(memory, answer, r)]),
            );
            heard(JSON.stringify(seen));
            if (JSON.stringify(seen) === JSON.stringify(want)) break;
        }
        expect(kinds).toEqual(['waiting', 'found']);
        expect(seen).toEqual(want);
    }, 900_000);

    it('lists every class its own metadata has', () => {
        const all = fs
            .readFileSync(spec.classes, 'utf8')
            .split('\n')
            .map(line => line.split('\t'));
        let [asked, listed] = [0, 0];
        for (const [assembly = '', namespace = '', name = ''] of all) {
            const query: MonoQuery = {
                it: { assembly, ...(namespace ? { namespace } : {}), name },
            };
            if (!MonoQuerySchema.safeParse(query).success) continue;
            asked++;
            const reader = new MonoReader(memory);
            let said = '';
            for (let n = 0; n < 1000; n++) {
                said = monoAnswerJson(reader.find(query));
                if (!said.includes('still looking')) break;
            }
            /* a struct is refused and an unfinished class waited for, each once it is found */
            if (/"kind":"found"|is a struct|to be finished/.test(said)) listed++;
        }
        say(`${listed} of ${asked} classes asked for, of ${all.length} there are`);
        expect(asked).toBeGreaterThan(1000);
        expect(listed).toBe(asked);
    }, 600_000);
});
