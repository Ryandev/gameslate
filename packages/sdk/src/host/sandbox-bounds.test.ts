import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { Bytes, STATE_LIMITS } from '../index.js';
import type { GameMemory } from '../plugin/index.js';
import { commandLineForGuest } from './guest-command-line.js';
import { loadQuickJs, PluginSandbox, SANDBOX_LIMITS } from './live-sandbox.js';
import { stillClock } from './testing/still-clock.js';

/*
 * SETTINGS-51 (security audit 2026-12-12, M2): what a plugin may emit and read is bounded. Over
 * a bound the poll is refused and the plugin's log says which bound, never a cut-down state.
 */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const base = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    objectives: {},
    flags: {},
};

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

const description = {
    id: 'demo',
    packs: [pack],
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

/* a guest whose poll runs `pollBody` (`base` the minimal state, `mem` its memory info) and whose
 * views run `viewsBody` */
const guest = (
    pollBody: string,
    viewsBody = 'return JSON.stringify({ facts: [], statusStrip: null, timelines: [] });',
) => `
    const base = ${JSON.stringify(base)};
    const sessions = {};
    globalThis.__gs = {
        describe: () => ${JSON.stringify(JSON.stringify(description))},
        createSession: (gameId, h, info) => { sessions[h] = JSON.parse(info); return true; },
        poll: h => { const mem = sessions[h]; ${pollBody} },
        closeSession: h => { delete sessions[h]; },
        views: () => { ${viewsBody} },
    };
`;

const memory = (commandLine: readonly string[] = [], onRead = () => {}): GameMemory => ({
    buildId: 'abc',
    commandLine,
    moduleBase: 0x400000n,
    read: (_address, length) => {
        onRead();
        return new Bytes(new Uint8Array(length));
    },
    isValidRange: () => true,
    resolveSymbol: () => null,
    refreshMappings: () => undefined,
});

function open(
    code: string,
    opts: { now?: () => number; commandLine?: string[]; onRead?: () => void } = {},
) {
    const lines: string[] = [];
    const sandbox = new PluginSandbox(quickJs, code, 'demo', {
        log: l => lines.push(l),
        /* the size limits aren't about time: a heavy call isn't also over time on a loaded
         * machine. A guest that might not end gives its own clock (roomy-clock.ts) */
        now: opts.now ?? stillClock,
    });
    const plugin = sandbox.module(sandbox.describe());
    const [source] = plugin.sources;
    const session = source?.createSession(memory(opts.commandLine, opts.onRead));
    return { session, lines, source, pack: plugin.packs[0] };
}

const state = {
    phase: 'in_stage' as const,
    provenance: { source: 'ram' as const, asOf: 0 },
    locationId: 'here',
    position: null,
    objectives: {},
    flags: {},
};

describe('PluginSandbox bounds', () => {
    it('SETTINGS-51: refuses a state with a 1 MB locationId, naming the limit', () => {
        const { session, lines } = open(
            guest(`return JSON.stringify({ ...base, locationId: 'x'.repeat(1024 * 1024) });`),
        );
        expect(session?.poll()).toBeNull();
        expect(lines.join('\n')).toMatch(
            new RegExp(`invalid state .*over the limit of ${STATE_LIMITS.stateJsonChars}`),
        );
    });

    it('refuses an oversize flag set, naming the field and its limit', () => {
        const { session, lines } = open(
            guest(
                `return JSON.stringify({ ...base, flagSets: { leak: new Array(${STATE_LIMITS.flagSetBytes + 1}).fill(255) } });`,
            ),
        );
        expect(session?.poll()).toBeNull();
        expect(lines.join('\n')).toMatch(
            new RegExp(`invalid state \\(flagSets\\.leak: .*${STATE_LIMITS.flagSetBytes}`),
        );
    });

    /* each field within its bound, the whole over the poll's bound */
    it('refuses a state whose JSON is over the size limit though each field is within its own', () => {
        const label = 'l'.repeat(STATE_LIMITS.idChars);
        const { session, lines } = open(
            guest(
                `const enemies = []; for (let i = 0; i < ${STATE_LIMITS.listEntries}; i++) enemies.push({ id: 'e' + i, label: '${label}', x: 0, y: 0, z: 0 });
                 return JSON.stringify({ ...base, enemies });`,
            ),
        );
        expect(session?.poll()).toBeNull();
        expect(lines.join('\n')).toMatch(/characters of JSON, over the limit/);
    });

    const READ_BYTES = 4 * 1024 * 1024;
    const readsInBudget = SANDBOX_LIMITS.readBytesPerSecond / READ_BYTES;
    /* `reads` reads of 4 MB, the error caught as a plugin might, then a state */
    const reader = (reads: number) =>
        guest(
            `try { for (let i = 0; i < ${reads}; i++) __gsHost.read(h, "0", ${READ_BYTES}); } catch (e) {}
             return JSON.stringify(base);`,
        );

    it('lets a plugin read its budget every second, by the clock it is given', () => {
        let clock = 0;
        const { session, lines } = open(reader(readsInBudget), { now: () => clock });
        expect(session?.poll()?.locationId).toBe('here');
        clock += 1000;
        expect(session?.poll()?.locationId).toBe('here');
        expect(lines.join('\n')).not.toMatch(/budget/);
    });

    it('switches off a plugin that reads past its budget within a second, though it catches the error', () => {
        let clock = 0;
        const { session, lines } = open(reader(readsInBudget), { now: () => clock });
        expect(session?.poll()?.locationId).toBe('here');
        clock += 999;
        expect(session?.poll()).toBeNull();
        expect(lines.join('\n')).toMatch(
            new RegExp(
                `off until restart: read ${SANDBOX_LIMITS.readBytesPerSecond + READ_BYTES} bytes .*within 1000 ms \\(budget ${SANDBOX_LIMITS.readBytesPerSecond}\\)`,
            ),
        );
        clock += 5000;
        expect(session?.poll()).toBeNull();
        /* vitest times a synchronous test too: 9.4 s under a load of 20 failed the 5 s default
         * (#184). The guest's budget is on the injected clock; this timeout is room for a loaded
         * machine, not a budget (testing.md, "Time under load"). */
    }, 60_000);

    it('SETTINGS-51: refuses views whose JSON is over the size limit though each field is within its own', () => {
        const fact = 'f'.repeat(STATE_LIMITS.textChars);
        const facts = Math.ceil(STATE_LIMITS.viewsJsonChars / STATE_LIMITS.textChars) + 1;
        const { pack: views } = open(
            guest(
                'return null;',
                `return JSON.stringify({ facts: new Array(${facts}).fill('${fact}'), statusStrip: null, timelines: [] });`,
            ),
        );
        expect(facts).toBeLessThanOrEqual(STATE_LIMITS.facts);
        expect(() =>
            views?.describeState?.(state, {
                missionLabels: {},
                locationNames: {},
                locationName: () => undefined,
                missionTitle: () => '',
                stepText: () => '',
            }),
        ).toThrow(new RegExp(`over the limit of ${STATE_LIMITS.viewsJsonChars}`));
    });

    /* the fresh runtime gets a fresh budget: the old one's reads don't switch it off again */
    it('gives a plugin restarted after its budget a full budget in the same second', () => {
        const clock = 0;
        const { session, source, lines } = open(reader(readsInBudget), { now: () => clock });
        expect(session?.poll()?.locationId).toBe('here');
        expect(session?.poll()).toBeNull();
        const next = source?.createSession(memory());
        expect(next?.poll()?.locationId).toBe('here');
        expect(lines.filter(l => /budget/.test(l))).toHaveLength(1);
    });

    /* the time budget's after-the-fact rule (a poll that worked past its second and wasn't
     * stopped, REPORTS-65) switches the plugin off, so its poll's state is dropped: it would take the line
     * down over a session that reads nothing more */
    it('REPORTS-53: drops the state of a poll that returned late, having switched the plugin off', () => {
        let clock = 0;
        const { session, lines } = open(
            guest(`__gsHost.read(h, "0", 4); return JSON.stringify(base);`),
            { now: () => clock, onRead: () => (clock += SANDBOX_LIMITS.pollMs + 1) },
        );
        expect(session?.poll()).toBeNull();
        expect(lines.join('\n')).toMatch(/off until restart: poll took/);
        expect(session?.poll()).toBeNull();
    });

    it('gives the guest each argument of the command line without its folders', () => {
        const commandLine = [
            '/home/user/.local/bin/dsda-doom',
            '-iwad',
            '/home/user/wads/DOOM2.WAD',
            '-file',
            'C:\\Users\\user\\nerve.wad',
            '-warp',
            '1',
        ];
        const { session } = open(
            guest(`return JSON.stringify({ ...base, locationId: mem.commandLine.join('|') });`),
            { commandLine },
        );
        expect(session?.poll()?.locationId).toBe(
            'dsda-doom|-iwad|DOOM2.WAD|-file|nerve.wad|-warp|1',
        );
    });

    it.each([
        ['a trailing separator', '/home/user/wads/', 'wads'],
        ['a Windows trailing separator', 'C:\\Users\\user\\wads\\', 'wads'],
        ['a flag with a path value', '--config=/home/user/dsda.cfg', '--config=dsda.cfg'],
        ['a flag with a bare value', '-skill=4', '-skill=4'],
        ['a path with = in a folder', '/home/user/a=b/doom.wad', 'doom.wad'],
        ['only separators', '/', ''],
    ])('cuts %s to its last segment', (_what, arg, expected) => {
        expect(commandLineForGuest([arg])).toEqual([expected]);
    });
});
