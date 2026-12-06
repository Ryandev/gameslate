import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getObjectiveStatus, type Catalogue, type GameState } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameObjectiveRules, loadGameObjectives } from './game-objectives.js';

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

/* a plugin's registry entry for game g, and a local-assets folder with `local` extracted */
function setup(local?: unknown) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-objectives-'));
    const registryDir = path.join(root, 'registry');
    fs.mkdirSync(path.join(registryDir, 'games', 'g'), { recursive: true });
    fs.writeFileSync(
        path.join(registryDir, 'games', 'g', 'manifest.json'),
        JSON.stringify(registryManifest),
    );
    const localDir = path.join(root, 'local');
    if (local !== undefined) {
        fs.mkdirSync(path.join(localDir, 'g'), { recursive: true });
        fs.writeFileSync(path.join(localDir, 'g', 'manifest.json'), JSON.stringify(local));
    }
    return { registry: new Map([['g', registryDir]]), localDir };
}

const lampHeld: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'cave',
    position: null,
    inventory: ['lamp'],
    objectives: {},
    flags: {},
};

afterEach(() => vi.restoreAllMocks());

describe('loadGameObjectives', () => {
    it('reads the registry when nothing is extracted', () => {
        const { registry, localDir } = setup();
        const light = loadGameObjectives(registry, localDir, 'g').get('light');
        expect(light && getObjectiveStatus(light, lampHeld, false)).toBe('complete');
    });

    it('is empty for a game without a registry entry', () => {
        const { registry, localDir } = setup();
        expect(loadGameObjectives(registry, localDir, 'other').size).toBe(0);
    });

    /* a map extracted before the registry named the objective's items */
    it("keeps the registry's rule under a stale extracted map", () => {
        const { registry, localDir } = setup({
            schemaVersion: 1,
            locations: { cave: { name: 'Cave', objectives: [{ id: 'light', label: 'Light' }] } },
        });
        const light = loadGameObjectives(registry, localDir, 'g').get('light');
        expect(light?.label).toBe('Light');
        expect(light && getObjectiveStatus(light, lampHeld, false)).toBe('complete');
    });

    it('reports an invalid extracted manifest and reads the registry', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { registry, localDir } = setup({ schemaVersion: 2 });
        expect(loadGameObjectives(registry, localDir, 'g').get('light')?.label).toBe('Light it');
        expect(error).toHaveBeenCalledWith(expect.stringMatching(/g: local-assets .* invalid/));
    });

    it('reports an extracted map that disagrees with the registry and reads the registry', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { registry, localDir } = setup({
            schemaVersion: 1,
            locations: {
                hill: {
                    name: 'Hill',
                    objectives: [{ id: 'light', label: 'Light', completedByItems: ['torch'] }],
                },
            },
        });
        const light = loadGameObjectives(registry, localDir, 'g').get('light');
        expect(light?.completedByItems).toEqual(['lamp']);
        expect(error).toHaveBeenCalledWith(expect.stringMatching(/completed differently/));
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
