import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import {
    guard,
    guardNotNull,
    monoAnswerJson,
    MonoQuerySchema,
    readMonoString,
    type MonoAnswer,
} from '@mabelguide/sdk';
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

/*
 * How many of `names` the reader's answers show to be listed. An unfinished class is waited for by the
 * name asked, though another class with the same last part may be the unfinished one: that says the
 * class is listed only where no other has its last part, and is `unsure` for the rest.
 */
function tally(names: readonly string[], answerTo: (index: number) => string) {
    const lastPart = (name: string) => name.slice(name.lastIndexOf('/') + 1);
    const having = new Map<string, number>();
    for (const name of names) having.set(lastPart(name), (having.get(lastPart(name)) ?? 0) + 1);
    const counts = { listed: 0, unsure: 0, missing: 0 };
    for (const [index, name] of names.entries()) {
        const said = answerTo(index);
        /* a struct is refused, once it is found */
        if (/"kind":"found"|is a struct/.test(said)) counts.listed++;
        else if (!said.includes('to be finished')) counts.missing++;
        else if (having.get(lastPart(name)) === 1) counts.listed++;
        else counts.unsure++;
    }
    return counts;
}

it('MONO-29: an unfinished class counts as listed only when no other has its last part', () => {
    const waiting = (name: string, what: string) => `{"kind":"waiting","for":["${name} ${what}"]}`;
    const said = new Map([
        ['Hero', '{"kind":"found"}'],
        ['Point', '{"kind":"refused","reason":"Point is a struct"}'],
        ['Boss', waiting('Boss', 'to be finished')],
        ['Arena/State', waiting('Arena/State', 'to be finished')],
        ['Door/State', waiting('Door/State', 'to be finished')],
        ['Ghost', waiting('Ghost', 'to be used')],
    ]);
    const names = [...said.keys()];
    expect(tally(names, index => said.get(names[index] ?? '') ?? '')).toEqual({
        listed: 3,
        unsure: 2,
        missing: 1,
    });
});

describe.skipIf(!SPEC)('MONO-29: a running game', () => {
    let spec: z.infer<typeof SpecSchema>;
    let game: ChildProcess | undefined;
    let memory: MemoryReader | undefined;
    const opened = (): MemoryReader => {
        guardNotNull(memory, 'the game was opened');
        return memory;
    };
    /* for whoever runs it: a pass prints nothing else of what was read */
    const say = (line: string) => process.stdout.write(`${line}\n`);

    beforeAll(async () => {
        guard(SPEC, 'the variable is set');
        spec = SpecSchema.parse(JSON.parse(fs.readFileSync(SPEC, 'utf8')));
        const [program = '', ...args] = spec.command;
        const started = spawn(program, args, { stdio: 'inherit' });
        game = started;
        for (let i = 0; i < 240 && memory === undefined; i++) {
            guard(started.exitCode === null && started.pid !== undefined, 'the game runs');
            memory = openWith(spec.library, started.pid) ?? undefined;
            if (memory === undefined) await pause();
        }
        guardNotNull(memory, 'the game loaded its Mono');
    }, 150_000);

    afterAll(() => {
        /* the game first, and whatever the setup got to: none may be left running */
        game?.kill();
        memory?.close();
    });

    it('is waited for as it starts, then says what its screen shows', async () => {
        const memory = opened();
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
        const memory = opened();
        const all = fs
            .readFileSync(spec.classes, 'utf8')
            .split('\n')
            .map(line => line.split('\t'));
        const asked = all.flatMap(([assembly = '', namespace = '', name = '']) => {
            const it = { assembly, ...(namespace ? { namespace } : {}), name };
            return MonoQuerySchema.safeParse({ it }).success ? [it] : [];
        });
        const answerTo = (index: number) => {
            const it = asked[index];
            guardNotNull(it, 'only a class asked for');
            const reader = new MonoReader(memory);
            let said = '';
            for (let n = 0; n < 1000; n++) {
                said = monoAnswerJson(reader.find({ it }));
                if (!said.includes('still looking')) break;
            }
            return said;
        };
        const counts = tally(
            asked.map(({ name }) => name),
            answerTo,
        );
        say(`${JSON.stringify(counts)} of ${asked.length} asked for, of ${all.length} there are`);
        expect(asked.length).toBeGreaterThan(1000);
        expect(counts.missing).toBe(0);
    }, 600_000);
});
