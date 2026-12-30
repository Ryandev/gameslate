import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    guard,
    guardNotNull,
    monoAnswerJson,
    readMonoString,
    type MonoAnswer,
    type MonoQuery,
} from '@mabelguide/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gameMemoryOf, type MemoryReader } from '../memory.js';
import { MonoReader } from './mono-reader.js';
import { openWith } from './testing/open-with.js';

/*
 * MONO-06: each layout against the library it is for. Run by hand, since a game's Mono can't be
 * committed: UNITY_MONO_LIBRARY (the game's Mono), UNITY_MONO_MANAGED (its Managed folder) and
 * UNITY_MONO_ETC (its Mono etc folder). A program of ours starts that Mono, prints what Mono's own
 * functions say of each class, and the reader must say the same from outside.
 *
 * A Windows library runs under Proton: UNITY_MONO_HOST is then a program that takes the host's four
 * arguments and runs a Windows build of `testing/mono-host.c` with them (docs/specs/unity-mono.md).
 */
const LIBRARY = process.env.UNITY_MONO_LIBRARY;
const MANAGED = process.env.UNITY_MONO_MANAGED;
const ETC = process.env.UNITY_MONO_ETC;
const HOST = process.env.UNITY_MONO_HOST;

const STATIC = 0x10;
const CONSTANT = 0x40;
const CLASSES_A_QUERY = 32;
const QUERIES_A_SESSION = 8;
/* what a query may name (MonoQuerySchema); the compiler's odder names can't be asked for */
const ASKABLE = /^[\w.<>`$|-]{1,128}$/;
const ASKABLE_CLASS = /^(?=.{1,128}$)[\w.<>`$|-]+(\/[\w.<>`$|-]+)*$/;

interface Field {
    name: string;
    offset: number;
    flags: number;
}

interface Truth {
    assembly: string;
    namespace: string;
    name: string;
    struct: boolean;
    fields: Field[];
}

const keyOf = (assembly = '', namespace = '', name = '') => `${assembly}/${namespace}/${name}`;

describe.skipIf(!LIBRARY || !MANAGED || !ETC)("a game's own Mono", () => {
    let host: ChildProcess;
    let memory: MemoryReader;
    let folder: string;
    const classes: Truth[] = [];
    const unused: Truth[] = [];
    const later: Truth[] = [];
    const inherits: Truth[] = [];
    const kinds = new Map(Object.entries({ class: classes, unused, later, inherits }));
    const statics = new Map<string, bigint>();
    let text = 0n;
    let numbers = 0n;

    function take(line: string): void {
        const [kind, ...rest] = line.split('\t');
        if (kind === 'objects') [text, numbers] = [BigInt(rest[0] ?? 0), BigInt(rest[1] ?? 0)];
        if (kind === 'statics') statics.set(keyOf(...rest.slice(0, 3)), BigInt(rest[3] ?? 0));
        const listed = kinds.get(kind ?? '');
        if (!listed) return;
        const [assembly = '', namespace = '', name = '', struct, ...fields] = rest;
        listed.push({
            assembly,
            namespace,
            name,
            struct: struct === '1',
            fields: fields.map(f => {
                const [field = '', offset, flags] = f.split(' ');
                return { name: field, offset: Number(offset), flags: Number(flags) };
            }),
        });
    }

    /* what the host says up to its next `ready` */
    const hear = (child: ChildProcess) =>
        new Promise<void>((resolve, reject) => {
            let said = '';
            child.once('exit', code => reject(new Error(`the host ended with ${code}`)));
            child.stdout?.on('data', function listen(chunk: Buffer) {
                said += chunk.toString();
                if (!said.endsWith('ready\n')) return;
                child.stdout?.off('data', listen);
                said.split('\n').forEach(take);
                resolve();
            });
        });

    function hostProgram(): string {
        if (HOST) return HOST;
        const program = path.join(folder, 'mono-host');
        const source = path.join(import.meta.dirname, 'testing', 'mono-host.c');
        execFileSync('cc', ['-o', program, source, '-ldl']);
        return program;
    }

    beforeAll(async () => {
        guard(LIBRARY && MANAGED && ETC, 'the three variables are set');
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-host-'));
        const version = LIBRARY.includes('bdwgc') ? 'v4.0.30319' : 'v2.0.50727';
        const child = spawn(hostProgram(), [LIBRARY, MANAGED, ETC, version], {
            stdio: ['pipe', 'pipe', 'inherit'],
        });
        host = child;
        await hear(child);
        guardNotNull(child.pid, 'the host runs');
        const opened = openWith(path.basename(LIBRARY), child.pid);
        guardNotNull(opened, 'the host can be read');
        memory = opened;
    }, 120_000);

    afterAll(() => {
        memory.close();
        host.stdin?.end();
        fs.rmSync(folder, { recursive: true });
    });

    const isStatic = (f: Field) => (f.flags & STATIC) !== 0;
    const askFor = (c: Truth): MonoQuery[string] => ({
        assembly: c.assembly,
        ...(c.namespace ? { namespace: c.namespace } : {}),
        name: c.name,
        fields: c.fields.filter(f => !isStatic(f) && ASKABLE.test(f.name)).map(f => f.name),
        statics: statics.get(keyOf(c.assembly, c.namespace, c.name))
            ? c.fields
                  .filter(f => isStatic(f) && !(f.flags & CONSTANT) && f.offset >= 0)
                  .filter(f => ASKABLE.test(f.name))
                  .map(f => f.name)
            : [],
    });
    const askable = (c: Truth) =>
        ASKABLE_CLASS.test(c.name) &&
        (c.namespace === '' || ASKABLE.test(c.namespace)) &&
        c.fields.length <= 64;

    function* answers(all: readonly Truth[]): Generator<[Truth[], MonoAnswer]> {
        let reader = new MonoReader(memory);
        for (let i = 0; i * CLASSES_A_QUERY < all.length; i++) {
            if (i % QUERIES_A_SESSION === 0) reader = new MonoReader(memory);
            const some = all.slice(i * CLASSES_A_QUERY, (i + 1) * CLASSES_A_QUERY);
            const query = Object.fromEntries(some.map((c, n) => [`c${n}`, askFor(c)]));
            let answer = reader.find(query);
            for (let n = 0; n < 1000 && monoAnswerJson(answer).includes('still looking'); n++)
                answer = reader.find(query);
            yield [some, answer];
        }
    }

    it('MONO-06, MONO-17: every class has the fields and statics Mono says, where it says', () => {
        const all = classes.filter(c => askable(c) && !c.struct && c.name !== 'Enum');
        expect(all.length).toBeGreaterThan(500);
        /* MONO-17: those inside others among them, some of one name in several */
        const nested = all.filter(c => c.name.includes('/')).map(c => c.name);
        expect(nested.length).toBeGreaterThan(500);
        const last = new Set(nested.map(name => name.slice(name.lastIndexOf('/') + 1)));
        expect(last.size).toBeLessThan(nested.length);
        expect(nested.some(name => name.split('/').length > 2)).toBe(true);
        let [fields, addresses] = [0, 0];
        for (const [some, answer] of answers(all)) {
            guard(answer.kind === 'found', () => monoAnswerJson(answer));
            some.forEach((c, n) => {
                const base = statics.get(keyOf(c.assembly, c.namespace, c.name)) ?? 0n;
                const wanted = askFor(c);
                const at = (names: readonly string[] = [], isWanted: (f: Field) => boolean) =>
                    c.fields.filter(f => names.includes(f.name) && isWanted(f));
                const inObject = at(wanted.fields, f => !isStatic(f));
                const own = at(wanted.statics, isStatic);
                expect(answer.classes[`c${n}`], c.name).toEqual({
                    fields: Object.fromEntries(inObject.map(f => [f.name, f.offset])),
                    statics: Object.fromEntries(own.map(f => [f.name, base + BigInt(f.offset)])),
                });
                fields += inObject.length;
                addresses += own.length;
            });
        }
        expect(fields).toBeGreaterThan(1000);
        expect(addresses).toBeGreaterThan(100);
    }, 300_000);

    it('MONO-06: a field from a parent made from a generic class is where Mono says', () => {
        const all = inherits
            .filter(c => askable({ ...c, fields: [] }))
            .map(c => {
                /* the class's own first, then its nearest parent's: the first of a name is the one */
                const own = classes.find(
                    o =>
                        keyOf(o.assembly, o.namespace, o.name) ===
                        keyOf(c.assembly, c.namespace, c.name),
                );
                const taken = new Set(own?.fields.map(f => f.name));
                const free = c.fields.filter(f => !taken.has(f.name) && taken.add(f.name));
                return { ...c, fields: free.filter(f => !isStatic(f)).slice(0, 64) };
            });
        let fields = 0;
        for (const [some, answer] of answers(all)) {
            guard(answer.kind === 'found', () => monoAnswerJson(answer));
            some.forEach((c, n) => {
                const wanted = c.fields.filter(f => ASKABLE.test(f.name));
                expect(answer.classes[`c${n}`]?.fields, c.name).toEqual(
                    Object.fromEntries(wanted.map(f => [f.name, f.offset])),
                );
                fields += wanted.length;
            });
        }
        expect(fields).toBeGreaterThan(5);
    }, 300_000);

    it('MONO-06: a class looked at before it is set up has the right statics after', async () => {
        const wanted = (c: Truth) => {
            const held = c.fields.filter(f => isStatic(f) && !(f.flags & CONSTANT));
            return { ...askFor(c), statics: held.map(f => f.name).filter(n => ASKABLE.test(n)) };
        };
        const settle = (reader: MonoReader, c: Truth) => {
            const query: MonoQuery = { c: wanted(c) };
            let answer = reader.find(query);
            for (let n = 0; n < 1000 && monoAnswerJson(answer).includes('still looking'); n++)
                answer = reader.find(query);
            return answer;
        };
        /* each with the reader that saw it before; one another class set up already is no test of this */
        const some = later
            .filter(
                c => askable(c) && !c.struct && c.name !== 'Enum' && wanted(c).statics.length > 0,
            )
            .map(c => ({ c, reader: new MonoReader(memory) }))
            .filter(({ c, reader }) => monoAnswerJson(settle(reader, c)).includes('to be set up'));
        const heard = hear(host);
        host.stdin?.write('\n');
        await heard;
        let found = 0;
        for (const { c, reader } of some) {
            const answer = settle(reader, c);
            if (answer.kind === 'refused') {
                /* Mono marks such a field only as it sets the class up */
                guard(answer.reason.includes('kept once per thread'), answer.reason);
                continue;
            }
            guard(answer.kind === 'found', () => monoAnswerJson(answer));
            const base = statics.get(keyOf('later', c.namespace, c.name));
            guardNotNull(base, 'the host set it up');
            const at = (name: string) => c.fields.find(f => f.name === name)?.offset ?? NaN;
            expect(answer.classes.c?.statics, c.name).toEqual(
                Object.fromEntries(wanted(c).statics.map(f => [f, base + BigInt(at(f))])),
            );
            found++;
        }
        expect(found).toBeGreaterThan(5);
    }, 300_000);

    it('MONO-06: a struct is refused, and a class Mono only listed is waited for', () => {
        const struct = classes.find(c => c.struct && askable(c));
        guardNotNull(struct, 'the assemblies have a struct');
        for (const [, answer] of answers([struct])) expect(answer.kind).toBe('refused');
        const said = [...answers(unused.filter(askable))].map(([, a]) => monoAnswerJson(a));
        expect(said.join('\n')).toContain('to be finished');
    }, 300_000);

    it("MONO-06: a string's and an array's length and contents are where the layout says", () => {
        const corlib: MonoQuery = {
            text: { assembly: 'mscorlib', namespace: 'System', name: 'String' },
        };
        const reader = new MonoReader(memory);
        let answer = reader.find(corlib);
        /* so many looks at most: a wrong layout waits for ever */
        for (let n = 0; n < 1000 && answer.kind === 'waiting'; n++) answer = reader.find(corlib);
        guard(answer.kind === 'found', () => monoAnswerJson(answer));
        const { objects } = answer;
        const game = gameMemoryOf(memory);
        expect(readMonoString(game, text, objects, 20)).toBe('Known text');
        expect(memory.read(numbers + BigInt(objects.arrayLength), 4)?.readInt32LE()).toBe(3);
        const items = memory.read(numbers + BigInt(objects.arrayItems), 12);
        expect([0, 4, 8].map(at => items?.readInt32LE(at))).toEqual([70, 71, 72]);
    }, 300_000);
});
