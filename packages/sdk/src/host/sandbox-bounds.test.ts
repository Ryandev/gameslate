import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { Bytes, STATE_LIMITS } from '../index.js';
import type { GameMemory } from '../plugin/index.js';
import { commandLineForGuest, loadQuickJs, PluginSandbox, SANDBOX_LIMITS } from './live-sandbox.js';

/*
 * M2 (security audit 2026-12-12): what a plugin may emit and read is bounded. Over a bound the
 * poll is refused and the plugin's log says which bound, never a cut-down state.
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

/* a guest whose poll runs `pollBody`, `base` the minimal state, `mem` its memory info */
const guest = (pollBody: string) => `
    const base = ${JSON.stringify(base)};
    const sessions = {};
    globalThis.__gs = {
        describe: () => ${JSON.stringify(JSON.stringify(description))},
        createSession: (gameId, h, info) => { sessions[h] = JSON.parse(info); return true; },
        poll: h => { const mem = sessions[h]; ${pollBody} },
        closeSession: h => { delete sessions[h]; },
        views: () => JSON.stringify({ facts: [], statusStrip: null, timelines: [] }),
    };
`;

const memory = (commandLine: readonly string[] = []): GameMemory => ({
    buildId: 'abc',
    commandLine,
    moduleBase: 0x400000n,
    read: (_address, length) => new Bytes(new Uint8Array(length)),
    isValidRange: () => true,
    resolveSymbol: () => null,
    refreshMappings: () => undefined,
});

function open(code: string, opts: { now?: () => number; commandLine?: string[] } = {}) {
    const lines: string[] = [];
    const sandbox = new PluginSandbox(quickJs, code, 'demo', {
        log: l => lines.push(l),
        ...(opts.now ? { now: opts.now } : {}),
    });
    const [source] = sandbox.module(sandbox.describe()).sources;
    const session = source?.createSession(memory(opts.commandLine));
    return { session, lines };
}

describe('PluginSandbox bounds', () => {
    it('refuses a state with a 1 MB locationId, naming the limit', () => {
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
        expect(commandLineForGuest(['/home/user/'])).toEqual(['']);
    });
});
