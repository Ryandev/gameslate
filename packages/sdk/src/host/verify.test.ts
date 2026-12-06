import { describe, expect, it } from 'vitest';
import type { GameState } from '../types.js';
import {
    launchPrefixFor,
    expandEnv,
    readCoreRamCommand,
    runVerify,
    stateMismatches,
    valueFromReply,
    VerifySpecSchema,
    type VerifyEffects,
} from './verify.js';

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'south_clock_town',
    difficulty: 'day_1',
    position: { x: 0, y: 0, z: 0, headingDeg: 0, roomId: 1 },
    counters: { rupees: 123, health: 0.5 },
    inventory: [],
    objectives: {},
    flags: {},
    enemies: [],
};

const spec = (extra: object = {}) =>
    VerifySpecSchema.parse({
        game: '2ship2harkinian',
        expect: { locationId: 'south_clock_town', counters: { rupees: 123 } },
        ...extra,
    });

describe('verify', () => {
    it.each([
        ['what it holds', { inventory: { has: ['sword'], lacks: ['bow'] } }, []],
        ['a missing item', { inventory: { has: ['bow'] } }, ['inventory: missing bow']],
        [
            'an item it should lack',
            { inventory: { lacks: ['sword'] } },
            ['inventory: has sword, expected not'],
        ],
        ['exactly its items', { inventory: { exactly: ['sword'] } }, []],
        [
            'an extra item',
            { inventory: { exactly: [] } },
            ['inventory: expected exactly [], got [sword]'],
        ],
        ['nothing equipped', { equipped: null }, []],
        ['the wrong equipment', { equipped: 'sword' }, ['equipped: expected sword, got nothing']],
        ['a flag', { flags: { opened: true } }, []],
        [
            'a flag it reads false',
            { flags: { opened: false } },
            ['flag opened: expected false, got true'],
        ],
        ['a flag it never reports', { flags: { other: false } }, ['flag other: not reported']],
    ])('checks %s', (_, extra, problems) => {
        const s = { ...state, inventory: ['sword'], flags: { opened: true } };
        expect(
            stateMismatches(
                spec({ expect: { locationId: 'south_clock_town', ...extra } }).expect,
                s,
            ),
        ).toEqual(problems);
    });

    it.each([
        [
            'a URL: every tab',
            'http://localhost:4310/#token=t',
            ['Map', 'Inventory', 'Missions', 'Ref'],
        ],
        ['chosen tabs', { url: 'http://x/', tabs: ['Inventory'] }, ['Inventory']],
        ['no tabs: the page as it opens', { url: 'http://x/', tabs: [] }, []],
    ])('screenshots the GameSlate page given %s', (_, ui, tabs) => {
        expect(spec({ ui }).ui?.tabs).toEqual(tabs);
    });

    it("calls an inventory the state doesn't read not reported, not empty", () => {
        const { inventory: _read, ...unread } = state;
        const lacks = spec({ expect: { inventory: { lacks: ['bow'] } } }).expect;
        expect(stateMismatches(lacks, unread)).toEqual(['inventory: not reported']);
    });

    it('lists what differs from the expectation, ranges and missing counters included', () => {
        expect(stateMismatches(spec().expect, state)).toEqual([]);
        const off = spec({
            expect: {
                phase: 'menu',
                roomId: 2,
                counters: { rupees: 99, health: { min: 0.6, max: 1 }, keys: 1 },
            },
        }).expect;
        expect(stateMismatches(off, state)).toEqual([
            'phase: expected menu, got in_stage',
            'room: expected 2, got 1',
            'counter rupees: expected 99, got 123',
            'counter health: expected 0.6..1, got 0.5',
            'counter keys: not reported',
        ]);
    });

    it("asks RetroArch with RA's addressing and reads its little-endian reply", () => {
        const rupees = { address: 0x801ef6aa, size: 2, signed: true } as const;
        expect(readCoreRamCommand(rupees)).toBe('READ_CORE_RAM 1ef6a8 2');
        expect(valueFromReply('READ_CORE_RAM 1ef6a8 7b 00', rupees)).toBe(123);
        expect(valueFromReply('READ_CORE_RAM 1ef6a8 ff ff', rupees)).toBe(-1);
        expect(valueFromReply('READ_CORE_RAM 1ef6a8 -1', rupees)).toMatch(/couldn't read/);
        expect(valueFromReply('READ_CORE_RAM 1ef6a8 7b', rupees)).toMatch(/malformed/);
    });

    it('runs the game, compares the state and the emulator reads, and always stops the game', async () => {
        const log: string[] = [];
        const effects = (reply: string): VerifyEffects => ({
            launch: () => {
                log.push('launch');
                return Promise.resolve({ stop: () => log.push('stop') });
            },
            wait: () => Promise.resolve(),
            state: () => Promise.resolve(state),
            command: (_s, line) => {
                log.push(line);
                return Promise.resolve(reply);
            },
            screenshots: () => Promise.resolve(['game.png']),
            drive: () => Promise.resolve(''),
        });
        const withMemory = spec({
            memory: [{ address: '0x801EF6AA', size: 2, counter: 'rupees' }],
        });
        expect(await runVerify(withMemory, effects('READ_CORE_RAM 1ef6a8 7b 00'))).toMatchObject({
            ok: true,
            problems: [],
            screenshots: ['game.png'],
        });
        expect(log).toEqual(['launch', 'READ_CORE_RAM 1ef6a8 2', 'stop']);
        const wrong = await runVerify(withMemory, effects('READ_CORE_RAM 1ef6a8 7c 00'));
        expect(wrong.problems).toEqual([
            'memory 0x801ef6aa: the emulator reads 124, the plugin reports rupees = 123',
        ]);
    });

    it("fails on a daemon state that isn't a GameState, still stopping the game", async () => {
        let stopped = false;
        const result = await runVerify(spec(), {
            launch: () => Promise.resolve({ stop: () => (stopped = true) }),
            wait: () => Promise.resolve(),
            state: () => Promise.resolve({ nope: true }),
            command: () => Promise.resolve(''),
            screenshots: () => Promise.resolve([]),
            drive: () => Promise.resolve(''),
        });
        expect(result.ok).toBe(false);
        expect(result.problems[0]).toMatch(/the daemon's state/);
        expect(stopped).toBe(true);
    });

    /* Review fix: a misaligned address threw out of the run instead of failing the spec. */
    it('refuses a memory address not aligned to its size', () => {
        expect(() =>
            spec({ memory: [{ address: '0x80000001', size: 2, counter: 'rupees' }] }),
        ).toThrow(/aligned/);
    });

    it("reports a daemon or emulator it can't reach as a problem, not a crash", async () => {
        const base: VerifyEffects = {
            launch: () => Promise.resolve({ stop: () => undefined }),
            wait: () => Promise.resolve(),
            state: () => Promise.reject(new Error("can't reach the daemon")),
            command: () => Promise.reject(new Error("RetroArch didn't answer")),
            screenshots: () => Promise.resolve([]),
            drive: () => Promise.resolve(''),
        };
        expect((await runVerify(spec(), base)).problems).toEqual(["can't reach the daemon"]);
        const withMemory = spec({
            memory: [{ address: '0x801EF6AA', size: 2, counter: 'rupees' }],
        });
        const noEmulator = await runVerify(withMemory, {
            ...base,
            state: () => Promise.resolve(state),
        });
        expect(noEmulator.problems).toEqual(["memory 0x801ef6aa: RetroArch didn't answer"]);
    });

    describe('steps', () => {
        /* A game whose state value turns 4 after the third Start, driven through fake `drive`. */
        function driven() {
            const calls: string[] = [];
            let presses = 0;
            const effects: VerifyEffects = {
                launch: () => Promise.resolve({ pid: 42, stop: () => calls.push('stop') }),
                wait: () => Promise.resolve(),
                state: () => Promise.resolve(state),
                command: () => Promise.resolve(''),
                screenshots: () => Promise.resolve([]),
                drive: (_s, args) => {
                    calls.push(args.join(' '));
                    if (args[0] === 'press') presses++;
                    if (args[0] === 'peek')
                        return Promise.resolve(
                            JSON.stringify({ [args[2] ?? '']: presses >= 3 ? 4 : 0 }),
                        );
                    return Promise.resolve('');
                },
            };
            return { calls, effects };
        }
        const steps = (list: object[]) =>
            spec({ emulator: { command: ['gopher64', 'mk64.z64'] }, steps: list, settleMs: 0 });

        it('presses until a value matches, then takes the frame and checks the state', async () => {
            const { calls, effects } = driven();
            const result = await runVerify(
                steps([
                    { press: 'Return', holdMs: 120, until: { peek: '0x800dc50c:4', equals: 4 } },
                    { frame: 'race.png' },
                ]),
                effects,
            );
            expect(result).toMatchObject({ ok: true, screenshots: ['race.png'] });
            expect(calls).toEqual([
                'press --pid 42 Return 120',
                'peek 42 0x800dc50c:4',
                'press --pid 42 Return 120',
                'peek 42 0x800dc50c:4',
                'press --pid 42 Return 120',
                'peek 42 0x800dc50c:4',
                'frame 42 race.png',
                'stop',
            ]);
        });

        it('takes turns between several keys until the value matches', async () => {
            const { calls, effects } = driven();
            await runVerify(
                steps([
                    { press: ['Return', 'Shift_L'], until: { peek: '0x8016d6a4:4', equals: 4 } },
                ]),
                effects,
            );
            expect(calls.filter(c => c.startsWith('press'))).toEqual([
                'press --pid 42 Return 100',
                'press --pid 42 Shift_L 100',
                'press --pid 42 Return 100',
            ]);
        });

        it('stops at a step that never gets there, saying which', async () => {
            const { calls, effects } = driven();
            const result = await runVerify(
                steps([
                    {
                        waitFor: { peek: '0x800dc50c:4', equals: 4 },
                        timeoutMs: 3000,
                        everyMs: 1000,
                    },
                    { frame: 'never.png' },
                ]),
                effects,
            );
            expect(result.problems).toEqual(['waited 3000 ms for 0x800dc50c:4 = 4']);
            expect(calls.filter(c => c.startsWith('frame'))).toEqual([]);
            expect(calls.at(-1)).toBe('stop');
        });

        it('refuses steps without an emulator it started, and a malformed peek', async () => {
            const { effects } = driven();
            const noPid = { ...effects, launch: () => Promise.resolve({ stop: () => undefined }) };
            const r = await runVerify(spec({ steps: [{ frame: 'x.png' }] }), noPid);
            expect(r.problems).toEqual(['steps need an emulator the run started']);
            expect(() => spec({ steps: [{ waitFor: { peek: '800dc50c', equals: 4 } }] })).toThrow(
                /0x800dc50c:4/,
            );
        });

        it("pauses, and waits on the plugin's own state where no address marks the moment", async () => {
            const { calls, effects } = driven();
            let polls = 0;
            const playing = {
                ...effects,
                state: () =>
                    Promise.resolve(++polls >= 3 ? state : { ...state, phase: 'cutscene' }),
            };
            const result = await runVerify(
                steps([
                    { waitMs: 20000 },
                    {
                        press: ['Shift_L', 'Up'],
                        holdMs: 1500,
                        everyMs: 0,
                        until: { state: { phase: 'in_stage', locationId: 'south_clock_town' } },
                    },
                ]),
                playing,
            );
            expect(result.ok).toBe(true);
            expect(calls.filter(c => c.startsWith('press'))).toEqual([
                'press --pid 42 Shift_L 1500',
                'press --pid 42 Up 1500',
                'press --pid 42 Shift_L 1500',
            ]);
            const never = await runVerify(
                steps([{ waitFor: { state: { locationId: 'moon' } }, timeoutMs: 2000 }]),
                effects,
            );
            expect(never.problems).toEqual([
                'waited 2000 ms for the state {"locationId":"moon","counters":{},"flags":{}}',
            ]);
        });

        it('needs a check to hold for `times` reads in a row, so a passing frame does not count', async () => {
            const { effects } = driven();
            const reads = ['in_stage', 'cutscene', 'in_stage', 'in_stage'];
            let n = 0;
            const flicker = {
                ...effects,
                state: () =>
                    Promise.resolve({ ...state, phase: reads[Math.min(n++, reads.length - 1)] }),
            };
            const result = await runVerify(
                steps([{ waitFor: { state: { phase: 'in_stage' }, times: 2 }, timeoutMs: 10000 }]),
                flicker,
            );
            expect(result.ok).toBe(true);
            expect(n).toBe(5); /* 4 reads for the wait, 1 for the final check */
        });
    });

    it("fills ${NAME} from the environment, so a spec carries no one machine's paths", () => {
        const env = { GOPHER64: '/emu/gopher64', N64_ROMS: '/roms' };
        expect(
            expandEnv(
                { emulator: { command: ['${GOPHER64}', '${N64_ROMS}/mk64.z64'] }, n: 3 },
                env,
            ),
        ).toEqual({ emulator: { command: ['/emu/gopher64', '/roms/mk64.z64'] }, n: 3 });
        expect(() => expandEnv({ a: '${MISSING}' }, env)).toThrow(/\$\{MISSING\}, which isn't set/);
    });
});

/* "Closing the sandbox" item 4: a bare emulator is never read, so verify launches through GameSlate */
describe('launchPrefixFor', () => {
    it("runs the emulator through the spec's GameSlate by default", () => {
        expect(launchPrefixFor([], '/home/user/gs/dist/gameslate.mjs', '/usr/bin/node')).toEqual([
            '/usr/bin/node',
            '/home/user/gs/dist/gameslate.mjs',
            'run',
            '--',
        ]);
    });
    it("keeps the spec's own prefix", () => {
        expect(launchPrefixFor(['wrap', '--'], '/home/user/gs.mjs', 'node')).toEqual([
            'wrap',
            '--',
        ]);
    });
    it('refuses to start an emulator GameSlate could never read', () => {
        expect(() => launchPrefixFor([], undefined, 'node')).toThrow(/launched through it/);
    });
});
