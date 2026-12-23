import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { Bytes, MAX_READ_MANY, MONO_LIMITS, type MonoAnswer, type MonoQuery } from '../index.js';
import type { GameMemory } from '../plugin/index.js';
import { loadQuickJs, PluginSandbox, SANDBOX_LIMITS } from './live-sandbox.js';
import { stillClock } from './testing/still-clock.js';

/* `readMany` and `findMono` as a plugin's code meets them, past the guest's own wrapper: a hostile
 * plugin calls `__gsHost` itself (MONO-13, MONO-14). */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const description = {
    id: 'demo',
    packs: [],
    sources: [
        {
            gameId: 'g',
            stateSchemaVersion: 2,
            capabilities: [],
            supportedBuildIds: [['abc', { region: 'any' }]],
            executableHints: [],
        },
    ],
};

/* a guest whose poll says `expr` as its location; what `expr` throws, as `refused: …` */
const guest = (expr: string) => `
    const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
    const at = (...list) => new BigUint64Array(list).buffer;
    globalThis.__gs = {
        describe: () => ${JSON.stringify(JSON.stringify(description))},
        createSession: () => true,
        poll: h => {
            let said;
            try { said = String(${expr}); } catch (e) { said = 'refused: ' + e.message; }
            return JSON.stringify({
                phase: 'in_stage', provenance: { source: 'ram', asOf: 0 }, locationId: said,
                position: null, objectives: {}, flags: {},
            });
        },
        closeSession: () => undefined,
        views: () => JSON.stringify({ facts: [], statusStrip: null, timelines: [] }),
    };
`;

function open(expr: string, over: Partial<GameMemory> = {}) {
    const lines: string[] = [];
    const reads: Array<[bigint, number]> = [];
    const memory: GameMemory = {
        buildId: 'abc',
        commandLine: [],
        moduleBase: 0n,
        /* each byte the low byte of its address; nothing at 0xbad */
        read: (address, length) => {
            reads.push([address, length]);
            return address === 0xbadn
                ? null
                : new Bytes(
                      Uint8Array.from({ length }, (_, i) => Number((address + BigInt(i)) & 0xffn)),
                  );
        },
        isValidRange: () => true,
        resolveSymbol: () => null,
        refreshMappings: () => undefined,
        ...over,
    };
    const sandbox = new PluginSandbox(quickJs, guest(expr), 'demo', {
        log: l => lines.push(l),
        now: stillClock,
    });
    const session = sandbox.module(sandbox.describe()).sources[0]?.createSession(memory);
    return { poll: () => session?.poll()?.locationId ?? null, lines, reads };
}

describe('MONO-13: readMany', () => {
    it('gives a flag for each address, then the bytes of each, zeros for the unreadable', () => {
        const { poll } = open('hex(__gsHost.readMany(h, at(0x10n, 0xbadn, 0x20n), 2))');
        expect(poll()).toBe('010001' + '1011' + '0000' + '2021');
    });

    it('takes addresses over 2^53 whole', () => {
        const { poll, reads } = open('hex(__gsHost.readMany(h, at(0xffffffffff600001n), 1))');
        expect(poll()).toBe('0101');
        expect(reads).toEqual([[0xffffffffff600001n, 1]]);
    });

    it.each([
        ['too many addresses', `new ArrayBuffer(${(MAX_READ_MANY + 1) * 8})`, 1, /over the limit/],
        ['too many bytes in all', 'new ArrayBuffer(32)', 5 * 1024 * 1024, /over the limit/],
        ['no address', 'new ArrayBuffer(0)', 1, /64-bit addresses/],
        ['half an address', 'new ArrayBuffer(12)', 1, /64-bit addresses/],
        ['no bytes', 'at(1n)', 0, /whole bytes/],
        ['less than none', 'at(1n)', -4, /whole bytes/],
        ['part of a byte', 'at(1n)', 1.5, /whole bytes/],
    ])('refuses %s, reading nothing', (_, addresses, length, why) => {
        const { poll, reads } = open(`hex(__gsHost.readMany(h, ${addresses}, ${length}))`);
        expect(poll()).toMatch(why);
        expect(reads).toEqual([]);
    });

    it('counts every byte against the read budget before it reads', () => {
        const each = SANDBOX_LIMITS.maxReadBytes / 4;
        const calls = SANDBOX_LIMITS.readBytesPerSecond / SANDBOX_LIMITS.maxReadBytes;
        const { poll, reads, lines } = open(
            `(() => { for (let i = 0; i <= ${calls}; i++) __gsHost.readMany(h, at(1n, 2n, 3n, 4n), ${each}); })()`,
            { read: (a, n) => (reads.push([a, n]), null) },
        );
        expect(poll()).toBeNull();
        expect(reads).toHaveLength(calls * 4);
        expect(lines.join('\n')).toMatch(/off until restart: read .*budget/);
    }, 60_000);
});

describe('findMono', () => {
    const query: MonoQuery = { hero: { assembly: 'Game', name: 'Hero', fields: ['health'] } };
    const asked = (text: string) => `__gsHost.findMono(h, ${JSON.stringify(text)})`;
    const answering = (answers: MonoAnswer[]) => {
        const got: MonoQuery[] = [];
        const mono = {
            find: (q: MonoQuery) => {
                got.push(q);
                const next = answers.length > 1 ? answers.shift() : answers[0];
                return next ?? { kind: 'waiting' as const, for: [] };
            },
        };
        return { got, mono };
    };

    it('passes the query and its answer', () => {
        const { got, mono } = answering([{ kind: 'refused', reason: 'no' }]);
        const { poll } = open(asked(JSON.stringify(query)), { mono });
        expect(poll()).toBe('{"kind":"refused","reason":"no"}');
        expect(got).toEqual([query]);
    });

    it.each([
        ['a query past its size', `{"a":"${'x'.repeat(MONO_LIMITS.queryChars)}"}`, /too long/],
        ['a query of another shape', '{"a":{"assembly":"/etc/passwd","name":"x"}}', /refused: /],
        ['what is not JSON', 'nope', /refused: /],
    ])('refuses %s, looking nothing up', (_, text, why) => {
        const { got, mono } = answering([]);
        expect(open(asked(text), { mono }).poll()).toMatch(why);
        expect(got).toEqual([]);
    });

    it('says so for a memory without it (an emulator)', () => {
        expect(open(asked(JSON.stringify(query))).poll()).toMatch(/only in a game read by itself/);
    });

    it('MONO-14: logs what is waited for or refused once per change, cut to 500 characters', () => {
        const many = Array.from({ length: 5 }, (_, i) => `C${i} to be used`);
        const { mono } = answering([
            { kind: 'waiting', for: many },
            { kind: 'waiting', for: many },
            { kind: 'waiting', for: ['Hero to be finished'] },
            {
                kind: 'found',
                classes: {},
                objects: { stringLength: 0, stringChars: 0, arrayLength: 0, arrayItems: 0 },
            },
            { kind: 'refused', reason: 'x'.repeat(2000) },
            { kind: 'waiting', for: Array(3).fill('y'.repeat(250)) },
        ]);
        const { poll, lines } = open(
            `(__gsHost.log(h, 'its own line ' + Math.random()), ${asked(JSON.stringify(query))})`,
            { mono },
        );
        for (let i = 0; i < 8; i++) poll();
        const said = lines.filter(l => l.includes('Mono: '));
        expect(said).toHaveLength(4);
        expect(said[0]).toContain(
            'Mono: waiting for C0 to be used; C1 to be used; C2 to be used and 2 more',
        );
        expect(said[1]).toContain('Mono: waiting for Hero to be finished');
        expect(said[2]?.match(/Mono: x+$/)?.[0]).toHaveLength(500);
        expect(said[3]?.match(/Mono: waiting for y.*$/)?.[0]).toHaveLength(500);
    });

    it('MONO-14: two lookups unanswered are each said once, not in turn for ever', () => {
        const mono = {
            find: (asked: MonoQuery): MonoAnswer => ({
                kind: 'waiting',
                for: [`${Object.keys(asked).join()} to be used`],
            }),
        };
        const other = JSON.stringify({ second: { assembly: 'Game', name: 'Map' } });
        const { poll, lines } = open(`(${asked(JSON.stringify(query))}, ${asked(other)})`, {
            mono,
        });
        for (let i = 0; i < 5; i++) poll();
        expect(lines.filter(l => l.includes('Mono: '))).toHaveLength(2);
    });
});
