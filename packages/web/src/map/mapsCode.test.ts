import type { MapsBuilt } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import {
    MAPS_BUILDER_UNREADABLE,
    olderMapsNote,
    olderMapsPlugin,
    olderMapsProblem,
} from './mapsCode.js';

const plugin = { pluginId: 'plugin-a', name: 'Plugin A', version: '0.7.0' };
const AT = '2026-12-06T14:02:00.000Z';
const older = (builtWith: typeof plugin | null): MapsBuilt => ({
    state: 'built',
    at: AT,
    code: { state: 'older', builtWith },
});
const OLD_A = { ...plugin, version: '0.5.11' };

describe("the Map's line on which asset code built the maps", () => {
    it.each<[string, MapsBuilt, string | null]>([
        [
            'other code of the same plugin',
            older(OLD_A),
            "This game's maps were built with Plugin A 0.5.11, not the installed 0.7.0: rebuild them in the cog (⚙) to update them.",
        ],
        [
            'another plugin',
            older({ pluginId: 'plugin-b', name: 'Plugin B', version: '1.0.0' }),
            "This game's maps were built with Plugin B 1.0.0, not the installed Plugin A 0.7.0: rebuild them in the cog (⚙) to update them.",
        ],
        [
            'a build from before builds recorded it',
            older(null),
            "This game's maps were built with an older version: rebuild them in the cog (⚙) to get the latest maps.",
        ],
        [
            'a build from before build times were recorded',
            { state: 'unknown', reason: 'r', code: { state: 'older', builtWith: null } },
            "This game's maps were built with an older version: rebuild them in the cog (⚙) to get the latest maps.",
        ],
        [
            'a record that cannot be read',
            { state: 'unknown', reason: 'r', code: null },
            MAPS_BUILDER_UNREADABLE,
        ],
        [
            'maps the installed plugin has no asset code to rebuild',
            { state: 'built', at: AT, code: { state: 'unbuildable', builtWith: OLD_A } },
            "This game's maps were built with Plugin A 0.5.11; the installed Plugin A 0.7.0 can't rebuild them.",
        ],
        [
            'unrecorded maps the installed plugin cannot rebuild',
            { state: 'built', at: AT, code: { state: 'unbuildable', builtWith: null } },
            "This game's maps were built with an older version; the installed Plugin A 0.7.0 can't rebuild them.",
        ],
        ['current maps', { state: 'built', at: AT, code: { state: 'current' } }, null],
        ['no maps', { state: 'none' }, null],
    ])('MAP-17: %s', (_, maps, line) => {
        expect(olderMapsProblem({ plugin, maps })).toBe(line);
    });
});

describe("the cog's line on which asset code built the maps", () => {
    it.each<[string, MapsBuilt, string | null]>([
        [
            'other code',
            older(OLD_A),
            'Maps built with Plugin A 0.5.11, not the installed 0.7.0: rebuild to update them.',
        ],
        ['unrecorded', older(null), 'Built with an older version: rebuild to get the latest maps.'],
        /* the status line above says it can't tell, in the same colour */
        ['a record that cannot be read', { state: 'unknown', reason: 'r', code: null }, null],
        /* never "rebuild" where nothing can: such a game has no row in the cog */
        [
            'maps nothing installed can rebuild',
            { state: 'built', at: AT, code: { state: 'unbuildable', builtWith: OLD_A } },
            null,
        ],
        ['current maps', { state: 'built', at: AT, code: { state: 'current' } }, null],
        ['no maps', { state: 'none' }, null],
    ])('SETTINGS-45: %s', (_, maps, line) => {
        expect(olderMapsNote(maps, plugin)).toBe(line);
    });
});

describe('which plugin to rebuild with (MAP-101, MAP-100)', () => {
    const say = (maps: MapsBuilt) => olderMapsPlugin({ plugin, maps });
    it('MAP-100: names the installed plugin only for maps other code built', () => {
        expect(say(older(OLD_A))).toBe('plugin-a');
        expect(say(older(null))).toBe('plugin-a');
    });
    it.each<[string, MapsBuilt]>([
        ['current maps', { state: 'built', at: AT, code: { state: 'current' } }],
        ['none built', { state: 'none' }],
        [
            'maps it cannot rebuild',
            { state: 'built', at: AT, code: { state: 'unbuildable', builtWith: OLD_A } },
        ],
        ['a record that cannot be read', { state: 'unknown', reason: 'r', code: null }],
    ])('MAP-100: names none for %s', (_name, maps) => {
        expect(say(maps)).toBeNull();
    });
});
