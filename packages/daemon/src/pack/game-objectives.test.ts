import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    GameManifestSchema,
    getObjectiveStatus,
    type Catalogue,
    type GameState,
} from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import { GameObjectiveRules, loadGameObjectives, STALE_MAPS } from './game-objectives.js';

const registryManifest = {
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 1,
    title: 'G',
    capabilities: [],
    locations: {
        cave: {
            name: 'Cave',
            objectives: [{ id: 'light', label: 'Light it', completedByItems: ['lamp'] }],
        },
    },
    items: {},
};

/* a local-assets folder with `local` extracted for game g (a string: the file's text) */
function localAssets(local?: unknown) {
    const localDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-objectives-'));
    if (local !== undefined) {
        fs.mkdirSync(path.join(localDir, 'g'), { recursive: true });
        const text = typeof local === 'string' ? local : JSON.stringify(local);
        fs.writeFileSync(path.join(localDir, 'g', 'manifest.json'), text);
    }
    return localDir;
}
const registry = GameManifestSchema.parse(registryManifest);

const lampHeld: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'cave',
    position: null,
    inventory: ['lamp'],
    objectives: {},
    flags: {},
};

describe('loadGameObjectives', () => {
    const load = (local?: unknown) => {
        const lines: string[] = [];
        const objectives = loadGameObjectives(registry, localAssets(local), 'g', l =>
            lines.push(l),
        );
        return { objectives, lines };
    };

    it('reads the registry when nothing is extracted', () => {
        const { objectives, lines } = load();
        const light = objectives.get('light');
        expect(light && getObjectiveStatus(light, lampHeld, false)).toBe('complete');
        expect(lines).toEqual([]);
    });

    it('is empty for a game without a registry manifest', () => {
        expect(loadGameObjectives(undefined, localAssets(), 'g', () => {}).size).toBe(0);
    });

    /* a map extracted before the registry named the objective's items */
    it("keeps the registry's rule under a stale extracted map, and says to rebuild", () => {
        const { objectives, lines } = load({
            schemaVersion: 1,
            locations: {
                cave: {
                    name: 'Cave',
                    objectives: [{ id: 'light', label: 'Light', completedByItems: ['torch'] }],
                },
            },
        });
        const light = objectives.get('light');
        expect(light?.label).toBe('Light');
        expect(light && getObjectiveStatus(light, lampHeld, false)).toBe('complete');
        expect(lines).toEqual([`[objectives] g: ${STALE_MAPS} (light)`]);
    });

    /* Regression: the manifest is written in place, so a sample could read it half written: the
     * parse threw out of the sample and stopped the game's stream, on every sample. */
    it.each([
        ['half written', '{"schemaVersion": 1, "locat', /manifest\.json unreadable/],
        [
            'failing its schema',
            { schemaVersion: 3 },
            /manifest\.json fails its schema: schemaVersion Invalid literal value, expected 1; locations Required/,
        ],
        /* contract 4: parsing would drop them, and the pins would read unopened */
        [
            'whose pins carry retired fields',
            {
                schemaVersion: 1,
                locations: {
                    cave: {
                        name: 'Cave',
                        map: { layers: [{ landmarks: [{ id: 'c', chestFlag: 3 }] }] },
                    },
                },
            },
            new RegExp(`manifest\\.json ${STALE_MAPS}; the registry's stand`),
        ],
    ])('reports an extracted manifest %s, and reads the registry', (_name, local, line) => {
        const { objectives, lines } = load(local);
        expect(objectives.get('light')?.label).toBe('Light it');
        expect(lines).toEqual([expect.stringMatching(line)]);
    });

    it('reports local-only objectives that disagree, and reads the registry', () => {
        const torch = { id: 'torch', label: 'Torch', completedByItems: ['a'] };
        const { objectives, lines } = load({
            schemaVersion: 1,
            locations: {
                hill: { name: 'Hill', objectives: [torch] },
                peak: { name: 'Peak', objectives: [{ ...torch, completedByItems: ['b'] }] },
            },
        });
        expect([...objectives.keys()]).toEqual(['light']);
        expect(lines).toEqual([expect.stringMatching(/torch" at peak is completed differently/)]);
    });
});

describe('GameObjectiveRules', () => {
    const light = new Map([['light', { id: 'light', label: 'Light it' }]]);
    const declared = (shuffled: boolean): Catalogue => ({
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
        variants: [{ id: 'rando', label: 'Rando', shuffled }],
    });

    it('loads a game once, and again once forgotten', () => {
        const load = vi.fn(() => light);
        const rules = new GameObjectiveRules(load, () => undefined);
        rules.of('g', lampHeld);
        rules.of('g', lampHeld);
        expect(load).toHaveBeenCalledTimes(1);
        rules.forget('g');
        rules.of('g', lampHeld);
        rules.forgetAll();
        expect(rules.of('g', lampHeld).objectives).toBe(light);
        expect(load).toHaveBeenCalledTimes(3);
    });

    it('reports a half-written extracted manifest once, not every sample', () => {
        const dir = localAssets('{"schemaVersion": 1, "locat');
        const lines: string[] = [];
        const rules = new GameObjectiveRules(
            gameId => loadGameObjectives(registry, dir, gameId, l => lines.push(l)),
            () => undefined,
        );
        for (let i = 0; i < 5; i++)
            expect(rules.of('g', lampHeld).objectives.has('light')).toBe(true);
        expect(lines).toHaveLength(1);
    });

    it.each<[string, Catalogue | undefined, string | undefined, string]>([
        ['no variant: plain', undefined, undefined, 'plain'],
        ['a variant before the pack loads: unknown', undefined, 'rando', 'unknown'],
        ['a declared shuffled variant', declared(true), 'rando', 'shuffled'],
    ])("reads shuffling from the pack's variants: %s", (_name, catalogue, variant, expected) => {
        const rules = new GameObjectiveRules(
            () => light,
            () => catalogue,
        );
        const state = variant === undefined ? lampHeld : { ...lampHeld, variant };
        expect(rules.of('g', state).shuffling).toBe(expected);
    });
});
