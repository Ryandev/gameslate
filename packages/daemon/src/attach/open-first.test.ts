import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GamePlugin } from '@mabelguide/sources';
import { openedFirst } from './open-first.js';

/*
 * GAMECODE-12: a game's file is opened, and the gate asked again, before a reader opens the game's
 * memory. The helper is what every reader calls; the second describe holds that each one does.
 */

const source = (open?: () => string | null): GamePlugin => ({
    gameId: 'a',
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map(),
    executableHints: [],
    createSession: () => null,
    ...(open ? { open } : {}),
});

describe('GAMECODE-12: the file opens first, and the gate is asked again after', () => {
    it('GAMECODE-12: opens, then asks the gate, in that order, and lets the reader go on', () => {
        const calls: string[] = [];
        const plugin = source(() => {
            calls.push('open');
            return null;
        });
        const ok = openedFirst(
            plugin,
            () => undefined,
            () => {
                calls.push('gate');
                return true;
            },
        );
        expect(ok).toBe(true);
        expect(calls).toEqual(['open', 'gate']);
    });

    it('GAMECODE-12: a file that facts refuse leaves no memory to open, and the gate is not asked', () => {
        const lines: string[] = [];
        let asked = false;
        const plugin = source(() => 'a: its file says other facts');
        const wanted = () => (asked = true);
        expect(openedFirst(plugin, line => lines.push(line), wanted)).toBe(false);
        expect(openedFirst(plugin, line => lines.push(line), wanted)).toBe(false);
        expect(asked).toBe(false);
        /* the reader looks again every tick: the reason is said once */
        expect(lines).toEqual(['[plugins] a: its file says other facts']);
    });

    it('GAMECODE-12: a switch turned off while the file opened leaves no memory to open', () => {
        const plugin = source(() => null);
        expect(
            openedFirst(
                plugin,
                () => undefined,
                () => false,
            ),
        ).toBe(false);
    });

    it('GAMECODE-12: a one-file plugin has nothing to open and the gate is not asked twice', () => {
        let asked = 0;
        const ok = openedFirst(
            source(),
            () => undefined,
            () => ++asked > 0,
        );
        expect(ok).toBe(true);
        expect(asked).toBe(0);
    });
});

/* A reader that opens memory without opening the game first would pass every test above. The game's
 * file opens after the plugin's open step (PLUGINLOAD-04) and only once the reader holds the game
 * (an emulator holding another game or a menu opens none): `after` is what comes before it,
 * `before` what it must come before. */
describe('GAMECODE-12: every reader opens the game after the open step, before it reads', () => {
    const readers: Array<[string, RegExp | null, RegExp]> = [
        ['launch-wrapper.ts', null, /\.openMemory\(/],
        ['direct-attach.ts', null, /\.openMemory\(/],
        ['process-attach.ts', /this\.openOrRefuse\(/, /sessionOn\(plugin/],
        ['program-attach.ts', null, /this\.openedOrFailed\(/],
        ['netcmd-attach.ts', /await attach\(\)/, /this\.startSession\(/],
    ];
    it.each(readers)('GAMECODE-12: %s asks openedFirst in its place', (file, after, before) => {
        const text = fs.readFileSync(path.join(import.meta.dirname, file), 'utf8');
        const call = text.search(/(?<!private )(?:openedFirst|openedForWrapper)\(/);
        expect(call).toBeGreaterThan(-1);
        expect(call).toBeLessThan(text.search(before));
        expect(text.search(/(?:await openStep|openedForWrapper)\(/)).toBeLessThanOrEqual(call);
        expect(after ? text.search(after) : -1).toBeLessThan(call);
    });
});
