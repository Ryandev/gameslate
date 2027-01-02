import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { Bytes, type GameState } from '../index.js';
import type { GameMemory } from '../plugin/index.js';
import {
    GameStateSchema,
    HOST_HOOKS,
    MAX_PLUGIN_SAID_CHARS,
    plainPluginText,
    ProblemRecordSchema,
    schemaPathShape,
    type PluginProblem,
} from '../index.js';
import { loadQuickJs, PluginSandbox, SANDBOX_LIMITS } from './live-sandbox.js';
import type { SandboxCall } from './sandbox-problems.js';
import { stillClock } from './testing/still-clock.js';

/*
 * Problem records from the live sandbox (docs/specs/reports.md): the core classifies a plugin's
 * failure itself, and keeps nothing of the plugin's text. Each guest here is hostile: its error
 * text, stack and keys carry a fake secret and a home path, and none may reach a record.
 */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const SECRET = 'SteamTicket-c2VjcmV0';
const HOME = '/home/user/.steam/config';

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

const description = {
    id: 'demo',
    packs: [],
    sources: [
        {
            gameId: 'g',
            stateSchemaVersion: 2,
            capabilities: ['location'],
            supportedBuildIds: [['abc', { region: 'any' }]],
            executableHints: ['game'],
        },
    ],
};

/* A guest whose poll runs `pollBody`, after `lines` blank lines so its frames have room. */
function guest(pollBody: string, viewsBody = 'return "{}";'): string {
    return `${'\n'.repeat(50)}
        const sessions = {};
        globalThis.__gs = {
            describe: () => ${JSON.stringify(JSON.stringify(description))},
            createSession: (gameId, h, info) => { sessions[h] = JSON.parse(info); return true; },
            poll: h => { const mem = sessions[h]; ${pollBody} },
            closeSession: h => { delete sessions[h]; },
            views: () => { ${viewsBody} },
        };
    `;
}

const memory = (): GameMemory => ({
    buildId: 'abc',
    commandLine: ['game'],
    moduleBase: 0x400000n,
    read: (_address, length) => new Bytes(new Uint8Array(length)),
    isValidRange: () => true,
    resolveSymbol: () => null,
    refreshMappings: () => undefined,
    scan: () => null,
});

const okState = `return JSON.stringify(${JSON.stringify(state)});`;

/* the ten 16 MB reads took up to 9 s in a loaded check, and an 8 MB answer up to 4 s: room, not
 * a budget */
const HEAVY_CALL_TIMEOUT_MS = 60_000;

/* Polls the guest `times` times; the problems it recorded and whether it was switched off. */
function run(code: string, times = 1, now: () => number = stillClock) {
    const problems: PluginProblem[] = [];
    const said: Array<string | undefined> = [];
    const calls: SandboxCall[] = [];
    const lines: string[] = [];
    const sandbox = new PluginSandbox(quickJs, code, 'demo', {
        log: l => lines.push(l),
        onProblem: (p, words, call) => {
            problems.push(p);
            said.push(words);
            calls.push(call);
        },
        now,
    });
    const [source] = sandbox.module(sandbox.describe()).sources;
    const session = source?.createSession(memory());
    const states = Array.from({ length: times }, () => session?.poll());
    return { problems, said, calls, lines, states, sandbox };
}

/* the problems a pack's views recorded when they return what `viewsBody` returns, and the calls
 * each was told in */
function viewsProblems(viewsBody: string, calls: SandboxCall[] = []): PluginProblem[] {
    const pack = {
        id: 'g',
        title: 'G',
        world: { unitsPerMeter: 1 },
        catalogue: {
            items: [],
            counters: [],
            flagSets: [],
            inventoryLayouts: [],
            missions: [],
            collectibles: [],
            reference: [],
            chips: [],
            pinRules: [],
        },
    };
    const problems: PluginProblem[] = [];
    const code = guest(okState, viewsBody).replace(
        JSON.stringify(JSON.stringify(description)),
        JSON.stringify(JSON.stringify({ ...description, packs: [pack] })),
    );
    const sandbox = new PluginSandbox(quickJs, code, 'demo', {
        log: () => undefined,
        onProblem: (p, _words, call) => {
            problems.push(p);
            calls.push(call);
        },
        now: stillClock,
    });
    const [p] = sandbox.module(sandbox.describe()).packs;
    expect(() =>
        p?.describeState?.(state, {
            missionLabels: {},
            locationNames: {},
            locationName: () => undefined,
            missionTitle: id => id,
            stepText: (_m, s) => s,
        }),
    ).toThrow();
    return problems;
}

/* everything a record could carry out, as one string to search */
const asText = (problems: readonly PluginProblem[]) => JSON.stringify(problems);

describe('problem records from the live sandbox', () => {
    it("REPORTS-26: the message the plugin threw with goes beside the record, never in it; the core's own faults carry none", () => {
        const thrown = run(guest(`throw new Error(${JSON.stringify(`${SECRET} ${HOME}`)});`));
        expect(thrown.said).toEqual([`${SECRET} ${HOME}`]);
        expect(asText(thrown.problems)).not.toContain(SECRET);
        /* a thrown non-Error is its words too */
        expect(run(guest(`throw 'plain words';`)).said).toEqual(['plain words']);
        /* an invalid state is the core's finding: nothing the plugin said */
        const invalid = run(guest(`return JSON.stringify({ phase: 'nonsense' });`));
        expect(invalid.problems.map(p => p.kind)).toEqual(['invalid-state']);
        expect(invalid.said).toEqual([undefined]);
    });

    it.each([
        ['an endless loop (the engine says "interrupted")', 'for (;;) {}', 'over-time'],
        [
            'recursion past the stack (the engine says so)',
            'const r = n => r(n + 1) + 1; return r(0);',
            'stack-overflow',
        ],
        [
            "a refused hook whose error the plugin rethrew (the core's words in it)",
            `try { __gsHost.scan(h, "x"); } catch (e) { throw new Error(e.message); }`,
            'refused-hook-call',
        ],
        ['a thrown object with no message', 'throw {};', 'threw'],
        ['a thrown undefined', 'throw undefined;', 'threw'],
        [
            'a thrown Error whose message is not text',
            'const e = new Error(); e.message = 42; throw e;',
            'threw',
        ],
    ])("REPORTS-26: %s carries no words of the plugin's", (_what, body, kind) => {
        let clock = 0;
        const { problems, said } = run(guest(body), 1, () => ++clock);
        expect(problems.map(p => p.kind)).toEqual([kind]);
        expect(said).toEqual([undefined]);
    });

    it('REPORTS-26: a throw after running past twice its budget is over time, and keeps its words', () => {
        let clock = 0;
        let slow = false;
        const said: Array<string | undefined> = [];
        const sandbox = new PluginSandbox(
            quickJs,
            guest('throw new Error("too slow, sorry");'),
            'demo',
            {
                log: () => undefined,
                onProblem: (_p, words) => said.push(words),
                now: () => (slow ? (clock += 2 * SANDBOX_LIMITS.pollMs) : clock),
            },
        );
        const session = sandbox.module(sandbox.describe()).sources[0]?.createSession(memory());
        slow = true;
        session?.poll();
        expect(said).toEqual(['too slow, sorry']);
    });

    it('REPORTS-09: keeps neither the message nor the stack of a hostile thrown object, and one line at most', () => {
        const forged = Array.from(
            { length: 500 },
            (_, i) => `    at ${SECRET} (demo/live.js:${i + 2})`,
        ).join('\n');
        const { problems } = run(
            guest(
                `throw { message: ${JSON.stringify(`${SECRET} ${HOME}`)}, stack: ${JSON.stringify(`    at ${SECRET} (demo/live.js:7)\n${forged}`)} };`,
            ),
        );
        expect(problems).toEqual([{ kind: 'threw', gameId: 'g', buildId: 'abc', line: 7 }]);
        expect(asText(problems)).not.toContain(SECRET);
        expect(asText(problems)).not.toContain('/home/');
    });

    it("REPORTS-08: keeps the top frame's line only when it is in the plugin's own file and within it", () => {
        const frame = (at: string) =>
            run(guest(`const e = new Error('x'); e.stack = ${JSON.stringify(at)}; throw e;`))
                .problems[0];
        expect(frame('    at f (other/live.js:7)')).not.toHaveProperty('line');
        expect(frame('    at f (demo/live.js:999999)')).not.toHaveProperty('line');
        expect(frame('    at f (demo/live.js:0)')).not.toHaveProperty('line');
        expect(frame('    at f (demo/live.js)')).not.toHaveProperty('line');
        expect(frame('Error: x (demo/live.js:7)')).not.toHaveProperty('line');
        expect(frame('    at f (demo/live.js:7)')).toMatchObject({ line: 7 });
        /* within a padded bundle, but past what a record may carry */
        const padded = guest(
            `const e = new Error('x'); e.stack = '    at f (demo/live.js:70000)'; throw e;`,
        ).replace('\n', '\n'.repeat(70_001));
        expect(run(padded).problems[0]).not.toHaveProperty('line');
        /* a real throw in a named function: the engine's frame, its line in the bundle (QuickJS
         * gives an anonymous function's frame no line) */
        const real = run(guest('function decodeIt() {\n return null.x;\n}\n return decodeIt();'))
            .problems[0];
        expect(real?.line).toBeGreaterThan(50);
    });

    it('REPORTS-08: a plugin record has no field for a time or a count', () => {
        const record = {
            source: 'plugin',
            plugin: { id: 'demo', version: '1.0.0', sdkApi: 5 },
            problem: { kind: 'threw' },
        };
        expect(ProblemRecordSchema.safeParse(record).success).toBe(true);
        for (const extra of [{ count: 2 }, { at: 1765900000000 }, { message: SECRET }]) {
            expect(ProblemRecordSchema.safeParse({ ...record, ...extra }).success).toBe(false);
            expect(
                ProblemRecordSchema.safeParse({ ...record, problem: { kind: 'threw', ...extra } })
                    .success,
            ).toBe(false);
        }
    });

    it('REPORTS-07: a record has no field for text: kinds, hooks and ids are closed or patterned', () => {
        const plugin = { id: 'demo', version: '1.0.0', sdkApi: 5 };
        const bad = [
            { kind: 'out of memory' },
            { kind: 'threw', hook: `__gsHost.${SECRET}` },
            { kind: 'threw', gameId: `${SECRET} ${HOME}` },
            { kind: 'threw', buildId: HOME },
            { kind: 'invalid-state', path: `counters.${HOME}` },
            { kind: 'threw', line: 1.5 },
        ];
        for (const problem of bad) {
            expect(
                ProblemRecordSchema.safeParse({ source: 'plugin', plugin, problem }).success,
            ).toBe(false);
        }
        expect(
            ProblemRecordSchema.safeParse({
                source: 'page',
                kind: 'uncaught-error',
                script: '../x.js',
            }).success,
        ).toBe(false);
        expect(
            ProblemRecordSchema.safeParse({
                source: 'reader',
                kind: 'game-not-identified',
                reason: 'no-plugin',
                console: 'C:\\Users\\tester',
            }).success,
        ).toBe(false);
    });

    it('REPORTS-07: every hook the live sandbox installs is one a record can name', () => {
        const names = run(
            guest(
                `return JSON.stringify({ ...${JSON.stringify(state)}, inventory: [...Object.keys(__gsHost).map(k => '__gsHost.' + k), ...Object.keys(__gsWasm).map(k => '__gsWasm.' + k)] });`,
            ),
        ).states[0]?.inventory;
        expect(names?.sort()).toEqual([...HOST_HOOKS].sort());
    });

    it.each([
        ['an Error saying "out of memory"', 'throw new Error("out of memory");'],
        ['an Error saying "interrupted"', 'throw new Error("interrupted");'],
        [
            'a plain object named like the engine',
            'throw { name: "InternalError", message: "out of memory" };',
        ],
    ])('REPORTS-10: takes %s as a throw, and leaves the plugin on', (_what, body) => {
        const { problems, states } = run(
            guest(`if (!mem.once) { mem.once = 1; ${body} } ${okState}`),
            2,
        );
        expect(problems.map(p => p.kind)).toEqual(['threw']);
        expect(states[1]?.locationId).toBe('here');
    });

    it('REPORTS-10: an endless loop is over time, by the interrupt it fired', () => {
        let clock = 0;
        const { problems, states } = run(guest('for (;;) {}'), 2, () => ++clock);
        expect(problems).toEqual([{ kind: 'over-time', gameId: 'g', buildId: 'abc' }]);
        /* switched off: the second poll records nothing new */
        expect(states).toEqual([null, null]);
    });

    it('REPORTS-10: a call that returns but ran past twice its budget is over time', () => {
        /* the clock jumps only during the poll, so the call ends past twice its budget */
        let clock = 0;
        let slow = false;
        const problems: PluginProblem[] = [];
        const sandbox = new PluginSandbox(quickJs, guest(okState), 'demo', {
            log: () => undefined,
            onProblem: p => problems.push(p),
            now: () => (slow ? (clock += 2 * SANDBOX_LIMITS.pollMs) : clock),
        });
        const session = sandbox.module(sandbox.describe()).sources[0]?.createSession(memory());
        slow = true;
        /* its state came too late, and is dropped (REPORTS-53) */
        expect(session?.poll()).toBeNull();
        expect(problems).toEqual([{ kind: 'over-time', gameId: 'g', buildId: 'abc' }]);
    });

    it('REPORTS-10: a call that throws after running past twice its budget is one over-time record', () => {
        let clock = 0;
        let slow = false;
        const problems: PluginProblem[] = [];
        const sandbox = new PluginSandbox(quickJs, guest('throw new Error("x");'), 'demo', {
            log: () => undefined,
            onProblem: p => problems.push(p),
            now: () => (slow ? (clock += 2 * SANDBOX_LIMITS.pollMs) : clock),
        });
        const session = sandbox.module(sandbox.describe()).sources[0]?.createSession(memory());
        slow = true;
        session?.poll();
        expect(problems.map(p => p.kind)).toEqual(['over-time']);
    });

    it(
        'REPORTS-10: a read budget broken before an endless loop is over the read budget',
        () => {
            let clock = 0;
            const big = SANDBOX_LIMITS.maxReadBytes;
            const { problems } = run(
                guest(
                    `try { for (let i = 0; i < 10; i++) __gsHost.read(h, "0", ${big}); } catch (e) {} for (;;) {}`,
                ),
                1,
                () => ++clock,
            );
            expect(problems.map(p => p.kind)).toEqual(['over-read-budget']);
        },
        HEAVY_CALL_TIMEOUT_MS,
    );

    it("REPORTS-10: the engine's error with a message the table doesn't hold is a throw, and recorded", () => {
        for (const message of ['toString', 'constructor', '__proto__']) {
            const { problems } = run(guest(`throw new InternalError(${JSON.stringify(message)});`));
            expect(problems.map(p => p.kind)).toEqual(['threw']);
        }
    });

    it("REPORTS-10: the host's stack running out inside a hook is a stack overflow, and switches the plugin off", () => {
        const problems: PluginProblem[] = [];
        const sandbox = new PluginSandbox(
            quickJs,
            guest(`try { __gsHost.refreshMappings(h); } catch (e) {} ${okState}`),
            'demo',
            {
                log: () => undefined,
                onProblem: p => problems.push(p),
                now: stillClock,
            },
        );
        const session = sandbox.module(sandbox.describe()).sources[0]?.createSession({
            ...memory(),
            refreshMappings: () => {
                throw new RangeError('Maximum call stack size exceeded');
            },
        });
        session?.poll();
        /* switched off: the next poll reads nothing and records nothing new */
        expect(session?.poll()).toBeNull();
        expect(problems.map(p => p.kind)).toEqual(['stack-overflow']);
    });

    const OOM_TIMEOUT_MS = 60_000;
    it(
        "REPORTS-10: running out of memory is the engine's own error, and switches the plugin off",
        () => {
            const { problems } = run(guest('let s = "x"; for (;;) s += s;'), 2);
            expect(problems.map(p => p.kind)).toEqual(['over-memory']);
        },
        OOM_TIMEOUT_MS,
    );

    it('REPORTS-10: recursion past the stack limit is a stack overflow', () => {
        const { problems } = run(guest('const r = n => r(n + 1) + 1; return r(0);'), 2);
        expect(problems.map(p => p.kind)).toEqual(['stack-overflow']);
    });

    it(
        'REPORTS-10: reading past the read budget is over the read budget, even when caught',
        () => {
            const big = SANDBOX_LIMITS.maxReadBytes;
            const { problems } = run(
                guest(
                    `try { for (let i = 0; i < 10; i++) __gsHost.read(h, "0", ${big}); } catch (e) {} ${okState}`,
                ),
                2,
            );
            expect(problems.map(p => p.kind)).toEqual(['over-read-budget']);
        },
        HEAVY_CALL_TIMEOUT_MS,
    );

    it.each([
        ['no text', 'return 5;', 'unparseable-output'],
        ['text that is not JSON', `return ${JSON.stringify(`{${SECRET}`)};`, 'unparseable-output'],
        ['too much text', `return " ".repeat(${8 * 1024 * 1024});`, 'oversized-output'],
        ['a whole state the schema refuses', 'return "42";', 'invalid-state'],
        [
            'a state the schema refuses',
            `return JSON.stringify({ ...${JSON.stringify(state)}, phase: 7 });`,
            'invalid-state',
        ],
    ])(
        'REPORTS-10: a poll returning %s is %s',
        (_what, body, kind) => {
            const { problems } = run(guest(body));
            expect(problems.map(p => p.kind)).toEqual([kind]);
            expect(asText(problems)).not.toContain(SECRET);
        },
        HEAVY_CALL_TIMEOUT_MS,
    );

    it.each([
        [
            'a value the schema refuses',
            'return JSON.stringify({ facts: 5 });',
            [{ kind: 'invalid-views', gameId: 'g', path: 'facts' }],
        ],
        ['no text', 'return 5;', [{ kind: 'unparseable-output', gameId: 'g' }]],
        [
            'text that is not JSON',
            `return ${JSON.stringify(`{${SECRET}`)};`,
            [{ kind: 'unparseable-output', gameId: 'g' }],
        ],
        [
            'too much text',
            `return " ".repeat(${8 * 1024 * 1024});`,
            [{ kind: 'oversized-output', gameId: 'g' }],
        ],
        [
            'a whole value the schema refuses',
            'return "42";',
            [{ kind: 'invalid-views', gameId: 'g' }],
        ],
    ])(
        'REPORTS-10: views returning %s, with the game',
        (_what, body, expected) => {
            expect(viewsProblems(body)).toEqual(expected);
        },
        HEAVY_CALL_TIMEOUT_MS,
    );

    it("REPORTS-11: a hook that throws on the plugin's argument is the plugin's refused hook call, with neither the argument nor a path", () => {
        const { problems } = run(
            guest(
                `try { __gsHost.scan(h, ${JSON.stringify(`${SECRET} ${HOME}`)}); } catch (e) { throw new Error(e.message + ${JSON.stringify(HOME)}); }`,
            ),
        );
        expect(problems).toEqual([
            {
                kind: 'refused-hook-call',
                hook: '__gsHost.scan',
                gameId: 'g',
                buildId: 'abc',
            },
        ]);
        expect(asText(problems)).not.toContain(SECRET);
        expect(asText(problems)).not.toContain('/home/');
    });

    it("REPORTS-12: a key the plugin chose in an invalid state's path is a star", () => {
        const { problems } = run(
            guest(
                `return JSON.stringify({ ...${JSON.stringify(state)}, counters: { ${JSON.stringify(SECRET)}: "x" } });`,
            ),
        );
        expect(problems).toEqual([
            { kind: 'invalid-state', gameId: 'g', buildId: 'abc', path: 'counters.*' },
        ]);
    });

    it('REPORTS-12: keeps only the keys the schema names, an index as []', () => {
        expect(schemaPathShape(GameStateSchema, ['flags', SECRET, 3])).toBe('flags.*.[]');
        expect(schemaPathShape(GameStateSchema, ['inventory', 2, 'count'])).toMatch(
            /^inventory\.\[\]\./,
        );
        expect(schemaPathShape(GameStateSchema, [SECRET])).toBe('*');
        expect(schemaPathShape(GameStateSchema, ['phase'])).toBe('phase');
        /* past a union the walk can't follow, every key is a star */
        const union = z.object({ a: z.union([z.object({ b: z.number() }), z.string()]) });
        expect(schemaPathShape(union, ['a', 'b'])).toBe('a.*');
        /* a key a schema names but a report's path can't hold is `*` too */
        expect(schemaPathShape(z.object({ snake_key: z.number() }), ['snake_key'])).toBe('*');
    });

    it('REPORTS-16: a call refused because the plugin is off records nothing new', () => {
        let clock = 0;
        const { problems } = run(guest('for (;;) {}'), 5, () => ++clock);
        expect(problems).toHaveLength(1);
    });
});

describe("a plugin's words as the PC's page may show them (REPORTS-26)", () => {
    it.each([
        ['plain words', 'plain words'],
        ['line one\nline two\r\n\tthree', 'line one line two three'],
        ['right\u202Eleft \u2066isolate\u2069', 'rightleft isolate'],
        ['zero\u200Bwidth \u200D joiner \uFEFF', 'zerowidth joiner'],
        ['bell\u0007 and \u001b[31mred', 'bell and [31mred'],
        ['  \n\t ', null],
        ['\u202E', null],
        ['<b>bold</b> [link](https://evil.example)', '<b>bold</b> [link](https://evil.example)'],
        ['lone \uD800 surrogate', 'lone surrogate'],
        ['stacked e\u0301\u0301\u0301\u0302 marks', 'stacked e\u0301 marks'],
        ['blank \u3164\u115F\u1160\uFFA0fillers', 'blank fillers'],
    ])('REPORTS-26: %j is shown as %j', (raw, shown) => {
        expect(plainPluginText(raw)).toBe(shown);
    });

    it('REPORTS-26: keeps at most 300 characters, ending a longer one with "…", never splitting one', () => {
        expect(plainPluginText('a'.repeat(MAX_PLUGIN_SAID_CHARS))).toBe('a'.repeat(300));
        const long = plainPluginText('😀'.repeat(400));
        expect(Array.from(long ?? '')).toHaveLength(300);
        expect(long?.endsWith('😀…')).toBe(true);
        /* plain already: the same text again */
        expect(plainPluginText(long ?? '')).toBe(long);
        for (const raw of [
            `${'a'.repeat(298)}\u0301\u0301 b`,
            ` \u200B \u0301\u200B\u0301 x \n`,
            `${'é'.repeat(310)}`,
        ]) {
            const once = plainPluginText(raw);
            expect(once === null ? null : plainPluginText(once)).toBe(once);
        }
    });
});

describe('REPORTS-25: the call a fault was told in', () => {
    it.each([
        ['a throw', 'throw new Error("x");'],
        ['an invalid state', 'return "{}";'],
        ['text that is not JSON', 'return "not json";'],
    ])("%s in poll is told as the poll's, which stops the reading", (_what, body) => {
        const { problems, calls, states } = run(guest(body));
        expect(states).toEqual([null]);
        expect(problems).toHaveLength(1);
        expect(calls).toEqual(['poll']);
    });

    it("a fault in the pack's views is the views', and the reads go on", () => {
        const calls: SandboxCall[] = [];
        expect(viewsProblems('throw new Error("x");', calls)).toHaveLength(1);
        expect(calls).toEqual(['views']);
    });

    it('a fault in starting a session is told as that, never as a failed read', () => {
        const code = guest(okState).replace(
            'createSession: (gameId, h, info) => {',
            'createSession: (gameId, h, info) => { throw new Error("x");',
        );
        const { problems, calls, states } = run(code);
        expect(states).toEqual([undefined]);
        expect(problems).toHaveLength(1);
        expect(calls).toEqual(['createSession']);
    });
});
