import { themeFromSeeds, type GamePack } from '@mabelguide/sdk';
import type { GamePlugin, PluginModule } from '@mabelguide/sdk/plugin';

/*
 * A starting point. A plugin only decodes: the core attaches to the game's process (matched by
 * build id), hands this code its memory, and validates every state it returns.
 */

const GAME_ID = '{{id}}-game';

const pack: GamePack = {
    id: GAME_ID,
    title: '{{name}}',
    world: { unitsPerMeter: 1 },
    /* four seeds sampled from the game's own screens (its attract demo): a dark base, the accent
     * for what is picked (never red or green), and its pages' top and bottom; plugin/theme.test.ts
     * holds the result to 4.5:1, keeps the current tab's plate in sight on the bar, and keeps
     * every two games apart */
    theme: themeFromSeeds({ base: '#101826', accent: '#f2b84b', page: ['#b4c4e0', '#7a8eb4'] }),
    catalogue: {
        items: [],
        /* `heart` is an icon plugin/assets.ts builds from the player's files */
        counters: [{ id: 'health', label: 'Health', icon: 'heart' }],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
    describeState: state => [`${state.counters?.health ?? '?'} health`],
};

/* Where the game keeps the player's health: replace with offsets verified against the game. */
const HEALTH_SYMBOL = 'player_health';

const source: GamePlugin = {
    gameId: GAME_ID,
    stateSchemaVersion: 2,
    capabilities: ['stats'],
    /* the exact builds these reads were verified against (ELF/PE build id → label); each is
     * also in the manifest's `builds`, with the executable's name, or the core refuses it */
    supportedBuildIds: new Map([
        ['0000000000000000000000000000000000000000', { region: 'example' }],
    ]),
    executableHints: ['{{id}}'],
    createSession: memory => {
        const at = memory.resolveSymbol(HEALTH_SYMBOL);
        if (at === null) return null;
        return {
            poll: () => {
                const health = memory.read(at, 4)?.readInt32LE(0);
                if (health === undefined) return null;
                return {
                    phase: 'in_stage',
                    provenance: { source: 'ram', asOf: Date.now() },
                    locationId: 'unknown',
                    position: null,
                    /* no `inventory`: this pack doesn't read one, so it's "not tracked", not empty */
                    objectives: {},
                    flags: {},
                    counters: { health },
                };
            },
            close: () => {},
        };
    },
};

const plugin: PluginModule = { id: '{{id}}', packs: [pack], sources: [source] };
export default plugin;
