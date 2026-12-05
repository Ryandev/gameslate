import fs from 'node:fs';
import path from 'node:path';
import { GameManifestSchema, packToData, packViewsFor, type GameState } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { findPack } from '../games/index.js';
import { buildSpoilerSafeSystemPrompt } from '../packages/web/src/system-prompt.js';

/* The web app's AI prompt over real packs and registry data (as the daemon serves them). */
const twoShip = findPack('2ship2harkinian')!;
const twoShipData = packToData(twoShip);

const REGISTRY =
    process.env.GAMESLATE_REGISTRY_DIR ?? path.resolve(__dirname, '../../gameslate-registry');
const manifest = GameManifestSchema.parse(
    JSON.parse(fs.readFileSync(path.join(REGISTRY, 'games/2ship2harkinian/manifest.json'), 'utf8')),
);
const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: Object.keys(manifest.locations)[0] ?? '',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    stats: { health: 0.75 },
    counters: { rupees: 95, walletTier: 1, smallKeys: 1, healthPct: 75 },
};
const liveState = (prompt: string) =>
    JSON.parse(prompt.slice(prompt.indexOf('LIVE_STATE:\n') + 12).split('\n\n')[0] ?? '{}') as {
        counters: Record<string, string>;
    };

describe('system prompt live state', () => {
    const base = { manifest, hintGraph: null, state, recentEvents: [], maxTier: 2 as const };

    /* Regression: counters were read only from v1 `stats` under Zelda names, so v2 packs (which
     * stream `counters`) showed the model no rupees, keys or wallet at all. */
    it("labels v2 counters with the pack's catalogue names and display text", () => {
        const { counters } = liveState(
            buildSpoilerSafeSystemPrompt({ ...base, pack: twoShipData }),
        );
        expect(counters).toMatchObject({ Health: '75%', Rupees: '95', Wallet: '200' });
        expect(Object.keys(counters).length).toBeGreaterThan(2);
    });

    it("passes the pack's facts about the state, computed as the daemon does", () => {
        const facts = packViewsFor(twoShip, state).facts;
        const prompt = buildSpoilerSafeSystemPrompt({
            ...base,
            pack: twoShipData,
            progressFacts: facts,
        });
        expect(facts.length).toBeGreaterThan(0);
        expect(prompt).toContain(JSON.stringify(facts[0]));
    });

    it("tells the AI items are shuffled only when the pack's declared variant says so", () => {
        const prompt = (variant: string) =>
            buildSpoilerSafeSystemPrompt({
                ...base,
                state: { ...state, variant },
                pack: twoShipData,
            });
        expect(prompt('randomizer')).toContain('SHUFFLED_ITEMS_NOTE: Randomizer —');
        expect(prompt('vanilla')).not.toContain('SHUFFLED_ITEMS_NOTE');
        /* Pack not loaded yet: unknown, so no claim either way. */
        expect(
            buildSpoilerSafeSystemPrompt({ ...base, state: { ...state, variant: 'vanilla' } }),
        ).not.toContain('SHUFFLED_ITEMS_NOTE');
    });

    /* A counter is only readable through the catalogue that names it and says how to show it. */
    it('without a pack, no counters are shown', () => {
        expect(liveState(buildSpoilerSafeSystemPrompt(base)).counters).toEqual({});
    });
});

describe('system prompt map pins', () => {
    const base = { manifest, hintGraph: null, state, recentEvents: [], maxTier: 2 as const };
    const pin = {
        id: 'secret_86',
        label: 'Secret',
        world: [10, 0, 20] as [number, number, number],
        context: 'Secret 2 of 3 on this map (sector 86). Through a hidden door.',
    };

    it("tells the AI the tapped pin's own map data, so it can tell similar pins apart", () => {
        const prompt = buildSpoilerSafeSystemPrompt({ ...base, focusedLandmark: pin });
        expect(prompt).toContain(
            "The game's map data for it: Secret 2 of 3 on this map (sector 86)",
        );
    });

    it("states the compass the pack's coordinates use", () => {
        const doomLike = {
            ...twoShipData,
            world: { unitsPerMeter: 32, northIsPositiveZ: true },
        };
        expect(buildSpoilerSafeSystemPrompt({ ...base, pack: doomLike })).toContain(
            'Z (North+ / South-)',
        );
        expect(buildSpoilerSafeSystemPrompt({ ...base, pack: twoShipData })).toContain(
            'Z (South+ / North-)',
        );
    });
});

describe('system prompt style', () => {
    it('tells the AI to describe places by landmarks, never by coordinates', () => {
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state,
            recentEvents: [],
            maxTier: 2,
        });
        expect(prompt).toContain('Never read coordinates out to the player');
    });
});

describe('system prompt pin links', () => {
    it("gives the AI a pin's links and tells it to follow them to what opens it", () => {
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state,
            recentEvents: [],
            maxTier: 2,
            focusedLandmark: {
                id: 'door_12',
                label: 'Secret Door',
                world: [0, 0, 0],
                links: [{ label: 'Opened by', to: 'switch_40' }],
            },
        });
        expect(prompt).toContain('Its links: Opened by switch_40.');
        expect(prompt).toContain('follow its links to the pin that does it');
    });
});
